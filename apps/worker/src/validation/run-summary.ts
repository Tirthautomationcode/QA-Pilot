import { prisma, toJson } from '@qa-pilot/db';
import { SEVERITY_ORDER, qualityScore, type Severity } from '@qa-pilot/shared';
import { qaConfig } from '../config';
import { executiveSummary, type RunStats } from '../ai/summary';
import type { AiService } from '../ai/service';

/** Aggregates the run's confirmed bugs and stores the executive summary (AI text, or a template). */
export async function storeExecutiveSummary(
  runId: string,
  ai: AiService,
): Promise<'ai' | 'template'> {
  const [pages, scenarios, bugs, observations] = await Promise.all([
    prisma.page.count({ where: { runId } }),
    prisma.scenario.groupBy({ by: ['status'], where: { runId }, _count: true }),
    prisma.bug.findMany({ where: { runId, status: 'confirmed' } }),
    prisma.bug.count({ where: { runId, status: { not: 'confirmed' } } }),
  ]);
  const n = (s: string) => scenarios.find((g) => g.status === s)?._count ?? 0;
  const bySeverity: Record<string, number> = {};
  for (const b of bugs) bySeverity[b.severity] = (bySeverity[b.severity] ?? 0) + 1;
  const stats: RunStats = {
    pages,
    scenarios: scenarios.reduce((a, g) => a + g._count, 0),
    passed: n('passed'),
    failed: n('failed'),
    blocked: n('blocked'),
    bugsBySeverity: bySeverity,
    observations,
    topBugs: [...bugs]
      .sort(
        (a, b) =>
          SEVERITY_ORDER[a.severity as Severity] - SEVERITY_ORDER[b.severity as Severity] ||
          a.displayId.localeCompare(b.displayId),
      )
      .slice(0, 10)
      .map((b) => ({ id: b.displayId, title: b.issueTitle, severity: b.severity, url: b.url })),
  };
  const res = await executiveSummary(ai, stats);
  await prisma.run.update({
    where: { id: runId },
    data: {
      executiveSummary: toJson(res),
      qualityScore: qualityScore(
        bySeverity,
        pages,
        qaConfig.score.weights,
        qaConfig.score.normalizePages,
      ),
    },
  });
  return res.source;
}
