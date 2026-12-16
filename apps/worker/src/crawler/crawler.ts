import type { BrowserContext, Page } from 'playwright';
import { BLOCKED_REASONS } from '@qa-pilot/shared';
import { USER_AGENT } from '../browser/pool';
import { classifyElement, isInScope, loadRobots, safeFetch, type SafetyGuard } from '../safety';
import { normalizeCrawlUrl, parseSitemap } from './urls';

export interface CrawlOptions {
  startUrl: string;
  maxPages: number;
  maxDepth: number;
  respectRobots: boolean;
  concurrency: number;
  delayMs: number;
  pageTimeoutMs: number;
  /** Extra same-site pages to start from (for example the page after signing in). */
  extraSeeds?: string[];
  includeSubdomains?: boolean;
}

export interface DiscoveredPage {
  url: string;
  finalUrl: string | null;
  title: string | null;
  depth: number;
  statusCode: number | null;
  loadTimeMs: number | null;
  parentUrl: string | null;
  contentType: string | null;
  error: string | null;
}

export interface CrawlHooks {
  newContext(): Promise<BrowserContext>;
  guard: SafetyGuard;
  onPage(page: DiscoveredPage): Promise<void>;
  /** Called while the page is still open (e.g. to capture evidence). */
  afterLoad?(page: Page, info: DiscoveredPage): Promise<void>;
  onEvent(message: string, level?: string): void | Promise<void>;
  onBlocked(name: string, reason: string, details: Record<string, unknown>): void | Promise<void>;
}

export interface CrawlResult {
  pages: DiscoveredPage[];
  externalLinks: { url: string; foundOn: string }[];
  robotsFound: boolean;
  sitemapUrls: number;
  /** robots.txt verdict (always true when the override is on). Reused by link checkers. */
  isAllowed: (url: string) => boolean;
}

interface QueueItem {
  url: string;
  depth: number;
  parentUrl: string | null;
}

/** Init script: records SPA route changes made with history.pushState/replaceState. */
const SPA_HOOK = `(() => {
  window.__qaRoutes = window.__qaRoutes || [];
  for (const m of ['pushState', 'replaceState']) {
    const orig = history[m];
    history[m] = function (...a) { try { window.__qaRoutes.push(new URL(a[2], location.href).href); } catch {} return orig.apply(this, a); };
  }
})();`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Breadth-first same-site crawl through the SafetyGuard. Never submits or clicks. */
export async function crawl(opts: CrawlOptions, hooks: CrawlHooks): Promise<CrawlResult> {
  const { guard } = hooks;
  const start = normalizeCrawlUrl(opts.startUrl);
  if (!start) throw new Error('Invalid start URL');
  const origin = new URL(start).origin;
  const inScope = (u: string) => isInScope(u, start, opts.includeSubdomains);

  const robots = opts.respectRobots
    ? await loadRobots(origin, guard, USER_AGENT)
    : { isAllowed: () => true, sitemaps: [] as string[], found: false };
  await hooks.onEvent(
    opts.respectRobots
      ? `robots.txt ${robots.found ? 'found' : 'not found'}`
      : 'robots.txt override is ON (logged in report)',
    opts.respectRobots ? 'info' : 'warn',
  );

  const seen = new Set<string>([start]);
  const queue: QueueItem[] = [{ url: start, depth: 0, parentUrl: null }];
  const external = new Map<string, string>();

  // Sitemap URLs seed the queue at depth 1.
  let sitemapCount = 0;
  const sitemapQueue = [...robots.sitemaps, new URL('/sitemap.xml', origin).toString()];
  const sitemapsSeen = new Set<string>();
  while (sitemapQueue.length && sitemapsSeen.size < 10) {
    const sm = sitemapQueue.shift() as string;
    if (sitemapsSeen.has(sm)) continue;
    sitemapsSeen.add(sm);
    try {
      const res = await safeFetch(sm, guard, { userAgent: USER_AGENT });
      if (!res.ok) continue;
      const parsed = parseSitemap((await res.text()).slice(0, 2_000_000));
      sitemapQueue.push(...parsed.sitemaps);
      for (const raw of parsed.urls.slice(0, 1000)) {
        const u = normalizeCrawlUrl(raw);
        if (u && inScope(u) && !seen.has(u)) {
          seen.add(u);
          queue.push({ url: u, depth: 1, parentUrl: sm });
          sitemapCount++;
        }
      }
    } catch {
      /* sitemap is optional */
    }
  }
  if (sitemapCount) await hooks.onEvent(`Sitemap added ${sitemapCount} URL(s)`);
  for (const u of opts.extraSeeds ?? []) queue.push({ url: u, depth: 1, parentUrl: opts.startUrl });

  const results: DiscoveredPage[] = [];
  let claimed = 0;
  let inflight = 0;
  const context = await hooks.newContext();
  await context.addInitScript(SPA_HOOK);

  const visit = async (item: QueueItem): Promise<void> => {
    const rec: DiscoveredPage = {
      url: item.url,
      finalUrl: null,
      title: null,
      depth: item.depth,
      statusCode: null,
      loadTimeMs: null,
      parentUrl: item.parentUrl,
      contentType: null,
      error: null,
    };
    const page = await context.newPage();
    try {
      const t0 = Date.now();
      let resp: Awaited<ReturnType<Page['goto']>> = null;
      try {
        resp = await page.goto(item.url, {
          waitUntil: 'domcontentloaded',
          timeout: opts.pageTimeoutMs,
        });
        await page.waitForLoadState('load', { timeout: 8000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
      } catch (err) {
        rec.error =
          err instanceof Error
            ? (err.message.split('\n')[0] ?? 'navigation failed')
            : 'navigation failed';
      }
      rec.loadTimeMs = Date.now() - t0;
      rec.statusCode = resp?.status() ?? null;
      rec.contentType = resp?.headers()['content-type']?.split(';')[0] ?? null;
      const finalUrl = page.url();
      if (finalUrl && finalUrl !== 'about:blank' && normalizeCrawlUrl(finalUrl) !== item.url)
        rec.finalUrl = finalUrl;
      const isHtml = !!rec.contentType && /html/.test(rec.contentType);

      if (!rec.error && isHtml) {
        rec.title = (await page.title().catch(() => '')) || null;
        const finalNorm = normalizeCrawlUrl(finalUrl);
        if (finalNorm) seen.add(finalNorm);
        if (finalNorm && inScope(finalNorm) && item.depth < opts.maxDepth) {
          const hrefs = await page
            .evaluate(() => {
              const w = window as unknown as { __qaRoutes?: string[] };
              return [
                ...Array.from(document.querySelectorAll('a[href]')).map(
                  (a) => (a as HTMLAnchorElement).href,
                ),
                ...(w.__qaRoutes ?? []),
              ];
            })
            .catch(() => [] as string[]);
          for (const href of hrefs) {
            if (/^(mailto|tel|sms):/i.test(href)) continue;
            const u = normalizeCrawlUrl(href, finalNorm);
            if (!u || seen.has(u)) continue;
            if (!inScope(u)) {
              if (!external.has(u)) external.set(u, finalNorm);
              continue;
            }
            seen.add(u);
            const verdict = classifyElement({ tag: 'a', text: '', href: u, insideForm: false });
            if (!verdict.safe) {
              await hooks.onBlocked(`Not visiting ${u}`, BLOCKED_REASONS.productionSafety, {
                url: u,
                foundOn: item.url,
                reason: verdict.reason,
              });
              continue;
            }
            queue.push({ url: u, depth: item.depth + 1, parentUrl: item.url });
          }
        }
        await hooks.afterLoad?.(page, rec).catch(() => undefined);
      }
    } finally {
      await page.close().catch(() => undefined);
    }
    results.push(rec);
    await hooks.onPage(rec);
    await hooks.onEvent(
      `Crawled ${rec.url} → ${rec.statusCode ?? rec.error ?? 'no response'} (depth ${rec.depth})`,
    );
  };

  const worker = async () => {
    for (;;) {
      await guard.assertActive();
      const item = claimed < opts.maxPages ? queue.shift() : undefined;
      if (!item) {
        if (inflight === 0 || claimed >= opts.maxPages) return;
        await sleep(100);
        continue;
      }
      if (!robots.isAllowed(item.url)) {
        await hooks.onBlocked(`robots.txt disallows ${item.url}`, BLOCKED_REASONS.robots, {
          url: item.url,
        });
        continue;
      }
      claimed++;
      inflight++;
      try {
        await visit(item);
      } finally {
        inflight--;
      }
      await sleep(opts.delayMs);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, worker));
  } finally {
    await context.close().catch(() => undefined);
  }
  return {
    pages: results,
    externalLinks: [...external].map(([url, foundOn]) => ({ url, foundOn })),
    robotsFound: robots.found,
    sitemapUrls: sitemapCount,
    isAllowed: robots.isAllowed,
  };
}
