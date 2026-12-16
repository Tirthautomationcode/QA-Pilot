import type { BrowserId } from '@qa-pilot/shared';

import { diffLayout, viewportLabel, type LayoutDiff, type LayoutMetrics } from '../layout-rules';
import { mapPool, pathOf, visit } from '../helpers';
import type { ModuleContext, PageRef } from '../types';
import { reportImages, reportOverflow, reportOverlaps, type ScanTarget } from '../ui/report';
import { scanLayout, settle } from '../ui/scan';

export const BROWSER_LABEL: Record<BrowserId, string> = {
  chromium: 'Chromium',
  firefox: 'Firefox',
  webkit: 'Safari engine (WebKit)',
  edge: 'Microsoft Edge',
};

export type ReferenceMetrics = Map<string, LayoutMetrics>;
export const refKey = (url: string, width: number) => `${url}@${width}`;

const DIFF_COPY: Record<
  LayoutDiff['kind'],
  { rule: string; severity: 'Medium' | 'Low'; title: string; fix: string }
> = {
  'missing-element': {
    rule: 'xbrowser.element-missing',
    severity: 'Medium',
    title: 'Element is missing',
    fix: 'Check the CSS/JS for browser-specific rules (@supports, vendor prefixes, unsupported features) that hide this element.',
  },
  height: {
    rule: 'xbrowser.height-difference',
    severity: 'Low',
    title: 'Page height differs a lot',
    fix: 'Compare the layout in both browsers; often caused by fonts, unsupported CSS or different default styles.',
  },
  overflow: {
    rule: 'xbrowser.overflow',
    severity: 'Medium',
    title: 'Page scrolls sideways',
    fix: 'Find the element that is wider in this browser and make it responsive.',
  },
};

/**
 * Runs the layout checks in one non-reference browser and compares the page with the reference
 * browser's metrics. An unavailable browser is reported as Blocked – Environment unavailable.
 */
export async function checkOtherBrowser(
  ctx: ModuleContext,
  id: BrowserId,
  pages: PageRef[],
  viewports: { width: number; height: number }[],
  reference: ReferenceMetrics,
): Promise<void> {
  const label = BROWSER_LABEL[id];
  if (!(await ctx.pool.isAvailable(id))) {
    await ctx.scenario({
      testingType: 'cross-browser',
      name: `Browser available: ${label}`,
      status: 'blocked',
      browser: id,
      blockedReason: ctx.pool.unavailableReason(id),
    });
    await ctx.log(`${label}: ${ctx.pool.unavailableReason(id)}`, 'warn');
    return;
  }
  const bctx = await ctx.forBrowser(id);
  for (const viewport of viewports) {
    const context = await bctx.newContext(viewport);
    try {
      await mapPool(
        pages,
        2,
        async (ref) => {
          await ctx.guard.assertActive();
          const page = await context.newPage();
          try {
            const v = await visit(page, ref.url);
            if (v.error || (v.status !== null && v.status >= 400)) {
              await ctx.scenario({
                testingType: 'cross-browser',
                name: `Loads in ${label}: ${pathOf(ref.url)}`,
                status: 'failed',
                pageUrl: ref.url,
                browser: id,
                viewport: viewportLabel(viewport),
                details: { error: v.error, status: v.status },
              });
              return;
            }
            await settle(page);
            const scan = await scanLayout(page);
            const t: ScanTarget = { ctx: bctx, page, ref, viewport, type: 'cross-browser' };
            await reportOverflow(t, scan);
            await reportOverlaps(t, scan);
            await reportImages(t, scan);
            const base = reference.get(refKey(ref.url, viewport.width));
            const diffs = base ? diffLayout(base, scan.metrics) : [];
            const vp = viewportLabel(viewport);
            await ctx.scenario({
              testingType: 'cross-browser',
              name: `Layout matches reference browser (${label}): ${pathOf(ref.url)} @ ${vp}`,
              status: diffs.length ? 'failed' : base ? 'passed' : 'skipped',
              pageUrl: ref.url,
              browser: id,
              viewport: vp,
              details: { diffs },
            });
            for (const d of diffs) {
              const c = DIFF_COPY[d.kind];
              await bctx.finding(
                {
                  testingType: 'cross-browser',
                  ruleId: c.rule,
                  fingerprint: `xbrowser:${d.kind}:${id}:${(d.ids ?? [pathOf(ref.url)])[0]}`,
                  url: ref.url,
                  pageScreen: ref.title ?? pathOf(ref.url),
                  section: d.ids?.length ? `Element #${d.ids[0]}` : 'Page layout',
                  title: `${c.title} in ${label}${d.ids?.[0] ? `: #${d.ids[0]}` : ''}`,
                  currentBehavior: d.detail,
                  expectedBehavior: 'The page looks and works the same in every supported browser.',
                  uxImpact: `Visitors using ${label} see a different, possibly broken, page.`,
                  recommendation: c.fix,
                  category: 'UI/Visual',
                  severity: c.severity,
                  kind: d.kind === 'height' ? 'observation' : 'bug',
                  confidence: d.kind === 'height' ? 0.6 : 0.85,
                  selector: d.ids?.[0] ? `#${d.ids[0]}` : undefined,
                  viewport: vp,
                  stepsToReproduce: [
                    `Open ${ref.url} in ${label} at ${vp}`,
                    'Compare with the same page in Chromium',
                  ],
                  notes: { diff: d, browser: id },
                  recheck: { kind: 'xbrowser', url: ref.url, browser: id, width: viewport.width },
                },
                { page },
              );
            }
          } finally {
            await page.close().catch(() => undefined);
          }
        },
        (ref, err) => {
          void ctx.scenario({
            testingType: 'cross-browser',
            name: `Checked in ${label}: ${pathOf(ref.url)}`,
            status: 'skipped',
            pageUrl: ref.url,
            browser: id,
            details: { error: err instanceof Error ? err.message : String(err) },
          });
        },
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }
}
