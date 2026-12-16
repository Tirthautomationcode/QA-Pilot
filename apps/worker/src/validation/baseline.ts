import { fromJson, prisma, toJson } from '@qa-pilot/db';
import { RunConfigSchema } from '@qa-pilot/shared';
import { classifyBugs, parseEnvironments, type BugLite } from '../modules/regression/classify';
import { findBaselineRun } from '../modules/regression';

/** What the report shows about the comparison with the previous run of the same site. */
export interface RegressionSummary {
  baselineRunId: string;
  baselineAt: string | null;
  newCount: number;
  stillOpenCount: number;
  /** Bug rows of the previous run that are no longer found. */
  fixedBugIds: string[];
  /** Previous bugs that this run could not have found again (other mode, type or page). */
  notRecheckedBugIds: string[];
}

const lite = (b: {
  fingerprint: string | null;
  testingType: string;
  url: string;
  affectedPages: string;
  affectedViewports: string;
  evidence: string;
}): BugLite => ({
  fingerprint: b.fingerprint,
  testingType: b.testingType,
  url: b.url,
  affectedPages: fromJson<string[]>(b.affectedPages, []),
  ...parseEnvironments(
    fromJson<string[]>(b.affectedViewports, []),
    fromJson<{ environments?: string[] }>(b.evidence, {}).environments ?? [],
  ),
});

/**
 * Spec §6 G: marks each confirmed bug as new or still open compared with the previous completed run of
 * the same domain, and records which earlier bugs are fixed. Nothing is claimed as fixed unless this run
 * could have found it again (see classifyBugs).
 */
export async function applyBaseline(
  runId: string,
): Promise<{ summary: RegressionSummary | null; message: string }> {
  const baseline = await findBaselineRun(runId);
  if (!baseline) {
    await prisma.run.update({ where: { id: runId }, data: { regression: null } });
    await prisma.bug.updateMany({ where: { runId }, data: { regressionStatus: null } });
    return {
      summary: null,
      message: 'Regression: no earlier run of this site, so there is nothing to compare with',
    };
  }
  const [run, prevRun, pages, current, previous] = await Promise.all([
    prisma.run.findUniqueOrThrow({ where: { id: runId } }),
    prisma.run.findUniqueOrThrow({ where: { id: baseline.id } }),
    prisma.page.findMany({ where: { runId }, select: { url: true } }),
    prisma.bug.findMany({ where: { runId, status: 'confirmed' } }),
    prisma.bug.findMany({ where: { runId: baseline.id, status: 'confirmed' } }),
  ]);
  const cfg = RunConfigSchema.parse(fromJson<unknown>(run.config, {}));
  const prevCfg = RunConfigSchema.parse(fromJson<unknown>(prevRun.config, {}));
  const c = classifyBugs(current.map(lite), previous.map(lite), {
    ranTypes: new Set(cfg.testingTypes),
    pagesNow: new Set(pages.map((p) => p.url)),
    widthsNow: new Set(cfg.viewports),
    browsersNow: new Set(cfg.browsers.map((b) => b.toLowerCase())),
    previousMode: prevCfg.mode,
    currentMode: cfg.mode,
  });
  await prisma.bug.updateMany({ where: { runId }, data: { regressionStatus: null } });
  for (const b of current) {
    if (!b.fingerprint) continue;
    await prisma.bug.update({
      where: { id: b.id },
      data: { regressionStatus: c.stillOpen.has(b.fingerprint) ? 'still_open' : 'new' },
    });
  }
  const idsOf = (list: BugLite[]) =>
    previous.filter((p) => list.some((x) => x.fingerprint === p.fingerprint)).map((p) => p.id);
  const summary: RegressionSummary = {
    baselineRunId: baseline.id,
    baselineAt: (baseline.finishedAt ?? prevRun.createdAt).toISOString(),
    newCount: c.newOnes.size,
    stillOpenCount: c.stillOpen.size,
    fixedBugIds: idsOf(c.fixed),
    notRecheckedBugIds: idsOf(c.notRechecked),
  };
  await prisma.run.update({ where: { id: runId }, data: { regression: toJson(summary) } });
  return {
    summary,
    message: `Regression vs previous run: ${summary.newCount} new, ${summary.stillOpenCount} still open, ${summary.fixedBugIds.length} fixed${summary.notRecheckedBugIds.length ? `, ${summary.notRecheckedBugIds.length} not re-checked` : ''}`,
  };
}
