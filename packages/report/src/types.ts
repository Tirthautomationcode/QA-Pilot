import type {
  Area,
  Category,
  ExecutiveSummary,
  Grade,
  Severity,
  TestingType,
} from '@qa-pilot/shared';

/** One bug or observation: the 12 report columns plus the internal fields for the details drawer. */
export interface ReportBug {
  id: string;
  url: string;
  pageScreen: string;
  sectionComponent: string;
  issueTitle: string;
  currentBehavior: string;
  uxImpact: string;
  recommendation: string;
  category: Category;
  severity: Severity;
  deviceScreenSize: string;
  /** Screenshot links, relative to the portal (`/api/runs/:id/artifacts/:artifactId`). */
  attachments: string[];
  // internal fields (spec §7.2)
  stepsToReproduce: string[];
  expectedBehavior: string;
  selector: string | null;
  source: 'deterministic' | 'ai' | 'hybrid';
  confidence: number;
  reproducedCount: number;
  affectedPages: string[];
  affectedViewports: string[];
  browsers: string[];
  wcagCriterion: string | null;
  status: 'confirmed' | 'observation' | 'intermittent';
  testingType: TestingType;
  /** Why validation made it a bug or an observation. */
  reason: string;
  consoleLogs: unknown;
  networkEntries: unknown;
  metrics: unknown;
  regressionStatus: string | null;
}

export interface CoverageRow {
  type: TestingType;
  name: string;
  scenarios: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  notes: string;
}

export interface BlockedScenario {
  type: TestingType;
  name: string;
  reason: string;
  url: string | null;
}

export interface SiteMapPage {
  url: string;
  title: string | null;
  depth: number;
  parentUrl: string | null;
  statusCode: number | null;
  error: string | null;
}

export interface CriticalFinding {
  id: string;
  title: string;
  severity: Severity;
  url: string;
  why: string;
  affectedPages: number;
}

export interface RecommendationGroup {
  area: Area;
  items: { text: string; bugIds: string[]; severity: Severity }[];
}

export interface AreaScore {
  area: Area;
  score: number;
  grade: Grade;
  bugs: number;
}

/** Comparison with the previous run of the same site (spec §6 G). */
export interface RegressionReport {
  baselineRunId: string;
  baselineAt: string | null;
  newCount: number;
  stillOpenCount: number;
  /** Bugs of the previous run that are no longer found. Their ids are the previous run's. */
  fixed: ReportBug[];
  /** Earlier bugs this run could not have found again (other mode, testing type or page). */
  notRechecked: ReportBug[];
}

export interface ReportData {
  run: {
    id: string;
    targetUrl: string;
    status: string;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    durationSeconds: number | null;
    mode: string;
    browsers: string[];
    viewports: number[];
    aiProvider: string | null;
    promptVersion: string | null;
    /** Masked account the run was signed in as, or null for an anonymous run. */
    signedInAs: string | null;
  };
  stats: {
    pages: number;
    scenarios: number;
    passed: number;
    failed: number;
    blocked: number;
    skipped: number;
    bugsBySeverity: Record<Severity, number>;
    confirmedBugs: number;
    observations: number;
  };
  quality: { score: number; grade: Grade; areas: AreaScore[]; formula: string };
  summary: { text: ExecutiveSummary; source: 'ai' | 'template' };
  bugs: ReportBug[];
  observations: ReportBug[];
  /** null when there was no earlier run of this site. */
  regression: RegressionReport | null;
  coverage: CoverageRow[];
  critical: CriticalFinding[];
  recommendations: RecommendationGroup[];
  blocked: BlockedScenario[];
  siteMap: SiteMapPage[];
  /** The web app's base URL is unknown here, so links stay relative until an export makes them absolute. */
  generatedAt: string;
}
