import { ALL_VIEWPORT_WIDTHS } from '@qa-pilot/shared';
import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import {
  sampleEvenly,
  viewportHeight,
  viewportKind,
  viewportLabel,
  type LayoutMetrics,
} from '../layout-rules';
import type { ModuleContext, TestModule } from '../types';
import {
  reportClipped,
  reportImages,
  reportOverflow,
  reportOverlaps,
  type ScanTarget,
} from '../ui/report';
import { scanLayout, settle } from '../ui/scan';
import { checkOtherBrowser, refKey } from './crossbrowser';
import { testMobileMenu } from './menu';
import { reportTouch } from './touch';

export const responsiveModule: TestModule = {
  id: 'cross-browser',
  step: 'Cross-browser & Responsive',
  name: 'Cross-browser & Responsive testing',
  async run(ctx) {
    await runResponsive(ctx);
    return ctx.result();
  },
};

const toViewport = (width: number) => ({ width, height: viewportHeight(width) });

async function runResponsive(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.responsivePages);
  if (pages.length === 0) return;
  const widths = [
    ...new Set(ctx.config.viewports.length ? ctx.config.viewports : ALL_VIEWPORT_WIDTHS),
  ].sort((a, b) => a - b);
  const sample = sampleEvenly(widths, ctx.limits.viewportSample).map(toViewport);
  await ctx.log(
    `Responsive: ${pages.length} page(s) × ${sample.length} viewport(s) (${sample.map((v) => v.width).join(', ')}) in ${ctx.browserId}`,
  );
  const reference = new Map<string, LayoutMetrics>();
  const home = pages.find((p) => p.depth === 0) ?? pages[0]!;

  for (const viewport of sample) {
    const kind = viewportKind(viewport.width);
    const context = await ctx.newContext(viewport);
    try {
      await mapPool(
        pages,
        2,
        async (ref) => {
          await ctx.guard.assertActive();
          const page = await context.newPage();
          try {
            const v = await visit(page, ref.url);
            if (v.error || (v.status !== null && v.status >= 400)) return;
            await settle(page);
            const scan = await scanLayout(page);
            reference.set(refKey(ref.url, viewport.width), scan.metrics);
            const t: ScanTarget = { ctx, page, ref, viewport, type: 'cross-browser' };
            await reportOverflow(t, scan);
            await reportOverlaps(t, scan);
            await reportClipped(t, scan);
            await reportImages(t, scan);
            if (kind !== 'desktop') await reportTouch(t, scan, kind === 'mobile');
          } finally {
            await page.close().catch(() => undefined);
          }
        },
        (ref, err) => {
          void ctx.scenario({
            testingType: 'cross-browser',
            name: `Responsive checks: ${pathOf(ref.url)} @ ${viewportLabel(viewport)}`,
            status: 'skipped',
            pageUrl: ref.url,
            details: { error: err instanceof Error ? err.message : String(err) },
          });
        },
      );
      // The menu belongs to the site template, but templates differ: test the home page and three more.
      if (viewport.width <= 768)
        for (const ref of [home, ...pages.filter((p) => p !== home).slice(0, 3)]) {
          await ctx.guard.assertActive();
          const page = await context.newPage();
          try {
            const v = await visit(page, ref.url);
            if (!v.error && (v.status ?? 200) < 400) {
              await settle(page);
              await testMobileMenu(ctx, page, ref, viewport);
            }
          } finally {
            await page.close().catch(() => undefined);
          }
        }
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  // Cross-browser: compare at the smallest and largest sampled viewport.
  const others = ctx.config.browsers.filter((b) => b !== ctx.browserId);
  const diffViewports = sampleEvenly(sample, 2);
  for (const id of others) await checkOtherBrowser(ctx, id, pages, diffViewports, reference);
}
