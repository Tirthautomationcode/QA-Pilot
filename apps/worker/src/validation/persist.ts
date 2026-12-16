import { prisma, toJson } from '@qa-pilot/db';
import type { Ranked } from './decide';
import type { Member } from './types';

type Final = Ranked & { displayId: string };

const firstDefined = (ms: Member[], key: string): unknown =>
  ms.map((m) => m.notes[key]).find((v) => v !== undefined && v !== null);

const artifactUrl = (runId: string, id: string) => `/api/runs/${runId}/artifacts/${id}`;

/** Replaces the run's Bug rows (idempotent) with the validated result. */
export async function persistBugs(runId: string, items: Final[]): Promise<void> {
  await prisma.artifact.updateMany({ where: { runId }, data: { bugId: null } });
  await prisma.bug.deleteMany({ where: { runId } });
  for (const { group: g, decision: d, displayId } of items) {
    const rep = g.rep;
    const shots = [...new Set(g.members.flatMap((m) => m.screenshotIds))];
    const extra =
      g.pages.length > 1
        ? ` Affects ${g.pages.length} pages (e.g. ${g.pages.slice(0, 3).join(', ')}).`
        : '';
    const envs = [
      ...new Set(
        g.members.map((m) => [m.browser, m.viewport].filter(Boolean).join(' · ')).filter(Boolean),
      ),
    ];
    const bug = await prisma.bug.create({
      data: {
        runId,
        displayId,
        url: rep.url,
        pageScreen: rep.pageScreen,
        sectionComponent: rep.sectionComponent,
        issueTitle: rep.title,
        currentBehavior: rep.currentBehavior + extra,
        uxImpact: rep.uxImpact,
        recommendation: rep.recommendation,
        category: rep.category,
        severity: g.severity,
        deviceScreenSize: rep.deviceScreenSize,
        attachments: toJson(shots.slice(0, 5).map((id) => artifactUrl(runId, id))),
        stepsToReproduce: toJson(rep.stepsToReproduce),
        expectedBehavior: rep.expectedBehavior,
        selector: rep.selector,
        evidence: toJson({
          screenshots: shots,
          consoleLogs: firstDefined(g.members, 'messages'),
          networkEntries: firstDefined(g.members, 'request'),
          axeResult: firstDefined(g.members, 'axe'),
          metrics: firstDefined(g.members, 'metrics') ?? firstDefined(g.members, 'value'),
          notes: rep.notes,
          environments: envs,
          validation: { reason: d.reason, attempts: d.attempts },
        }),
        source: rep.source,
        confidence: rep.confidence,
        reproducedCount: d.reproducedCount,
        affectedPages: toJson(g.pages),
        affectedViewports: toJson(g.viewports),
        wcagCriterion: rep.wcagCriterion,
        status: d.status,
        testingType: rep.testingType,
        fingerprint: g.fingerprint,
      },
    });
    if (shots.length)
      await prisma.artifact.updateMany({ where: { id: { in: shots } }, data: { bugId: bug.id } });
  }
}
