import type { Severity } from '@qa-pilot/shared';
import { qaConfig } from '../../config';

export type MetricId = keyof typeof qaConfig.performance.bands;
export type Rating = 'good' | 'needs-improvement' | 'poor';

export const METRIC_LABEL: Record<MetricId, string> = {
  lcp: 'Largest Contentful Paint (LCP)',
  cls: 'Cumulative Layout Shift (CLS)',
  inp: 'Interaction to Next Paint (INP)',
  fcp: 'First Contentful Paint (FCP)',
  ttfb: 'Time to First Byte (TTFB)',
  tbt: 'Total Blocking Time (TBT)',
  speedIndex: 'Speed Index',
  score: 'Lighthouse performance score',
};

/** Core Web Vitals: a poor value is a Medium bug (spec §7.3); other metrics are Low. */
export const CORE_WEB_VITALS: MetricId[] = ['lcp', 'cls', 'inp'];

export function rate(metric: MetricId, value: number): Rating {
  const [a, b] = qaConfig.performance.bands[metric];
  if (metric === 'score') return value >= a ? 'good' : value >= b ? 'needs-improvement' : 'poor';
  return value <= a ? 'good' : value <= b ? 'needs-improvement' : 'poor';
}

export function formatMetric(metric: MetricId, value: number): string {
  if (metric === 'cls') return value.toFixed(3);
  if (metric === 'score') return `${Math.round(value)}/100`;
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
}

export function bandText(metric: MetricId): string {
  const [a, b] = qaConfig.performance.bands[metric];
  const f = (v: number) => formatMetric(metric, v);
  return metric === 'score' ? `good ≥ ${f(a)}, poor < ${f(b)}` : `good ≤ ${f(a)}, poor > ${f(b)}`;
}

/** Poor Core Web Vital = Medium bug; other poor = Low bug; needs-improvement = Low observation. */
export function verdictFor(
  metric: MetricId,
  rating: Rating,
): { severity: Severity; kind: 'bug' | 'observation' } | null {
  if (rating === 'good') return null;
  if (rating === 'needs-improvement') return { severity: 'Low', kind: 'observation' };
  return { severity: CORE_WEB_VITALS.includes(metric) ? 'Medium' : 'Low', kind: 'bug' };
}

/** Text asset (by content type) that should be compressed on the wire. */
export function isCompressible(contentType: string | undefined): boolean {
  return (
    !!contentType && /(text\/|javascript|json|xml|svg|font\/(ttf|otf)|x-font)/i.test(contentType)
  );
}

export function isUncompressed(opts: {
  contentType?: string;
  contentEncoding?: string;
  decodedBytes: number;
}): boolean {
  return (
    isCompressible(opts.contentType) &&
    !opts.contentEncoding &&
    opts.decodedBytes >= qaConfig.performance.uncompressedMinBytes
  );
}

export function isOversizedImage(
  natural: { w: number; h: number },
  displayedW: number,
  bytes: number,
): boolean {
  return (
    displayedW > 0 &&
    bytes > 100 * 1024 &&
    natural.w / displayedW >= qaConfig.performance.oversizedImageRatio
  );
}
