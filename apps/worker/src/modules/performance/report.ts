import type { Page } from 'playwright';
import { qaConfig } from '../../config';
import { pathOf } from '../rules';
import type { FindingDraft, ModuleContext, PageRef } from '../types';
import {
  bandText,
  formatMetric,
  METRIC_LABEL,
  rate,
  verdictFor,
  type MetricId,
} from './thresholds';

export interface MetricSource {
  tool: 'web-vitals' | 'Lighthouse';
  label: string;
  viewport?: string;
  fingerprintPrefix: string;
}

const TOOL_NOTE = {
  'web-vitals': 'measured in the browser during the test session',
  Lighthouse: 'measured by a Lighthouse lab run',
} as const;

/** Records one metric: a scenario with the measured number, and a finding when it is not "good". */
export async function reportMetric(
  ctx: ModuleContext,
  ref: PageRef,
  metric: MetricId,
  value: number,
  src: MetricSource,
  page?: Page,
): Promise<void> {
  const rating = rate(metric, value);
  const shown = formatMetric(metric, value);
  const path = pathOf(ref.url);
  await ctx.scenario({
    testingType: 'performance',
    name: `${METRIC_LABEL[metric]} (${src.label}): ${path} = ${shown} [${rating}]`,
    status: rating === 'good' ? 'passed' : 'failed',
    pageUrl: ref.url,
    viewport: src.viewport,
    details: { metric, value, rating, bands: bandText(metric), tool: src.tool },
  });
  const verdict = verdictFor(metric, rating);
  if (!verdict) return;
  const draft: FindingDraft = {
    testingType: 'performance',
    ruleId: `perf.${metric}`,
    fingerprint: `${src.fingerprintPrefix}:${metric}:${ref.url}`,
    url: ref.url,
    pageScreen: ref.title ?? path,
    section: 'Page load',
    title: `${METRIC_LABEL[metric].replace(/ \(.*\)/, '')} is ${rating === 'poor' ? 'poor' : 'slow'} (${src.label}): ${shown}`,
    currentBehavior: `${METRIC_LABEL[metric]} measured ${shown} on ${path} (${src.label}, ${TOOL_NOTE[src.tool]}). Thresholds: ${bandText(metric)}.`,
    expectedBehavior: `${METRIC_LABEL[metric]} is in Google's "good" range (${bandText(metric).split(',')[0]}).`,
    uxImpact:
      metric === 'cls'
        ? 'Content jumps while loading, so visitors misclick and lose their place.'
        : 'Visitors wait longer than they expect, and slow pages lose visitors and search ranking.',
    recommendation:
      'Open the Lighthouse or DevTools Performance report for this page and fix the largest contributors (images, render-blocking scripts, server response time).',
    category: 'Performance',
    severity: verdict.severity,
    kind: verdict.kind,
    confidence: 0.9,
    viewport: src.viewport,
    stepsToReproduce: [`Open ${ref.url} (${src.label})`, `Measure ${METRIC_LABEL[metric]}`],
    notes: {
      metric,
      value,
      rating,
      thresholds: qaConfig.performance.bands[metric],
      tool: src.tool,
    },
    recheck: { kind: 'perf-metric', url: ref.url, metric, tool: src.tool },
  };
  await ctx.finding(draft, page ? { page } : undefined);
}
