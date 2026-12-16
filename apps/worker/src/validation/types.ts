import type { Category, Severity, TestingType } from '@qa-pilot/shared';

/** A candidate finding with its JSON columns parsed. */
export interface Member {
  id: string;
  testingType: TestingType;
  ruleId: string;
  fingerprint: string;
  url: string;
  pageScreen: string;
  sectionComponent: string;
  title: string;
  currentBehavior: string;
  expectedBehavior: string;
  uxImpact: string;
  recommendation: string;
  category: Category;
  severity: Severity;
  selector: string | null;
  browser: string | null;
  viewport: string | null;
  deviceScreenSize: string;
  stepsToReproduce: string[];
  source: 'deterministic' | 'ai' | 'hybrid';
  confidence: number;
  wcagCriterion: string | null;
  recheck: Record<string, unknown> | null;
  createdAt: Date;
  /** 'observation' = a recommendation or heuristic, never a confirmed bug by itself. */
  kind: 'bug' | 'observation';
  screenshotIds: string[];
  /** Everything else the module stored as evidence (request, metrics, messages, elements, ...). */
  notes: Record<string, unknown>;
}

/** All findings that share one root cause (same fingerprint). */
export interface Group {
  fingerprint: string;
  members: Member[];
  /** The member that is reproduced and shown. */
  rep: Member;
  kind: 'bug' | 'observation';
  /** Highest severity among the members (rules decide, spec §7.3). */
  severity: Severity;
  pages: string[];
  viewports: string[];
  browsers: string[];
}

export type BugStatus = 'confirmed' | 'observation' | 'intermittent';

export type Outcome = 'reproduced' | 'not-reproduced' | 'not-checked';

export interface Decision {
  status: BugStatus;
  /** Why (shown in the details drawer). */
  reason: string;
  reproducedCount: number;
  attempts: number;
}
