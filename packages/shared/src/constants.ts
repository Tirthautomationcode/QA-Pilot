import { z } from 'zod';

export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export const SeveritySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof SeveritySchema>;

export const CATEGORIES = [
  'Functional',
  'UI/Visual',
  'Responsive',
  'Navigation',
  'Performance',
  'API',
  'Content',
  'Accessibility',
  'Security',
  'SEO',
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

export const TESTING_TYPES = [
  'smoke',
  'functional',
  'e2e',
  'ui',
  'cross-browser',
  'api',
  'regression',
  'performance',
  'uat',
  'negative',
  'accessibility',
] as const;
export const TestingTypeSchema = z.enum(TESTING_TYPES);
export type TestingType = z.infer<typeof TestingTypeSchema>;

export const SCENARIO_STATUSES = ['passed', 'failed', 'blocked', 'skipped'] as const;
export const ScenarioStatusSchema = z.enum(SCENARIO_STATUSES);
export type ScenarioStatus = z.infer<typeof ScenarioStatusSchema>;

export const RUN_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled'] as const;
export const RunStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const BLOCKED_REASONS = {
  productionSafety: 'Blocked – Production Safety Restriction',
  environment: 'Blocked – Environment unavailable',
  robots: 'Blocked – robots.txt disallows this path',
  loginRequired: 'Blocked – Login required',
} as const;

export const VIEWPORTS = {
  mobile: [320, 360, 375, 390, 414, 440],
  tablet: [768, 820, 1024],
  desktop: [1280, 1366, 1440, 1920],
} as const;
export const ALL_VIEWPORT_WIDTHS: number[] = [
  ...VIEWPORTS.mobile,
  ...VIEWPORTS.tablet,
  ...VIEWPORTS.desktop,
];
export const QUICK_VIEWPORT_WIDTHS = [375, 768, 1440];

export const BROWSERS = ['chromium', 'firefox', 'webkit', 'edge'] as const;
export type BrowserId = (typeof BROWSERS)[number];

export const SEVERITY_ORDER: Record<Severity, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

/** Pipeline steps shown on the live run page (spec §4.2). */
export const RUN_STEPS = [
  'Discovery',
  'Smoke',
  'Functional',
  'End-to-End',
  'UI / Visual',
  'Cross-browser & Responsive',
  'API',
  'Accessibility',
  'Performance',
  'Negative',
  'UAT',
  'Regression',
  'Validation',
  'Report',
] as const;

/** Index of the step currently running for a run's progress (0-100). */
export function stepIndexForProgress(progress: number, status: string): number {
  if (status === 'completed') return RUN_STEPS.length;
  return Math.min(RUN_STEPS.length - 1, Math.floor((progress / 100) * RUN_STEPS.length));
}
