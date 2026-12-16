import { z } from 'zod';

const confidence = z.number().min(0).max(1);

export const IssueSchema = z.object({
  title: z.string().min(3).max(120),
  currentBehavior: z.string().min(3),
  uxImpact: z.string().min(3),
  recommendation: z.string().min(3),
  category: z.enum(['UI/Visual', 'Responsive', 'Content', 'Accessibility', 'Navigation']),
  suggestedSeverity: z.enum(['High', 'Medium', 'Low']),
  kind: z.enum(['defect', 'suggestion']),
  selector: z.string().max(500).default(''),
  evidenceRef: z.string().min(3),
  confidence,
});
export type AiIssue = z.infer<typeof IssueSchema>;

export const IssueListSchema = z.object({ issues: z.array(IssueSchema).max(20) });

export const JourneySchema = z.object({
  journeys: z
    .array(
      z.object({
        name: z.string().min(3).max(100),
        goal: z.string().default(''),
        steps: z
          .array(z.object({ action: z.enum(['goto', 'click']), url: z.string().url() }))
          .min(2)
          .max(6),
        endsWithRestrictedAction: z.boolean().default(false),
      }),
    )
    .max(12),
});
export type PlannedJourney = z.infer<typeof JourneySchema>['journeys'][number];

export const BugWriterSchema = z.object({
  bugs: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().min(3).max(80),
        currentBehavior: z.string().min(3),
        uxImpact: z.string().min(3),
        recommendation: z.string().min(3),
      }),
    )
    .max(20),
});

export const SummarySchema = z.object({
  summary: z.string().min(3),
  assessment: z.string().min(3),
  criticalFindings: z.array(z.object({ id: z.string(), description: z.string() })).max(5),
  recommendations: z.array(z.string()).min(1).max(8),
});
export type ExecutiveSummary = z.infer<typeof SummarySchema>;
