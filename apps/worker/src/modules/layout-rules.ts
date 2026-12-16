import { qaConfig } from '../config';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Share of the smaller box covered by the intersection (0 = apart, 1 = fully covered). */
export function overlapRatio(a: Box, b: Box): number {
  const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (ix <= 0 || iy <= 0) return 0;
  const smaller = Math.min(a.w * a.h, b.w * b.h);
  return smaller <= 0 ? 0 : (ix * iy) / smaller;
}

export function containsBox(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.w <= outer.x + outer.w + 1 &&
    inner.y + inner.h <= outer.y + outer.h + 1
  );
}

/** Two clickable elements that sit on top of each other (neither contains the other). */
export function isHarmfulOverlap(a: Box, b: Box, minRatio = qaConfig.ui.overlapRatio): boolean {
  return overlapRatio(a, b) >= minRatio && !containsBox(a, b) && !containsBox(b, a);
}

/** Rendered aspect ratio differs from the image's natural ratio by more than the tolerance. */
export function isDistorted(
  natural: { w: number; h: number },
  rendered: { w: number; h: number },
  tolerance = qaConfig.ui.aspectRatioTolerance,
): boolean {
  if (natural.w <= 0 || natural.h <= 0 || rendered.w < 24 || rendered.h < 24) return false;
  const n = natural.w / natural.h;
  const r = rendered.w / rendered.h;
  return Math.abs(r - n) / n > tolerance;
}

/**
 * Elements in a group whose value differs from the dominant one. A group needs enough members and
 * a clear majority; otherwise "inconsistent" is just design variation and nothing is flagged.
 */
export function findOutliers(
  values: string[],
  minGroup = qaConfig.ui.outlierMinGroup,
  dominance = qaConfig.ui.outlierDominance,
): { dominant: string; outliers: number[] } | null {
  if (values.length < minGroup) return null;
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let dominant = '';
  let best = 0;
  for (const [v, n] of counts)
    if (n > best) {
      best = n;
      dominant = v;
    }
  if (best / values.length < dominance || best === values.length) return null;
  const outliers = values.flatMap((v, i) => (v === dominant ? [] : [i]));
  return outliers.length <= Math.ceil(values.length * (1 - dominance))
    ? { dominant, outliers }
    : null;
}

/** Picks `n` items spread evenly across a list (first and last always included). */
export function sampleEvenly<T>(items: T[], n: number): T[] {
  if (n <= 0) return [];
  if (items.length <= n) return [...items];
  if (n === 1) return [items[0] as T];
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(items[Math.round((i * (items.length - 1)) / (n - 1))] as T);
  return out;
}

/** Realistic height for a viewport width (phones are tall, desktops are wide). */
export function viewportHeight(width: number): number {
  if (width <= 480) return 800;
  if (width <= 1100) return 1000;
  return 800;
}

export function viewportLabel(v: { width: number; height: number }): string {
  return `${v.width}×${v.height}`;
}

export function viewportKind(width: number): 'mobile' | 'tablet' | 'desktop' {
  return width <= 480 ? 'mobile' : width <= 1100 ? 'tablet' : 'desktop';
}

/** WCAG 2.5.8 minimum target size. */
export function tapTargetTooSmall(w: number, h: number, min = qaConfig.ui.minTapTargetPx): boolean {
  return w < min || h < min;
}

export interface LayoutMetrics {
  docHeight: number;
  docWidth: number;
  clientWidth: number;
  /** Selectors of visible elements that have an id (stable across browsers). */
  visibleIds: string[];
  headings: string[];
}

export interface LayoutDiff {
  kind: 'missing-element' | 'height' | 'overflow';
  detail: string;
  /** Elements involved (for the report). */
  ids?: string[];
}

/** Differences between a reference browser and another browser for the same page and viewport. */
export function diffLayout(ref: LayoutMetrics, other: LayoutMetrics): LayoutDiff[] {
  const diffs: LayoutDiff[] = [];
  const otherIds = new Set(other.visibleIds);
  const missing = ref.visibleIds.filter((id) => !otherIds.has(id));
  if (missing.length)
    diffs.push({
      kind: 'missing-element',
      detail: `${missing.length} element(s) visible in the reference browser are not visible here: ${missing.slice(0, 5).join(', ')}`,
      ids: missing,
    });
  const delta = Math.abs(ref.docHeight - other.docHeight);
  if (
    delta >= qaConfig.ui.heightDiffMinPx &&
    delta / Math.max(ref.docHeight, 1) >= qaConfig.ui.heightDiffRatio
  )
    diffs.push({
      kind: 'height',
      detail: `Page height is ${other.docHeight}px here but ${ref.docHeight}px in the reference browser.`,
    });
  const refOverflow = ref.docWidth > ref.clientWidth + 1;
  const otherOverflow = other.docWidth > other.clientWidth + 1;
  if (otherOverflow && !refOverflow)
    diffs.push({
      kind: 'overflow',
      detail: `The page scrolls horizontally here (${other.docWidth}px wide in a ${other.clientWidth}px viewport) but not in the reference browser.`,
    });
  return diffs;
}

export type MenuVerdict = 'not-needed' | 'no-toggle' | 'does-not-open' | 'does-not-close' | 'ok';

/** Decides what the mobile-menu test found. `visible*` are counts of visible navigation links. */
export function menuVerdict(s: {
  linksVisibleBefore: number;
  hasToggle: boolean;
  linksVisibleOpen?: number;
  linksVisibleClosed?: number;
}): MenuVerdict {
  if (s.linksVisibleBefore > 0) return 'not-needed';
  if (!s.hasToggle) return 'no-toggle';
  if ((s.linksVisibleOpen ?? 0) === 0) return 'does-not-open';
  if ((s.linksVisibleClosed ?? 0) > 0) return 'does-not-close';
  return 'ok';
}
