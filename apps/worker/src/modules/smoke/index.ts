import type { Page } from 'playwright';
import { BLOCKED_REASONS } from '@qa-pilot/shared';
import { normalizeCrawlUrl } from '../../crawler/urls';
import { safeFetch } from '../../safety';
import { USER_AGENT } from '../../browser/pool';
import { mapPool, pathOf, visit } from '../helpers';
import { looksLikeSoft404, severityForPageStatus } from '../rules';
import type { ModuleContext, PageRef, TestModule } from '../types';

interface Inspection {
  title: string;
  h1: string | null;
  textLen: number;
  visibleCount: number;
  landmarks: { header: boolean; nav: boolean; main: boolean; footer: boolean };
  navHrefs: string[];
}

function inspect(page: Page): Promise<Inspection> {
  return page.evaluate(() => {
    const w = window as unknown as { __qa: { visible(e: Element): boolean } };
    const any = (sel: string) =>
      Array.from(document.querySelectorAll(sel)).some((e) => w.__qa.visible(e));
    const skip = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'HEAD']);
    let visibleCount = 0;
    for (const el of Array.from(document.body?.querySelectorAll('*') ?? []).slice(0, 600))
      if (!skip.has(el.tagName) && w.__qa.visible(el)) visibleCount++;
    return {
      title: document.title.trim(),
      h1: document.querySelector('h1')?.textContent?.trim() ?? null,
      textLen: (document.body?.innerText ?? '').trim().length,
      visibleCount,
      landmarks: {
        header: any('header, [role=banner]'),
        nav: any('nav, [role=navigation]'),
        main: any('main, [role=main]'),
        footer: any('footer, [role=contentinfo]'),
      },
      navHrefs: Array.from(
        document.querySelectorAll<HTMLAnchorElement>(
          'header a[href], nav a[href], [role=navigation] a[href]',
        ),
      ).map((a) => a.href),
    };
  });
}

const LANDMARK_LABEL = {
  header: 'header',
  nav: 'navigation',
  main: 'main content area',
  footer: 'footer',
} as const;

export const smokeModule: TestModule = {
  id: 'smoke',
  step: 'Smoke',
  name: 'Smoke testing',
  async run(ctx) {
    await runSmoke(ctx);
    return ctx.result();
  },
};

async function runSmoke(ctx: ModuleContext): Promise<void> {
  const pages = ctx.pages.slice(0, ctx.limits.maxPages);
  const byUrl = new Map(ctx.pages.map((p) => [p.url, p]));
  const browser = ctx.browserId;
  const nav = new Set<string>();
  const context = await ctx.newContext();
  try {
    const checkPage = async (ref: PageRef, isHome: boolean) => {
      await ctx.guard.assertActive();
      const t0 = Date.now();
      const path = pathOf(ref.url);
      const isKey = () => isHome || ref.depth <= 1 || nav.has(ref.url);
      const base = {
        testingType: 'smoke' as const,
        pageUrl: ref.url,
        browser,
        viewport: '1366×768',
      };
      const steps = [`Open ${ref.url} in ${ctx.device()}`];

      // 1. HTTP status / load success (uses the crawler's observation; re-checked below when the page renders)
      if (ref.error || ref.statusCode === null || ref.statusCode >= 400) {
        const sev = severityForPageStatus({
          status: ref.statusCode,
          error: ref.error,
          isHome,
          isKey: isKey(),
        });
        const what = ref.error
          ? `failed to load (${ref.error})`
          : `returned HTTP ${ref.statusCode}`;
        await ctx.scenario({
          ...base,
          name: `Page loads: ${path}`,
          status: 'failed',
          durationMs: Date.now() - t0,
          details: { statusCode: ref.statusCode, error: ref.error },
        });
        await ctx.finding({
          testingType: 'smoke',
          ruleId: 'smoke.page-status',
          fingerprint: `broken-page:${ref.url}`,
          url: ref.url,
          pageScreen: ref.title ?? path,
          section: 'Page',
          title: ref.error
            ? `Page fails to load: ${path}`
            : `Page returns HTTP ${ref.statusCode}: ${path}`,
          currentBehavior: `The page ${what}.${ref.error?.includes('REDIRECTS') ? ' It redirects in a loop.' : ''}`,
          expectedBehavior: 'The page loads successfully (HTTP 200).',
          uxImpact: isHome
            ? 'Visitors cannot use the site at all.'
            : 'Visitors following links to this page see an error instead of content.',
          recommendation:
            ref.statusCode === 404
              ? 'Restore the page, redirect it to the right destination, or remove links pointing to it.'
              : 'Check the server logs for this URL and fix the underlying error.',
          category: 'Functional',
          severity: sev,
          stepsToReproduce: steps,
          notes: { statusCode: ref.statusCode, error: ref.error, parent: ref.depth > 0 },
          recheck: { kind: 'http-status', url: ref.url },
        });
        return;
      }
      if (ref.contentType && !/html/.test(ref.contentType)) return;

      const page = await context.newPage();
      try {
        const v = await visit(page, ref.url);
        if (v.error || (v.status !== null && v.status >= 400)) {
          await ctx.scenario({
            ...base,
            name: `Page loads: ${path}`,
            status: 'failed',
            durationMs: v.loadMs,
            details: { error: v.error, status: v.status },
          });
          return;
        }
        await ctx.scenario({
          ...base,
          name: `Page loads: ${path}`,
          status: 'passed',
          durationMs: v.loadMs,
          details: { status: v.status, loadMs: v.loadMs },
        });
        const info = await inspect(page);
        if (isHome)
          for (const h of info.navHrefs) {
            const n = normalizeCrawlUrl(h, ref.url);
            if (n) nav.add(n);
          }

        // 2. Blank screen
        const blank = info.textLen < 10 && info.visibleCount < 3;
        await ctx.scenario({
          ...base,
          name: `Page has visible content: ${path}`,
          status: blank ? 'failed' : 'passed',
          details: { textLen: info.textLen, visibleCount: info.visibleCount },
        });
        if (blank) {
          await ctx.finding(
            {
              testingType: 'smoke',
              ruleId: 'smoke.blank-page',
              fingerprint: `blank-page:${ref.url}`,
              url: ref.url,
              pageScreen: ref.title ?? path,
              section: 'Page body',
              title: `Blank page: ${path}`,
              currentBehavior: `The page loads (HTTP ${v.status}) but shows almost nothing (${info.textLen} characters of text, ${info.visibleCount} visible elements).`,
              expectedBehavior: 'The page shows its content.',
              uxImpact: 'Visitors see an empty screen and cannot tell whether the site is working.',
              recommendation:
                'Check for JavaScript errors or failed data requests that stop the page from rendering.',
              category: 'Functional',
              severity: isKey() ? 'High' : 'Medium',
              stepsToReproduce: steps,
              notes: { textLen: info.textLen, visibleCount: info.visibleCount },
              recheck: { kind: 'blank-page', url: ref.url },
            },
            { page },
          );
        }

        // 3. Title
        const noTitle = info.title.length === 0;
        await ctx.scenario({
          ...base,
          name: `Has <title>: ${path}`,
          status: noTitle ? 'failed' : 'passed',
          details: { title: info.title },
        });
        if (noTitle) {
          await ctx.finding(
            {
              testingType: 'smoke',
              ruleId: 'smoke.missing-title',
              fingerprint: `missing-title:${ref.url}`,
              url: ref.url,
              pageScreen: path,
              section: 'Page <head>',
              title: `Page has no title: ${path}`,
              currentBehavior: 'The <title> element is missing or empty.',
              expectedBehavior: 'Every page has a short, descriptive title.',
              uxImpact:
                'Browser tabs, bookmarks and search results show a blank or generic name, which hurts navigation and SEO.',
              recommendation: 'Add a unique, descriptive <title> to this page.',
              category: 'SEO',
              severity: 'Low',
              stepsToReproduce: steps,
              recheck: { kind: 'title', url: ref.url },
            },
            { page },
          );
        }

        // 4. Landmarks (a template-level problem: same fingerprint across pages so Phase 6 merges them)
        const missing = (Object.keys(info.landmarks) as (keyof Inspection['landmarks'])[]).filter(
          (k) => !info.landmarks[k],
        );
        await ctx.scenario({
          ...base,
          name: `Landmarks visible: ${path}`,
          status: missing.length ? 'failed' : 'passed',
          details: { landmarks: info.landmarks },
        });
        for (const k of missing) {
          await ctx.finding(
            {
              testingType: 'smoke',
              ruleId: 'smoke.missing-landmark',
              fingerprint: `missing-landmark:${k}`,
              url: ref.url,
              pageScreen: ref.title ?? path,
              section: 'Page layout',
              title: `No visible ${LANDMARK_LABEL[k]} landmark`,
              currentBehavior: `No visible <${k === 'nav' ? 'nav' : k}> (or matching ARIA role) was found on this page.`,
              expectedBehavior: `The page has a visible ${LANDMARK_LABEL[k]} region.`,
              uxImpact:
                'Screen-reader and keyboard users lose a shortcut for moving around the page, and the page structure is unclear.',
              recommendation: `Use the semantic <${k === 'nav' ? 'nav' : k}> element (or the equivalent ARIA landmark role) for this region.`,
              category: 'Accessibility',
              severity: 'Low',
              stepsToReproduce: steps,
              notes: { landmark: k },
              recheck: { kind: 'landmark', url: ref.url, landmark: k },
            },
            { page },
          );
        }

        // 5. Soft 404
        if (looksLikeSoft404(info.title, info.h1)) {
          await ctx.scenario({
            ...base,
            name: `Not a soft 404: ${path}`,
            status: 'failed',
            details: { title: info.title, h1: info.h1 },
          });
          await ctx.finding(
            {
              testingType: 'smoke',
              ruleId: 'smoke.soft-404',
              fingerprint: `soft-404:${ref.url}`,
              url: ref.url,
              pageScreen: ref.title ?? path,
              section: 'Page',
              title: `"Not found" page returns HTTP 200: ${path}`,
              currentBehavior: `The page says "${info.h1 ?? info.title}" but the server answers HTTP ${v.status}.`,
              expectedBehavior: 'Missing pages return HTTP 404 (or 410).',
              uxImpact:
                'Search engines index the error page and broken links are not detected by monitoring tools.',
              recommendation:
                'Return a real 404 status for missing content, or redirect the URL to the correct page.',
              category: 'Functional',
              severity: 'Medium',
              stepsToReproduce: steps,
              notes: { status: v.status },
              recheck: { kind: 'soft-404', url: ref.url },
            },
            { page },
          );
        }
      } finally {
        await page.close().catch(() => undefined);
      }
    };

    // Home first: it tells us which links are "primary navigation".
    const home = pages.find((p) => p.depth === 0) ?? pages[0];
    if (home) await checkPage(home, true).catch(handle(ctx, home));
    await mapPool(
      pages.filter((p) => p !== home),
      2,
      (p) => checkPage(p, false),
      (p, err) => void handle(ctx, p)(err),
    );

    // Primary navigation links resolve.
    for (const href of [...nav].slice(0, 60)) {
      await ctx.guard.assertActive();
      const known = byUrl.get(href);
      let status: number | null = known?.statusCode ?? null;
      let error: string | null = known?.error ?? null;
      if (!known && !ctx.robotsAllowed(href)) {
        await ctx.scenario({
          testingType: 'smoke',
          name: `Primary nav link resolves: ${pathOf(href)}`,
          status: 'blocked',
          blockedReason: BLOCKED_REASONS.robots,
          pageUrl: home?.url,
          details: { href },
        });
        continue;
      }
      if (!known) {
        try {
          status = (await safeFetch(href, ctx.guard, { method: 'GET', userAgent: USER_AGENT }))
            .status;
        } catch (e) {
          error = e instanceof Error ? e.message : 'request failed';
        }
      }
      const broken = error !== null || (status !== null && status >= 400);
      await ctx.scenario({
        testingType: 'smoke',
        name: `Primary nav link resolves: ${pathOf(href)}`,
        status: broken ? 'failed' : 'passed',
        pageUrl: home?.url,
        details: { href, status, error },
      });
      if (broken) {
        await ctx.finding({
          testingType: 'smoke',
          ruleId: 'smoke.nav-link-broken',
          fingerprint: `broken-page:${href}`,
          url: home?.url ?? href,
          pageScreen: home?.title ?? 'Home',
          section: 'Header › Main navigation',
          title: `Main navigation link is broken: ${pathOf(href)}`,
          currentBehavior: `A link in the main navigation leads to ${href}, which ${error ? `fails (${error})` : `returns HTTP ${status}`}.`,
          expectedBehavior: 'Every main navigation link opens a working page.',
          uxImpact:
            'Visitors using the main menu hit a dead end on a page that is prominently advertised.',
          recommendation: 'Fix or remove the menu item, or restore the destination page.',
          category: 'Navigation',
          severity: 'High',
          stepsToReproduce: [
            `Open ${home?.url ?? ctx.baseUrl}`,
            `Click the "${pathOf(href)}" item in the main navigation`,
          ],
          notes: { href, status, error },
          recheck: { kind: 'http-status', url: href },
        });
      }
    }
  } finally {
    await context.close().catch(() => undefined);
  }
}

const handle = (ctx: ModuleContext, ref: PageRef) => async (err: unknown) => {
  if (err instanceof Error && err.name === 'RunStoppedError') throw err;
  await ctx.scenario({
    testingType: 'smoke',
    name: `Page checked: ${pathOf(ref.url)}`,
    status: 'skipped',
    pageUrl: ref.url,
    details: { error: err instanceof Error ? err.message : String(err) },
  });
};
