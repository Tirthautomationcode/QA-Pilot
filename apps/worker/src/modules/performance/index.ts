import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import { settle } from '../ui/scan';
import type { ModuleContext, TestModule } from '../types';
import { BLOCKED_REASONS } from '@qa-pilot/shared';
import { reportAssets, type Header } from './assets';
import { runLighthouse, type FormFactor } from './lighthouse';
import { collectMeasure, interactForInp, perfInitScript } from './measure';
import { reportMetric } from './report';
import type { MetricId } from './thresholds';

export const performanceModule: TestModule = {
  id: 'performance',
  step: 'Performance',
  name: 'Performance testing',
  async run(ctx) {
    await runPerformance(ctx);
    return ctx.result();
  },
};

const DESKTOP = { width: 1366, height: 768 };
const VITALS: [keyof import('./measure').PageMeasure['vitals'], MetricId][] = [
  ['TTFB', 'ttfb'],
  ['FCP', 'fcp'],
  ['LCP', 'lcp'],
  ['CLS', 'cls'],
  ['INP', 'inp'],
];

async function runPerformance(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.perfPages);
  const context = await ctx.newContext(DESKTOP);
  await context.addInitScript(perfInitScript());
  try {
    await mapPool(
      pages,
      1, // one at a time: parallel loads would distort each other's timings
      async (ref) => {
        await ctx.guard.assertActive();
        const headers = new Map<string, Header>();
        const page = await context.newPage();
        page.on('response', (r) => {
          const h = r.headers();
          headers.set(r.url(), {
            contentType: h['content-type'],
            contentEncoding: h['content-encoding'],
          });
        });
        try {
          const v = await visit(page, ref.url);
          if (v.error || (v.status !== null && v.status >= 400)) return;
          await settle(page);
          await interactForInp(page);
          const m = await collectMeasure(page);
          const src = {
            tool: 'web-vitals' as const,
            label: 'desktop session',
            viewport: `${DESKTOP.width}×${DESKTOP.height}`,
            fingerprintPrefix: 'perf-session',
          };
          for (const [key, metric] of VITALS) {
            const value = m.vitals[key];
            if (value === undefined) {
              await ctx.scenario({
                testingType: 'performance',
                name: `${key} measured: ${pathOf(ref.url)}`,
                status: 'skipped',
                pageUrl: ref.url,
                details: {
                  reason: 'The browser reported no value (no interaction or paint to measure).',
                },
              });
              continue;
            }
            await reportMetric(ctx, ref, metric, value, src, page);
          }
          await reportAssets(ctx, page, ref, m, headers);
        } finally {
          await page.close().catch(() => undefined);
        }
      },
      (ref, err) => {
        void ctx.scenario({
          testingType: 'performance',
          name: `Performance checks: ${pathOf(ref.url)}`,
          status: 'skipped',
          pageUrl: ref.url,
          details: { error: err instanceof Error ? err.message : String(err) },
        });
      },
    );
  } finally {
    await context.close().catch(() => undefined);
  }
  // Lighthouse is slow, so a re-check run skips it (validation re-runs those metrics itself).
  if (!ctx.recheck) await runLighthousePages(ctx, pages.slice(0, ctx.limits.lighthousePages));
}

const LH_VIEWPORT: Record<FormFactor, string> = { mobile: '412×823', desktop: '1350×940' };

async function runLighthousePages(
  ctx: ModuleContext,
  pages: import('../types').PageRef[],
): Promise<void> {
  const lhMetrics: [keyof import('./lighthouse').LighthouseMetrics, MetricId][] = [
    ['score', 'score'],
    ['lcpMs', 'lcp'],
    ['cls', 'cls'],
    ['tbtMs', 'tbt'],
    ['fcpMs', 'fcp'],
    ['ttfbMs', 'ttfb'],
    ['speedIndexMs', 'speedIndex'],
  ];
  let worked = false;
  for (const ref of pages)
    for (const formFactor of ['mobile', 'desktop'] as const) {
      await ctx.guard.assertActive();
      await ctx.log(`Lighthouse (${formFactor}): ${ref.url}`);
      const r = await runLighthouse(ref.url, formFactor, ctx.guard);
      if ('error' in r) {
        await ctx.scenario({
          testingType: 'performance',
          name: `Lighthouse ${formFactor}: ${pathOf(ref.url)}`,
          status: 'blocked',
          blockedReason: `${BLOCKED_REASONS.environment}: ${r.error}`,
          pageUrl: ref.url,
          details: { error: r.error },
        });
        await ctx.log(`Lighthouse unavailable: ${r.error}`, 'warn');
        if (!worked) return; // never worked in this environment: do not retry on every page
        continue;
      }
      worked = true;
      for (const [key, metric] of lhMetrics) {
        const value = r.metrics[key];
        if (value === null) continue;
        await reportMetric(ctx, ref, metric, value, {
          tool: 'Lighthouse',
          label: formFactor,
          viewport: LH_VIEWPORT[formFactor],
          fingerprintPrefix: `lh-${formFactor}`,
        });
      }
    }
}
