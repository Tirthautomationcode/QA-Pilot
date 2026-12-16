import type { Page } from 'playwright';
import { BLOCKED_REASONS } from '@qa-pilot/shared';
import { normalizeCrawlUrl } from '../../crawler/urls';
import { pathOf, visit } from '../helpers';
import type { ModuleContext } from '../types';
import type { Journey } from './plan';

const DESKTOP = { width: 1366, height: 768 };
const same = (a: string, b: string) => {
  const x = new URL(a);
  const y = new URL(b);
  const trim = (p: string) => p.replace(/\/+$/, '') || '/';
  return x.origin === y.origin && trim(x.pathname) === trim(y.pathname);
};

/** Clicks the link to `target` if the page has one; the SafetyGuard decides whether the click is allowed. */
async function follow(
  ctx: ModuleContext,
  page: Page,
  target: string,
): Promise<'clicked' | 'no-link'> {
  const hrefs = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]')).map((a, i) => ({
      i,
      href: a.href,
      blank: a.target === '_blank',
    })),
  );
  const hit = hrefs.find((h) => !h.blank && normalizeCrawlUrl(h.href) === target);
  if (!hit) return 'no-link';
  const before = page.url();
  const res = await ctx.guard.safeClick(page.locator('a[href]').nth(hit.i), { timeout: 5000 });
  if (!res.clicked) return 'no-link';
  await page.waitForURL((u) => u.href !== before, { timeout: 8000 }).catch(() => undefined);
  await page.waitForLoadState('load', { timeout: 8000 }).catch(() => undefined);
  return 'clicked';
}

const hasPostForm = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.forms).some(
      (f) =>
        (f.method || 'get').toLowerCase() !== 'get' &&
        !!f.querySelector('button, input[type=submit], input[type=image]'),
    ),
  );

const forwardLinks = (page: Page) =>
  page.evaluate(() => {
    const here = location.pathname.replace(/\/+$/, '');
    return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
      (a) =>
        a.origin === location.origin &&
        a.pathname.replace(/\/+$/, '') !== here &&
        !a.getAttribute('href')?.startsWith('#'),
    ).length;
  });

/** Executes one journey deterministically. Nothing is ever submitted. */
export async function runJourney(ctx: ModuleContext, j: Journey): Promise<void> {
  const context = await ctx.newContext(DESKTOP);
  const reached: string[] = [];
  let failed: string | null = null;
  const t0 = Date.now();
  try {
    const page = await context.newPage();
    for (const [i, step] of j.steps.entries()) {
      await ctx.guard.assertActive();
      let via: 'goto' | 'link' = 'goto';
      if (i > 0 && step.action === 'click' && (await follow(ctx, page, step.url)) === 'clicked')
        via = 'link';
      else {
        const v = await visit(page, step.url);
        if (v.error || (v.status !== null && v.status >= 400)) {
          failed = `Step ${i + 1} (${pathOf(step.url)}) did not load (${v.error ?? `HTTP ${v.status}`})`;
          break;
        }
      }
      reached.push(page.url());
      const base = {
        testingType: 'e2e' as const,
        url: page.url(),
        stepsToReproduce: j.steps
          .slice(0, i + 1)
          .map((s, n) => (n === 0 ? `Open ${s.url}` : `Click the link to ${pathOf(s.url)}`)),
      };
      if (!same(page.url(), step.url) && via === 'link')
        await ctx.finding(
          {
            ...base,
            ruleId: 'e2e.unexpected-redirect',
            fingerprint: `e2e.redirect|${pathOf(step.url)}|${pathOf(page.url())}`,
            section: 'Navigation',
            title: 'A link redirects to a different page than it points to',
            currentBehavior: `The link to ${pathOf(step.url)} ends up on ${pathOf(page.url())}.`,
            expectedBehavior: 'A link opens the page it points to.',
            uxImpact: 'Visitors land somewhere they did not expect.',
            recommendation:
              'Point the link at its final destination, or confirm the redirect is intended.',
            category: 'Navigation',
            severity: 'Low',
            kind: 'observation',
            notes: { clicked: step.url, landedOn: page.url() },
            recheck: { journey: j },
          },
          { page },
        );
      if (i > 0 && (await forwardLinks(page)) === 0)
        await ctx.finding(
          {
            ...base,
            ruleId: 'e2e.dead-end',
            fingerprint: `e2e.dead-end|${pathOf(page.url())}`,
            section: 'Navigation',
            title: 'Page is a dead end with no links to other pages',
            currentBehavior: `${pathOf(page.url())} has no links to any other page, not even the main menu.`,
            expectedBehavior:
              'Every page offers a way to continue, such as the site menu or a home link.',
            uxImpact: 'Visitors can only leave with the browser Back button.',
            recommendation: 'Add the site header or footer navigation to this page.',
            category: 'Navigation',
            severity: 'Medium',
            notes: { journey: j.name },
            recheck: { journey: j },
          },
          { page },
        );
    }
    if (!failed && reached.length > 1) await checkBackNavigation(ctx, page, reached, j);
    const last = reached.at(-1);
    if (!failed && last && (j.endsWithRestrictedAction || (await hasPostForm(page)))) {
      ctx.guard.reportBlocked({
        kind: 'click',
        blockedReason: BLOCKED_REASONS.productionSafety,
        name: `Journey "${j.name}": submit the form on ${pathOf(last)}`,
        details: { journey: j.name, stoppedBefore: 'form submit' },
      });
    }
  } finally {
    await context.close().catch(() => undefined);
  }
  await ctx.scenario({
    testingType: 'e2e',
    name: `Journey: ${j.name}`,
    status: failed ? 'failed' : 'passed',
    pageUrl: j.steps[0]?.url,
    durationMs: Date.now() - t0,
    details: { source: j.source, steps: j.steps.map((s) => s.url), reached, failed },
  });
}

/** Walks the history backwards: every Back must land on the page before. */
async function checkBackNavigation(
  ctx: ModuleContext,
  page: Page,
  reached: string[],
  j: Journey,
): Promise<void> {
  for (let k = reached.length - 2; k >= 0; k--) {
    const from = page.url();
    const expected = reached[k]!;
    await page.goBack({ timeout: 8000, waitUntil: 'domcontentloaded' }).catch(() => null);
    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => undefined);
    if (same(page.url(), expected)) continue;
    await ctx.finding(
      {
        testingType: 'e2e',
        ruleId: 'e2e.broken-back-navigation',
        fingerprint: `e2e.back|${pathOf(from)}|${pathOf(expected)}`,
        url: from,
        section: 'Navigation',
        title: 'Browser Back button does not return to the previous page',
        currentBehavior: `Pressing Back on ${pathOf(from)} goes to ${pathOf(page.url())} instead of ${pathOf(expected)}.`,
        expectedBehavior: 'Back returns to the page the visitor came from.',
        uxImpact: 'Visitors get lost, and may leave the site.',
        recommendation: 'Check redirects and scripts that rewrite the browser history.',
        category: 'Navigation',
        severity: 'Medium',
        stepsToReproduce: [`Follow the journey "${j.name}"`, 'Press the browser Back button'],
        notes: { from, expected, actual: page.url() },
        recheck: { journey: j },
      },
      { page },
    );
    return;
  }
}
