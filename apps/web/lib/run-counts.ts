import { prisma } from '@qa-pilot/db';
import type { RunDto } from './run-dto';

export async function getCounts(runId: string): Promise<RunDto['counts']> {
  const [pages, scenarioGroups, bugGroups, findingGroups, observations] = await Promise.all([
    prisma.page.count({ where: { runId } }),
    prisma.scenario.groupBy({ by: ['status'], where: { runId }, _count: true }),
    prisma.bug.groupBy({ by: ['severity'], where: { runId, status: 'confirmed' }, _count: true }),
    prisma.finding.groupBy({ by: ['severity'], where: { runId }, _count: true }),
    prisma.bug.count({ where: { runId, status: { not: 'confirmed' } } }),
  ]);
  const s = (st: string) => scenarioGroups.find((g) => g.status === st)?._count ?? 0;
  return {
    pages,
    scenarios: scenarioGroups.reduce((a, g) => a + g._count, 0),
    passed: s('passed'),
    failed: s('failed'),
    blocked: s('blocked'),
    findings: Object.fromEntries(findingGroups.map((g) => [g.severity, g._count])),
    bugs: Object.fromEntries(bugGroups.map((g) => [g.severity, g._count])),
    observations,
  };
}
