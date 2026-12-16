import type { BrowserContext, Page } from 'playwright';
import type {
  BrowserId,
  Category,
  RunConfig,
  ScenarioStatus,
  Severity,
  TestingType,
} from '@qa-pilot/shared';
import type { AiService } from '../ai/service';
import type { BrowserPool } from '../browser/pool';
import type { StorageProvider } from '../evidence/storage';
import type { SafetyGuard } from '../safety';

export interface PageRef {
  id: string;
  url: string;
  title: string | null;
  depth: number;
  statusCode: number | null;
  finalUrl: string | null;
  contentType: string | null;
  error: string | null;
}

export interface ScenarioDraft {
  testingType: TestingType;
  name: string;
  status: ScenarioStatus;
  pageUrl?: string;
  browser?: string;
  viewport?: string;
  blockedReason?: string;
  durationMs?: number;
  details?: Record<string, unknown>;
}

/** A candidate bug before validation (Phase 6 reproduces, dedups and promotes it). */
export interface FindingDraft {
  testingType: TestingType;
  ruleId: string;
  /** Same root cause => same fingerprint (used for dedup). */
  fingerprint: string;
  url: string;
  pageScreen?: string;
  section: string;
  title: string;
  currentBehavior: string;
  expectedBehavior: string;
  uxImpact: string;
  recommendation: string;
  category: Category;
  severity: Severity;
  selector?: string;
  viewport?: string;
  stepsToReproduce: string[];
  confidence?: number;
  /** Artifacts (e.g. a visual diff) shown with the finding in addition to its own screenshot. */
  extraArtifactIds?: string[];
  /** Who produced the finding. AI findings are never reproduced mechanically (spec §7.4 step 6). */
  source?: 'deterministic' | 'ai';
  /** 'observation' = recommendation, not a defect (Phase 6 keeps it out of confirmed bugs). */
  kind?: 'bug' | 'observation';
  wcagCriterion?: string;
  /** Extra evidence (request URL, snippets, metrics). */
  notes?: Record<string, unknown>;
  /** How to re-run the check in a fresh context. */
  recheck?: Record<string, unknown>;
}

export interface EvidenceSource {
  /** Open page to screenshot (the problem element is highlighted if `selector` is given). */
  page?: Page;
}

export interface ModuleLimits {
  maxPages: number;
  interactivePerPage: number;
  externalLinks: number;
  negativeSamplePages: number;
  /** Pages that get the cheap malformed-parameter GET probes (no browser needed). */
  malformedParamPages: number;
  rapidClickButtons: number;
  /** Pages scanned by the UI / Visual module. */
  uiPages: number;
  /** Pages scanned per browser × viewport by the Responsive / Cross-browser module. */
  responsivePages: number;
  /** Max number of viewport widths used (sampled evenly from the selected ones). */
  viewportSample: number;
  /** Pages checked with axe at desktop width / the subset also checked at mobile width. */
  a11yPages: number;
  a11yMobilePages: number;
  /** Pages whose network and console traffic is recorded, and safe clicks per page. */
  apiPages: number;
  apiInteractions: number;
  /** Pages measured in-session, and pages run through Lighthouse (home first). */
  perfPages: number;
  lighthousePages: number;
  /** Pages that get an AI visual review, journeys executed by End-to-End, pages given a UAT review. */
  aiPages: number;
  journeys: number;
  uatPages: number;
  /** Pages whose shared components are fingerprinted, and key pages screenshotted for the visual baseline. */
  regressionPages: number;
  regressionShots: number;
}

export interface ModuleContext {
  runId: string;
  config: RunConfig;
  limits: ModuleLimits;
  baseUrl: string;
  pages: PageRef[];
  guard: SafetyGuard;
  pool: BrowserPool;
  storage: StorageProvider;
  browserId: BrowserId;
  /** false if robots.txt disallows fetching this URL (checkers must skip it). */
  robotsAllowed(url: string): boolean;
  /** "Chromium 160, 1366×768, Windows" */
  device(viewport?: { width: number; height: number }): string;
  newContext(viewport?: { width: number; height: number }): Promise<BrowserContext>;
  /** true while the validation pipeline re-runs a module to reproduce a finding (nothing is persisted). */
  recheck: boolean;
  /** AI service for this run (disabled when the provider is `none`). Never used during a recheck. */
  ai: AiService;
  /** Same run, same result sink, but pages open in another browser engine. */
  forBrowser(id: BrowserId): Promise<ModuleContext>;
  log(message: string, level?: string): Promise<void>;
  scenario(s: ScenarioDraft): Promise<void>;
  finding(f: FindingDraft, evidence?: EvidenceSource): Promise<void>;
  /** Everything recorded so far through this context. */
  result(): ModuleResult;
}

export interface RawFinding extends FindingDraft {
  browser: BrowserId;
  device: string;
  screenshotArtifactIds: string[];
}

export interface ModuleResult {
  scenarios: ScenarioDraft[];
  findings: RawFinding[];
  metrics?: Record<string, number>;
}

export interface TestModule {
  id: TestingType;
  /** Name of the entry in RUN_STEPS this module runs under. */
  step: string;
  name: string;
  run(ctx: ModuleContext): Promise<ModuleResult>;
}
