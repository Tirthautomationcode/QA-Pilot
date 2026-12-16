import { qaConfig } from '../../config';
import { pathOf } from '../rules';
import { viewportLabel } from '../layout-rules';
import type { ScanTarget } from '../ui/report';
import type { LayoutScan } from '../ui/scan';

/** Tap-target size (WCAG 2.5.8) and readable body text on touch-sized viewports. */
export async function reportTouch(t: ScanTarget, scan: LayoutScan, mobile: boolean): Promise<void> {
  const vp = viewportLabel(t.viewport);
  const small = scan.smallTargets;
  await t.ctx.scenario({
    testingType: 'cross-browser',
    name: `Tap targets are at least ${qaConfig.ui.minTapTargetPx}×${qaConfig.ui.minTapTargetPx}px: ${pathOf(t.ref.url)} @ ${vp}`,
    status: small.length ? 'failed' : 'passed',
    pageUrl: t.ref.url,
    viewport: vp,
    details: { count: small.length },
  });
  for (const s of small.slice(0, 5)) {
    await t.ctx.finding(
      {
        testingType: 'cross-browser',
        ruleId: 'responsive.small-tap-target',
        fingerprint: `tap-target:${s.selector}`,
        url: t.ref.url,
        pageScreen: t.ref.title ?? pathOf(t.ref.url),
        section: `Element ${s.label ? `"${s.label}"` : s.selector}`,
        title: `Tap target too small (${s.w}×${s.h}px): ${s.label || s.selector}`.slice(0, 80),
        currentBehavior: `This control is ${s.w}×${s.h}px; the minimum is ${qaConfig.ui.minTapTargetPx}×${qaConfig.ui.minTapTargetPx}px.`,
        expectedBehavior: `Touch targets are at least ${qaConfig.ui.minTapTargetPx}×${qaConfig.ui.minTapTargetPx} CSS px (WCAG 2.5.8).`,
        uxImpact:
          'People with large fingers or motor impairments often miss the control or hit its neighbour.',
        recommendation:
          'Increase the size or padding of the control to at least 24×24px (44×44px is more comfortable).',
        category: 'Responsive',
        severity: 'Low',
        selector: s.selector,
        viewport: vp,
        stepsToReproduce: [`Open ${t.ref.url} at ${vp}`, `Find ${s.selector} and measure it`],
        wcagCriterion: '2.5.8',
        notes: { width: s.w, height: s.h },
        recheck: {
          kind: 'layout',
          url: t.ref.url,
          rule: 'responsive.small-tap-target',
          selector: s.selector,
        },
      },
      { page: t.page },
    );
  }
  if (mobile && scan.bodyFontPx !== null) {
    const tiny = scan.bodyFontPx < qaConfig.ui.mobileBodyFontPx;
    await t.ctx.scenario({
      testingType: 'cross-browser',
      name: `Body text is readable (≥${qaConfig.ui.mobileBodyFontPx}px): ${pathOf(t.ref.url)} @ ${vp}`,
      status: tiny ? 'failed' : 'passed',
      pageUrl: t.ref.url,
      viewport: vp,
      details: { bodyFontPx: scan.bodyFontPx },
    });
    if (tiny)
      await t.ctx.finding(
        {
          testingType: 'cross-browser',
          ruleId: 'responsive.small-body-font',
          fingerprint: 'body-font:mobile',
          url: t.ref.url,
          pageScreen: t.ref.title ?? pathOf(t.ref.url),
          section: 'Body text',
          title: `Body text is ${scan.bodyFontPx}px on mobile`,
          currentBehavior: `Paragraph text is ${scan.bodyFontPx}px at ${vp}.`,
          expectedBehavior: `Body text is at least ${qaConfig.ui.mobileBodyFontPx}px on mobile.`,
          uxImpact:
            'Small text is harder to read on a phone and can make browsers zoom in on form fields.',
          recommendation: `Use a base font size of ${qaConfig.ui.mobileBodyFontPx}px or larger for body text on mobile.`,
          category: 'Responsive',
          severity: 'Low',
          kind: 'observation',
          confidence: 0.6,
          viewport: vp,
          stepsToReproduce: [
            `Open ${t.ref.url} at ${vp}`,
            'Check the computed font size of body paragraphs',
          ],
          notes: { bodyFontPx: scan.bodyFontPx },
        },
        { page: t.page },
      );
  }
}
