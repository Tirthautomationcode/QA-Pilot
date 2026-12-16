import type { BrowserContext, Page } from 'playwright';
import { BLOCKED_REASONS } from '@qa-pilot/shared';
import { USER_AGENT } from '../../browser/pool';
import { normalizeCrawlUrl } from '../../crawler/urls';
import { isInScope, safeFetch } from '../../safety';
import { mapPool, pathOf, sleep, visit } from '../helpers';
import { classifyLinkStatus } from '../rules';
import type { ModuleContext } from '../types';

export interface LinkRec {
  href: string;
  text: string;
  foundOn: string;
  target: string;
  rel: string;
  selector: string;
  inNav: boolean;
}

export function collectLinks(page: Page, foundOn: string): Promise<LinkRec[]> {
  return page.evaluate((on) => {
    const w = window as unknown as {
      __qa: { selector(e: Element): string; label(e: Element): string };
    };
    return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
      .filter((a) => /^https?:/i.test(a.href))
      .slice(0, 500)
      .map((a) => ({
        href: a.href,
        text: w.__qa.label(a),
        foundOn: on,
        target: a.getAttribute('target') ?? '',
        rel: a.getAttribute('rel') ?? '',
        selector: w.__qa.selector(a),
        inNav: !!a.closest('header, nav, [role=navigation]'),
      }));
  }, foundOn);
}

interface Checked {
  status: number | null;
  error: string | null;
}

async function check(ctx: ModuleContext, url: string): Promise<Checked> {
  try {
    let res = await safeFetch(url, ctx.guard, {
      method: 'HEAD',
      userAgent: USER_AGENT,
      timeoutMs: 10_000,
    });
    if ([403, 404, 405, 501].includes(res.status))
      res = await safeFetch(url, ctx.guard, {
        method: 'GET',
        userAgent: USER_AGENT,
        timeoutMs: 10_000,
      });
    return { status: res.status, error: null };
  } catch (err) {
    return { status: null, error: err instanceof Error ? err.message : 'request failed' };
  }
}

/** Opens `foundOn`, so the finding can carry a screenshot with the link highlighted. */
async function withPage(
  context: BrowserContext,
  url: string,
  fn: (p: Page) => Promise<void>,
): Promise<void> {
  const p = await context.newPage();
  try {
    await visit(p, url);
    await fn(p);
  } finally {
    await p.close().catch(() => undefined);
  }
}

/** Internal links (using crawl results where possible) and external links (HEAD, GET fallback). */
export async function verifyLinks(
  ctx: ModuleContext,
  context: BrowserContext,
  links: LinkRec[],
): Promise<void> {
  const byUrl = new Map(ctx.pages.map((p) => [p.url, p]));
  const groups = new Map<string, LinkRec[]>();
  for (const l of links) {
    const n = normalizeCrawlUrl(l.href);
    if (!n) continue;
    (groups.get(n) ?? groups.set(n, []).get(n))?.push(l);
  }
  const internal = [...groups].filter(([u]) => isInScope(u, ctx.baseUrl));
  const external = [...groups]
    .filter(([u]) => !isInScope(u, ctx.baseUrl))
    .slice(0, ctx.limits.externalLinks);
  const reported = new Set<string>();

  const report = async (target: string, occ: LinkRec[], res: Checked, isExternal: boolean) => {
    const verdict = res.error ? 'broken' : classifyLinkStatus(res.status ?? 0);
    const first = occ[0] as LinkRec;
    await ctx.scenario({
      testingType: 'functional',
      name: `${isExternal ? 'External' : 'Internal'} link works: ${isExternal ? target : pathOf(target)}`,
      status: verdict === 'broken' ? 'failed' : verdict === 'ok' ? 'passed' : 'skipped',
      pageUrl: first.foundOn,
      details: {
        target,
        status: res.status,
        error: res.error,
        foundOn: occ.map((o) => o.foundOn).slice(0, 10),
        note:
          verdict === 'unverifiable'
            ? 'Site refuses automated checks or rate-limits (not reported as broken)'
            : undefined,
      },
    });
    if (verdict !== 'broken') return;
    for (const l of occ.slice(0, 5)) {
      const fingerprint = `${isExternal ? 'broken-external' : 'broken-page'}:${target}`;
      const draft = {
        testingType: 'functional' as const,
        ruleId: isExternal ? 'functional.broken-external-link' : 'functional.broken-internal-link',
        fingerprint,
        url: l.foundOn,
        section: l.inNav ? 'Header › Main navigation' : 'Page content',
        selector: l.selector,
        title:
          `Broken ${isExternal ? 'external ' : ''}link: ${isExternal ? target : pathOf(target)}`.slice(
            0,
            80,
          ),
        currentBehavior: `The link "${l.text || l.href}" points to ${target}, which ${res.error ? `could not be reached (${res.error})` : `returns HTTP ${res.status}`}.`,
        expectedBehavior: 'Links lead to a working page.',
        uxImpact:
          'Visitors who click the link reach an error page, which hurts trust and may lose them.',
        recommendation: isExternal
          ? 'Update the link to the current address or remove it.'
          : 'Fix the link target, restore the page, or add a redirect.',
        category: 'Navigation' as const,
        severity: (l.inNav && !isExternal ? 'High' : isExternal ? 'Low' : 'Medium') as
          'High' | 'Low' | 'Medium',
        stepsToReproduce: [`Open ${l.foundOn}`, `Click the link "${l.text || l.href}"`],
        notes: { target, status: res.status, error: res.error },
        recheck: { kind: 'http-status', url: target },
      };
      if (reported.has(fingerprint)) await ctx.finding(draft);
      else {
        reported.add(fingerprint);
        await withPage(context, l.foundOn, (p) => ctx.finding(draft, { page: p })).catch(() =>
          ctx.finding(draft),
        );
      }
    }
  };

  for (const [target, occ] of internal) {
    await ctx.guard.assertActive();
    const known = byUrl.get(target);
    if (!known && !ctx.robotsAllowed(target)) {
      await ctx.scenario({
        testingType: 'functional',
        name: `Internal link works: ${pathOf(target)}`,
        status: 'blocked',
        blockedReason: BLOCKED_REASONS.robots,
        pageUrl: occ[0]?.foundOn,
        details: { target },
      });
      continue;
    }
    const res: Checked = known
      ? { status: known.statusCode, error: known.error }
      : await check(ctx, target);
    await report(target, occ, res, false);
  }
  let n = 0;
  await mapPool(external, 4, async ([target, occ]) => {
    await ctx.guard.assertActive();
    if (n++ % 4 === 3) await sleep(200);
    await report(target, occ, await check(ctx, target), true);
  });
}
