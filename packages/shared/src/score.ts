import type { Category, Severity } from './constants';

/** The six areas of the quality score (spec §10) and of the recommendations tab. */
export const AREAS = [
  'Functionality',
  'UI',
  'Responsive',
  'Accessibility',
  'Performance',
  'Content',
] as const;
export type Area = (typeof AREAS)[number];

const AREA_OF: Record<Category, Area> = {
  Functional: 'Functionality',
  Navigation: 'Functionality',
  API: 'Functionality',
  Security: 'Functionality',
  'UI/Visual': 'UI',
  Responsive: 'Responsive',
  Accessibility: 'Accessibility',
  Performance: 'Performance',
  Content: 'Content',
  SEO: 'Content',
};
export const areaOf = (c: Category): Area => AREA_OF[c];

export type SeverityCounts = Partial<Record<Severity, number>>;
export type ScoreWeights = Record<Severity, number>;

/**
 * qualityScore = 100 − Σ(weight × bugs) × min(1, normalizePages ÷ pagesTested), clamped to 0–100.
 * The weighted total is scaled so a large site is judged per 10 pages, not punished for being big.
 */
export function qualityScore(
  counts: SeverityCounts,
  pagesTested: number,
  weights: ScoreWeights,
  normalizePages = 10,
): number {
  const penalty = (Object.keys(weights) as Severity[]).reduce(
    (sum, s) => sum + weights[s] * (counts[s] ?? 0),
    0,
  );
  const scale = Math.min(1, normalizePages / Math.max(1, pagesTested));
  return Math.max(0, Math.min(100, Math.round(100 - penalty * scale)));
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';
export const gradeFor = (score: number): Grade =>
  score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';

export function scoreFormulaText(weights: ScoreWeights, normalizePages = 10): string {
  return (
    `Quality score = 100 − (Critical×${weights.Critical} + High×${weights.High} + Medium×${weights.Medium} + Low×${weights.Low}) ` +
    `× min(1, ${normalizePages} ÷ pages tested), counting confirmed bugs only, clamped to 0–100. ` +
    'Grades: A 90+, B 75–89, C 60–74, D 40–59, F below 40.'
  );
}
