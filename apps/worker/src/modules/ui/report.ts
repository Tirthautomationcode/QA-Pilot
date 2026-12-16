import type { Page } from 'playwright';
import type { Category, Severity, TestingType } from '@qa-pilot/shared';
import { qaConfig } from '../../config';
import {
  findOutliers,
  isDistorted,
  isHarmfulOverlap,
  viewportKind,
  viewportLabel,
} from '../layout-rules';
import { pathOf } from '../rules';
import type { FindingDraft, ModuleContext, PageRef } from '../types';
import type { ElementRef, LayoutScan } from './scan';

export interface ScanTarget {
  ctx: ModuleContext;
  page: Page;
  ref: PageRef;
  viewport: { width: number; height: number };
  type: TestingType;
}

type Draft = Omit<
  FindingDraft,
  'testingType' | 'url' | 'pageScreen' | 'viewport' | 'stepsToReproduce' | 'recheck'
> & { selector?: string };

const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const name = (e: ElementRef) => (e.label ? `"${short(e.label)}"` : e.selector);

/** Records one scenario for a check and, when it failed, its findings (with one screenshot each). */
async function check(
  t: ScanTarget,
  title: string,
  drafts: Draft[],
  extraRecheck: Record<string, unknown> = {},
): Promise<void> {
  const vp = viewportLabel(t.viewport);
  await t.ctx.scenario({
    testingType: t.type,
    name: `${title}: ${pathOf(t.ref.url)} @ ${vp}`,
    status: drafts.length ? 'failed' : 'passed',
    pageUrl: t.ref.url,
    viewport: vp,
    details: { findings: drafts.length },
  });
  for (const d of drafts) {
    await t.ctx.finding(
      {
        ...d,
        testingType: t.type,
        url: t.ref.url,
        pageScreen: t.ref.title ?? pathOf(t.ref.url),
        viewport: vp,
        stepsToReproduce: [
          `Open ${t.ref.url} in ${t.ctx.device(t.viewport)}`,
          `Look at ${d.selector ? `the element ${d.selector}` : 'the page'} (${d.section})`,
        ],
        recheck: {
          kind: 'layout',
          url: t.ref.url,
          rule: d.ruleId,
          selector: d.selector,
          ...extraRecheck,
        },
      },
      { page: t.page },
    );
  }
}

const catFor = (t: ScanTarget): Category =>
  viewportKind(t.viewport.width) === 'desktop' ? 'UI/Visual' : 'Responsive';

export async function reportOverflow(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const m = scan.metrics;
  const over = m.docWidth > m.clientWidth + 1;
  const drafts: Draft[] = [];
  if (over) {
    const worst = scan.offscreen[0];
    drafts.push({
      ruleId: 'ui.horizontal-overflow',
      fingerprint: `h-overflow:${worst?.selector ?? 'page'}`,
      section: worst ? `Element ${name(worst)}` : 'Page layout',
      title: `Page scrolls sideways at ${t.viewport.width}px${worst ? `: ${name(worst)}` : ''}`,
      currentBehavior: `The page is ${m.docWidth}px wide in a ${m.clientWidth}px viewport${worst ? `; ${name(worst)} extends to ${worst.right}px` : ''}.`,
      expectedBehavior: 'Content fits the screen width without horizontal scrolling.',
      uxImpact:
        'Visitors have to scroll sideways to read content, and parts of the page are cut off.',
      recommendation:
        'Use fluid widths (max-width: 100%, flex/grid wrapping) instead of fixed pixel widths for this element.',
      category: catFor(t),
      severity: 'Medium',
      selector: worst?.selector,
      notes: { docWidth: m.docWidth, clientWidth: m.clientWidth, offscreen: scan.offscreen },
    });
  }
  await check(t, 'No horizontal overflow', drafts);
}

export async function reportOverlaps(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const drafts: Draft[] = [];
  const seen = new Set<string>();
  const els = scan.interactive;
  for (let i = 0; i < els.length && drafts.length < 3; i++)
    for (let j = i + 1; j < els.length && drafts.length < 3; j++) {
      const a = els[i]!;
      const b = els[j]!;
      if (!isHarmfulOverlap(a, b)) continue;
      const key = [a.selector, b.selector].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      drafts.push({
        ruleId: 'ui.overlapping-controls',
        fingerprint: `overlap:${key}`,
        section: `${name(a)} and ${name(b)}`,
        title: `Clickable elements overlap: ${short(a.label || a.selector, 25)} / ${short(b.label || b.selector, 25)}`,
        currentBehavior: `${name(a)} and ${name(b)} are drawn on top of each other, so one covers part of the other.`,
        expectedBehavior: 'Clickable elements are separate and fully visible.',
        uxImpact: 'Visitors may click the wrong element or be unable to read or click one of them.',
        recommendation:
          'Fix the positioning (absolute/negative margins) so the elements no longer overlap.',
        category: catFor(t),
        severity: 'Medium',
        selector: a.selector,
        notes: { a, b },
      });
    }
  await check(t, 'No overlapping controls', drafts);
}

export async function reportClipped(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const drafts: Draft[] = scan.clipped.slice(0, 4).map((c) => ({
    ruleId: c.axis === 'x' ? 'ui.clipped-text' : 'ui.clipped-text-vertical',
    fingerprint: `clipped:${c.axis}:${c.selector}`,
    section: `Element ${name(c)}`,
    title: `Text is cut off: ${short(c.label || c.selector, 40)}`,
    currentBehavior: `The element shows ${c.visible}px of its ${c.total}px ${c.axis === 'x' ? 'width' : 'height'}; the rest is hidden (overflow: hidden) with no ellipsis or scrolling.`,
    expectedBehavior: 'All of the text is readable, or truncation is clearly marked.',
    uxImpact: 'Part of the text cannot be read.',
    recommendation:
      'Let the container grow or wrap the text, or add a visible truncation (ellipsis) with the full text available.',
    category: catFor(t),
    severity: 'Low' as Severity,
    // Vertical clipping is often an intentional collapsed/animated panel, so it stays a suggestion.
    kind: c.axis === 'y' ? ('observation' as const) : ('bug' as const),
    confidence: c.axis === 'y' ? 0.6 : 0.85,
    selector: c.selector,
    notes: { visible: c.visible, total: c.total },
  }));
  await check(t, 'Text is not clipped', drafts);
}

export async function reportImages(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const drafts: Draft[] = [];
  for (const b of scan.brokenImages)
    drafts.push({
      ruleId: 'ui.broken-image',
      fingerprint: `broken-image:${b.src}`,
      section: `Image ${name(b)}`,
      title: `Image does not load: ${short(pathOf(b.src), 45)}`,
      currentBehavior: `The image ${b.src} failed to load (natural width 0), so a broken-image icon or an empty gap is shown.`,
      expectedBehavior: 'Every image loads and displays.',
      uxImpact: b.large
        ? 'A prominent picture is missing, which makes the page look broken.'
        : 'A picture is missing from the page.',
      recommendation: 'Fix the image URL or upload the missing file.',
      category: 'UI/Visual',
      severity: 'Medium',
      selector: b.selector,
      notes: { src: b.src, large: b.large },
    });
  for (const d of scan.distortedImages)
    if (isDistorted(d.natural, d.rendered))
      drafts.push({
        ruleId: 'ui.distorted-image',
        fingerprint: `distorted-image:${d.selector}`,
        section: `Image ${name(d)}`,
        title: `Image is stretched: ${short(d.label || d.selector, 40)}`,
        currentBehavior: `The image is ${d.natural.w}×${d.natural.h} but is drawn at ${d.rendered.w}×${d.rendered.h}, which changes its proportions by more than ${Math.round(qaConfig.ui.aspectRatioTolerance * 100)}%.`,
        expectedBehavior: 'Images keep their aspect ratio.',
        uxImpact: 'The picture looks squashed or stretched.',
        recommendation:
          'Set only one dimension or use object-fit: cover/contain to keep the proportions.',
        category: catFor(t),
        severity: 'Low',
        selector: d.selector,
        notes: { natural: d.natural, rendered: d.rendered },
      });
  await check(t, 'Images load without distortion', drafts);
}

export async function reportFonts(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const drafts: Draft[] = scan.failedFonts.slice(0, 3).map((f) => ({
    ruleId: 'ui.font-failed',
    fingerprint: `font-failed:${f}`,
    section: 'Typography',
    title: `Web font fails to load: ${short(f, 40)}`,
    currentBehavior: `The font "${f}" could not be loaded, so the browser shows a fallback font instead.`,
    expectedBehavior: "The site's fonts load and text appears in the intended typeface.",
    uxImpact: 'Text looks different from the design, and layout can shift.',
    recommendation: 'Fix the @font-face URL or file format, and keep a close fallback font.',
    category: 'UI/Visual',
    severity: 'Low',
    notes: { family: f },
  }));
  await check(t, 'Web fonts load', drafts);
}

const PROP_LABEL = {
  'font size': 'font size',
  'font weight': 'font weight',
  'border radius': 'corner radius',
  padding: 'padding',
};

export async function reportStyles(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const drafts: Draft[] = [];
  for (const g of scan.styleGroups) {
    const isCard = g.group.includes('card');
    const diffs = new Map<number, { prop: string; value: string; dominant: string }[]>();
    for (const prop of Object.keys(PROP_LABEL)) {
      const r = findOutliers(g.items.map((i) => i.props[prop] ?? ''));
      if (!r) continue;
      for (const idx of r.outliers)
        diffs.set(idx, [
          ...(diffs.get(idx) ?? []),
          { prop, value: g.items[idx]!.props[prop] ?? '', dominant: r.dominant },
        ]);
    }
    for (const [idx, list] of diffs) {
      const el = g.items[idx]!;
      const what = list
        .map(
          (d) =>
            `${PROP_LABEL[d.prop as keyof typeof PROP_LABEL]} ${d.value} (others: ${d.dominant})`,
        )
        .join('; ');
      drafts.push({
        ruleId: 'ui.inconsistent-style',
        fingerprint: `style:${g.group}:${el.selector}`,
        section: `${g.group} (${g.items.length} similar elements)`,
        title: `${name(el)} is styled differently from similar elements`.slice(0, 80),
        currentBehavior: `Among ${g.items.length} similar elements (${g.group}), this one differs in ${what}.`,
        expectedBehavior: 'Elements of the same kind share the same styling.',
        uxImpact: 'The inconsistency makes the page look unpolished.',
        recommendation: 'Use the shared component style for this element.',
        category: 'UI/Visual',
        severity: 'Low',
        kind: isCard ? 'observation' : 'bug',
        confidence: 0.7,
        selector: el.selector,
        notes: { group: g.group, differences: list },
      });
    }
  }
  await check(t, 'Similar elements are styled consistently', drafts.slice(0, 6));
}

export async function reportTypography(t: ScanTarget, scan: LayoutScan): Promise<void> {
  const drafts: Draft[] = [];
  const { maxFontSizes, maxFontFamilies } = qaConfig.ui;
  if (scan.fontSizes.length > maxFontSizes || scan.fontFamilies.length > maxFontFamilies)
    drafts.push({
      ruleId: 'ui.typography-sprawl',
      fingerprint: 'typography:sprawl',
      section: 'Typography',
      title: `Many different font sizes or families (${scan.fontSizes.length} sizes, ${scan.fontFamilies.length} families)`,
      currentBehavior: `This page uses ${scan.fontSizes.length} distinct font sizes (${scan.fontSizes.slice(0, 12).join(', ')}) and ${scan.fontFamilies.length} font families (${scan.fontFamilies.join(', ')}).`,
      expectedBehavior: `A consistent type scale: at most ${maxFontSizes} sizes and ${maxFontFamilies} families.`,
      uxImpact: 'The page feels inconsistent and is harder to scan.',
      recommendation: 'Define a type scale (headings, body, small) and reuse it.',
      category: 'UI/Visual',
      severity: 'Low',
      kind: 'observation',
      confidence: 0.6,
      notes: { sizes: scan.fontSizes, families: scan.fontFamilies },
    });
  await check(t, 'Consistent typography', drafts);
}
