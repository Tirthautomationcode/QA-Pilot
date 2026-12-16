import { z } from 'zod';
import { CategorySchema, SeveritySchema, TestingTypeSchema } from './constants';

/** The exact 12 report columns, in order (spec §7.1). Never reorder or rename. */
export const BUG_COLUMNS = [
  'ID',
  'URL',
  'Page / Screen',
  'Section / Component',
  'Issue Title',
  'Current Behavior',
  "UX Impact (Why it's a problem)",
  'Recommendation',
  'Category',
  'Severity',
  'Device / Screen Size',
  'Attachments',
] as const;

export const BugReportRowSchema = z.object({
  id: z.string().regex(/^BUG-\d{3,}$/),
  url: z.string().url(),
  pageScreen: z.string().min(1),
  sectionComponent: z.string().min(1),
  issueTitle: z.string().min(1).max(80),
  currentBehavior: z.string().min(1),
  uxImpact: z.string().min(1),
  recommendation: z.string().min(1),
  category: CategorySchema,
  severity: SeveritySchema,
  deviceScreenSize: z.string().min(1),
  attachments: z.array(z.string()),
});
export type BugReportRow = z.infer<typeof BugReportRowSchema>;

export function bugRowToColumns(row: BugReportRow): string[] {
  return [
    row.id,
    row.url,
    row.pageScreen,
    row.sectionComponent,
    row.issueTitle,
    row.currentBehavior,
    row.uxImpact,
    row.recommendation,
    row.category,
    row.severity,
    row.deviceScreenSize,
    row.attachments.join('\n'),
  ];
}

export const BugInternalSchema = z.object({
  stepsToReproduce: z.array(z.string()),
  expectedBehavior: z.string(),
  selector: z.string().optional(),
  evidence: z.object({
    screenshots: z.array(z.string()).default([]),
    consoleLogs: z.array(z.string()).default([]),
    networkEntries: z.array(z.unknown()).default([]),
    axeResult: z.unknown().optional(),
    metrics: z.record(z.number()).optional(),
  }),
  source: z.enum(['deterministic', 'ai', 'hybrid']),
  confidence: z.number().min(0).max(1),
  reproducedCount: z.number().int().min(0),
  affectedPages: z.array(z.string()),
  affectedViewports: z.array(z.string()),
  wcagCriterion: z.string().optional(),
  status: z.enum(['confirmed', 'observation', 'intermittent']),
  testingType: TestingTypeSchema,
});
export type BugInternal = z.infer<typeof BugInternalSchema>;

export const BugSchema = BugReportRowSchema.merge(BugInternalSchema);
export type Bug = z.infer<typeof BugSchema>;
