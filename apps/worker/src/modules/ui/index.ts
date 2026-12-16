import { reviewPage } from '../../ai/review';
import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import type { ModuleContext, PageRef, TestModule } from '../types';
import {
  reportClipped,
  reportFonts,
  reportImages,
  reportOverflow,
  reportOverlaps,
  reportStyles,
  reportTypography,
  type ScanTarget,
} from './report';
import { scanLayout, settle } from './scan';

const DESKTOP = { width: 1366, height: 768 };

export const uiModule: TestModule = {
  id: 'ui',
  step: 'UI / Visual',
  name: 'UI / Visual testing',
  async run(ctx) {
    await runUi(ctx);
    return ctx.result();
  },
};

async function runUi(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.uiPages);
  const aiUrls = new Set(pages.slice(0, ctx.limits.aiPages).map((p) => p.url));
  const context = await ctx.newContext(DESKTOP);
  try {
    await mapPool(
      pages,
      2,
      async (ref: PageRef) => {
        await ctx.guard.assertActive();
        const page = await context.newPage();
        try {
          const v = await visit(page, ref.url);
          if (v.error || (v.status !== null && v.status >= 400)) {
            await ctx.scenario({
              testingType: 'ui',
              name: `UI checks: ${pathOf(ref.url)}`,
              status: 'skipped',
              pageUrl: ref.url,
              details: { error: v.error, status: v.status },
            });
            return;
          }
          await settle(page);
          const scan = await scanLayout(page);
          const t: ScanTarget = { ctx, page, ref, viewport: DESKTOP, type: 'ui' };
          await reportOverflow(t, scan);
          await reportOverlaps(t, scan);
          await reportClipped(t, scan);
          await reportImages(t, scan);
          await reportFonts(t, scan);
          await reportStyles(t, scan);
          await reportTypography(t, scan);
          if (ctx.config.aiVisualAnalysis && aiUrls.has(ref.url)) {
            const done = ctx
              .result()
              .findings.filter((f) => f.url === ref.url && f.testingType === 'ui')
              .map((f) => f.title);
            await reviewPage(ctx, page, ref, 'visual-review', 'ui', DESKTOP, done);
          }
        } finally {
          await page.close().catch(() => undefined);
        }
      },
      (ref, err) => {
        void ctx.scenario({
          testingType: 'ui',
          name: `UI checks: ${pathOf(ref.url)}`,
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
