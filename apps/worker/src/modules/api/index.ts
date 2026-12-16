import { USER_AGENT } from '../../browser/pool';
import { safeFetch } from '../../safety';
import { collectItems } from '../functional/interactions';
import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import type { ModuleContext, PageRef, TestModule } from '../types';
import { settle } from '../ui/scan';
import { record, type Entry } from './collect';
import { reportRecording } from './report';
import { pathKey, responsesConsistent } from './rules';

export const apiModule: TestModule = {
  id: 'api',
  step: 'API',
  name: 'API testing (passive)',
  async run(ctx) {
    await runApi(ctx);
    return ctx.result();
  },
};

async function runApi(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.apiPages);
  const context = await ctx.newContext({ width: 1366, height: 768 });
  const resent = new Set<string>();
  try {
    await mapPool(
      pages,
      2,
      async (ref) => {
        await ctx.guard.assertActive();
        const page = await context.newPage();
        try {
          const rec = record(page);
          const v = await visit(page, ref.url);
          if (v.error || (v.status !== null && v.status >= 400)) return;
          await settle(page);
          await interact(ctx, page, ref);
          await rec.settled();
          const hasPassword = await page
            .evaluate(() => !!document.querySelector('input[type=password]'))
            .catch(() => false);
          await reportRecording(ctx, page, ref, rec, hasPassword);
          await checkConsistency(ctx, page, ref, rec.entries, resent);
        } finally {
          await page.close().catch(() => undefined);
        }
      },
      (ref, err) => {
        void ctx.scenario({
          testingType: 'api',
          name: `API checks: ${pathOf(ref.url)}`,
          status: 'skipped',
          pageUrl: ref.url,
          details: { error: err instanceof Error ? err.message : String(err) },
        });
      },
    );
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** Safe clicks (through the guard) so calls made by interactions are recorded too. */
async function interact(
  ctx: ModuleContext,
  page: import('playwright').Page,
  ref: PageRef,
): Promise<void> {
  const items = await collectItems(page, ctx.limits.apiInteractions);
  for (const item of items) {
    await ctx.guard.assertActive();
    await ctx.guard
      .safeClick(page.locator(item.selector), { timeout: 2000 })
      .catch((e: unknown) => {
        if (e instanceof Error && e.name === 'RunStoppedError') throw e;
      });
    await page.waitForTimeout(350);
    if (page.url() !== ref.url) await visit(page, ref.url);
  }
}

/** Re-sends same-origin GET calls once (GET only, never other methods) and compares the answers. */
async function checkConsistency(
  ctx: ModuleContext,
  page: import('playwright').Page,
  ref: PageRef,
  entries: Entry[],
  resent: Set<string>,
): Promise<void> {
  const origin = new URL(ref.url).origin;
  const candidates = entries
    .filter(
      (e) =>
        e.method === 'GET' &&
        (e.resourceType === 'xhr' || e.resourceType === 'fetch') &&
        e.url.startsWith(origin) &&
        (e.status ?? 500) < 400 &&
        e.body !== undefined &&
        ctx.robotsAllowed(e.url) &&
        !resent.has(e.url),
    )
    .slice(0, 3);
  for (const e of candidates) {
    resent.add(e.url);
    let second: { status: number; body: string } | undefined;
    try {
      const res = await safeFetch(e.url, ctx.guard, { method: 'GET', userAgent: USER_AGENT });
      second = { status: res.status, body: (await res.text()).slice(0, 2_000_000) };
    } catch {
      second = undefined;
    }
    const same = second
      ? responsesConsistent({ status: e.status ?? 200, body: e.body ?? '' }, second)
      : false;
    await ctx.scenario({
      testingType: 'api',
      name: `GET ${pathOf(e.url)} answers consistently: ${pathOf(ref.url)}`,
      status: same ? 'passed' : 'failed',
      pageUrl: ref.url,
      details: { first: e.status, second: second?.status },
    });
    if (same || !second) continue;
    await ctx.finding(
      {
        testingType: 'api',
        ruleId: 'api.inconsistent-response',
        fingerprint: `api-inconsistent:${pathKey(e.url)}`,
        url: ref.url,
        pageScreen: ref.title ?? pathOf(ref.url),
        section: `API ${pathOf(e.url)}`,
        title: `API gives different answers to the same GET: ${pathOf(e.url)}`.slice(0, 80),
        currentBehavior: `${e.url} answered HTTP ${e.status} the first time and HTTP ${second.status} when the same GET was sent again.`,
        expectedBehavior: 'The same GET request returns the same status and response structure.',
        uxImpact: 'Visitors see the feature work sometimes and fail at other times.',
        recommendation:
          'Look for race conditions, unstable upstream services or missing error handling behind this endpoint.',
        category: 'API',
        severity: 'Medium',
        kind: 'observation',
        confidence: 0.6,
        stepsToReproduce: [`Open ${ref.url}`, `Send GET ${e.url} twice and compare`],
        notes: {
          first: { status: e.status, bodyStart: e.body?.slice(0, 200) },
          second: { status: second.status, bodyStart: second.body.slice(0, 200) },
        },
      },
      { page },
    );
  }
}
