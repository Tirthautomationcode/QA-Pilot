import { fromJson, prisma, type Bug } from '@qa-pilot/db';
import {
  AREAS,
  RunConfigSchema,
  areaOf,
  gradeFor,
  qualityScore,
  scoreFormulaText,
  templateSummary,
  type Category,
  type ExecutiveSummary,
  type Severity,
  type TestingType,
} from '@qa-pilot/shared';
import { qaConfig } from '../../../qa.config';
import { buildCoverage } from './coverage';
import { criticalFindings, groupRecommendations } from './recommendations';
import type { ReportBug, ReportData } from './types';

const W = qaConfig.score.weights;
const NORM = qaConfig.score.normalizePages;

interface StoredEvidence {
  consoleLogs?: unknown;
  networkEntries?: unknown;
  metrics?: unknown;
  environments?: string[];
  validation?: { reason?: string };
}

export function toReportBug(b: Bug): ReportBug {
  const ev = fromJson<StoredEvidence>(b.evidence, {});
  const envs = ev.environments ?? [];
  return {
    id: b.displayId,
    url: b.url,
    pageScreen: b.pageScreen,
    sectionComponent: b.sectionComponent,
    issueTitle: b.issueTitle,
    currentBehavior: b.currentBehavior,
    uxImpact: b.uxImpact,
    recommendation: b.recommendation,
    category: b.category as Category,
    severity: b.severity as Severity,
    deviceScreenSize: b.deviceScreenSize,
    attachments: fromJson<string[]>(b.attachments, []),
    stepsToReproduce: fromJson<string[]>(b.stepsToReproduce, []),
    expectedBehavior: b.expectedBehavior,
    selector: b.selector,
    source: b.source as ReportBug['source'],
    confidence: b.confidence,
    reproducedCount: b.reproducedCount,
    affectedPages: fromJson<string[]>(b.affectedPages, []),
    affectedViewports: fromJson<string[]>(b.affectedViewports, []),
    browsers: [...new Set(envs.map((e) => e.split(' · ')[0] ?? '').filter(Boolean))],
    wcagCriterion: b.wcagCriterion,
    status: b.status as ReportBug['status'],
    testingType: b.testingType as TestingType,
    reason: ev.validation?.reason ?? '',
    consoleLogs: ev.consoleLogs ?? null,
    networkEntries: ev.networkEntries ?? null,
    metrics: ev.metrics ?? null,
    regressionStatus: b.regressionStatus,
  };
}

interface StoredRegression {
  baselineRunId: string;
  baselineAt: string | null;
  newCount: number;
  stillOpenCount: number;
  fixedBugIds: string[];
  notRecheckedBugIds: string[];
}

async function loadRegression(json: string | null): Promise<ReportData['regression']> {
  const r = fromJson<StoredRegression | null>(json, null);
  if (!r) return null;
  const rows = await prisma.bug.findMany({
    where: { id: { in: [...r.fixedBugIds, ...r.notRecheckedBugIds] } },
    orderBy: { displayId: 'asc' },
  });
  const pick = (ids: string[]) => rows.filter((b) => ids.includes(b.id)).map(toReportBug);
  return {
    baselineRunId: r.baselineRunId,
    baselineAt: r.baselineAt,
    newCount: r.newCount,
    stillOpenCount: r.stillOpenCount,
    fixed: pick(r.fixedBugIds),
    notRechecked: pick(r.notRecheckedBugIds),
  };
}

const zeroCounts = (): Record<Severity, number> => ({ Critical: 0, High: 0, Medium: 0, Low: 0 });

/** Loads everything the report, the exports and the history page need. Returns null for an unknown run. */
export async function buildReport(runId: string): Promise<ReportData | null> {
  const run = await prisma.run.findUnique({ where: { id: runId } });
  if (!run) return null;
  const [pages, scenarios, bugRows] = await Promise.all([
    prisma.page.findMany({ where: { runId }, orderBy: [{ depth: 'asc' }, { url: 'asc' }] }),
    prisma.scenario.findMany({ where: { runId }, include: { page: { select: { url: true } } } }),
    prisma.bug.findMany({ where: { runId }, orderBy: { displayId: 'asc' } }),
  ]);
  const config = RunConfigSchema.parse(fromJson<unknown>(run.config, {}));
  const all = bugRows.map(toReportBug);
  const bugs = all.filter((b) => b.status === 'confirmed');
  const observations = all.filter((b) => b.status !== 'confirmed');

  const bySeverity = zeroCounts();
  for (const b of bugs) bySeverity[b.severity]++;
  const score = qualityScore(bySeverity, pages.length, W, NORM);
  const areas = AREAS.map((area) => {
    const c = zeroCounts();
    const inArea = bugs.filter((b) => areaOf(b.category) === area);
    for (const b of inArea) c[b.severity]++;
    const s = qualityScore(c, pages.length, W, NORM);
    return { area, score: s, grade: gradeFor(s), bugs: inArea.length };
  });

  const types = new Map<
    string,
    { scenarios: number; passed: number; failed: number; blocked: number; skipped: number }
  >();
  for (const s of scenarios) {
    const c = types.get(s.testingType) ?? {
      scenarios: 0,
      passed: 0,
      failed: 0,
      blocked: 0,
      skipped: 0,
    };
    c.scenarios++;
    if (
      s.status === 'passed' ||
      s.status === 'failed' ||
      s.status === 'blocked' ||
      s.status === 'skipped'
    )
      c[s.status]++;
    types.set(s.testingType, c);
  }
  const count = (st: string) => scenarios.filter((s) => s.status === st).length;
  const stats = {
    pages: pages.length,
    scenarios: scenarios.length,
    passed: count('passed'),
    failed: count('failed'),
    blocked: count('blocked'),
    skipped: count('skipped'),
    bugsBySeverity: bySeverity,
    confirmedBugs: bugs.length,
    observations: observations.length,
  };
  const critical = criticalFindings(bugs);
  const regression = await loadRegression(run.regression);
  const stored = fromJson<{ summary?: ExecutiveSummary; source?: 'ai' | 'template' } | null>(
    run.executiveSummary,
    null,
  );
  const summary = stored?.summary
    ? { text: stored.summary, source: stored.source ?? 'template' }
    : {
        text: templateSummary({
          pages: stats.pages,
          scenarios: stats.scenarios,
          passed: stats.passed,
          failed: stats.failed,
          blocked: stats.blocked,
          bugsBySeverity: bySeverity,
          observations: stats.observations,
          topBugs: critical.map((c) => ({
            id: c.id,
            title: c.title,
            severity: c.severity,
            url: c.url,
          })),
        }),
        source: 'template' as const,
      };

  return {
    run: {
      id: run.id,
      targetUrl: run.targetUrl,
      status: run.status,
      createdAt: run.createdAt.toISOString(),
      startedAt: run.startedAt?.toISOString() ?? null,
      finishedAt: run.finishedAt?.toISOString() ?? null,
      durationSeconds:
        run.startedAt && run.finishedAt
          ? Math.round((run.finishedAt.getTime() - run.startedAt.getTime()) / 1000)
          : null,
      mode: config.mode,
      browsers: config.browsers,
      viewports: config.viewports,
      aiProvider: run.aiProvider,
      promptVersion: run.promptVersion,
      signedInAs: signedInAs(run.authInfo),
    },
    stats,
    quality: { score, grade: gradeFor(score), areas, formula: scoreFormulaText(W, NORM) },
    summary,
    bugs,
    observations,
    regression,
    coverage: buildCoverage(config.testingTypes, types, config.browsers),
    critical,
    recommendations: groupRecommendations(bugs),
    blocked: scenarios
      .filter((s) => s.status === 'blocked')
      .map((s) => ({
        type: s.testingType as TestingType,
        name: s.name,
        reason: s.blockedReason ?? 'Blocked',
        url: s.page?.url ?? null,
      })),
    siteMap: pages.map((p) => ({
      url: p.url,
      title: p.title,
      depth: p.depth,
      parentUrl: p.parentUrl,
      statusCode: p.statusCode,
      error: p.error,
    })),
    generatedAt: new Date().toISOString(),
  };
}

function signedInAs(authInfo: string | null): string | null {
  if (!authInfo) return null;
  try {
    const a = JSON.parse(authInfo) as { emailMasked?: string; status?: string };
    return a.status === 'signed_in' ? (a.emailMasked ?? null) : null;
  } catch {
    return null;
  }
}
