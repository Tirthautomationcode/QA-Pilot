import { fromJson, prisma, type Finding } from '@qa-pilot/db';
import type { Category, Severity, TestingType } from '@qa-pilot/shared';
import type { Member } from './types';

/** Turns a stored candidate Finding row into a Member with its JSON columns parsed. */
export function toMember(f: Finding): Member {
  const ev = fromJson<Record<string, unknown>>(f.evidence, {});
  const { screenshotArtifactIds, kind, ...notes } = ev;
  return {
    id: f.id,
    testingType: f.testingType as TestingType,
    ruleId: f.ruleId,
    fingerprint: f.fingerprint,
    url: f.url,
    pageScreen: f.pageScreen,
    sectionComponent: f.sectionComponent,
    title: f.title,
    currentBehavior: f.currentBehavior,
    expectedBehavior: f.expectedBehavior,
    uxImpact: f.uxImpact,
    recommendation: f.recommendation,
    category: f.category as Category,
    severity: f.severity as Severity,
    selector: f.selector,
    browser: f.browser,
    viewport: f.viewport,
    deviceScreenSize: f.deviceScreenSize,
    stepsToReproduce: fromJson<string[]>(f.stepsToReproduce, []),
    source: f.source as Member['source'],
    confidence: f.confidence,
    wcagCriterion: f.wcagCriterion,
    recheck: fromJson<Record<string, unknown> | null>(f.recheck, null),
    createdAt: f.createdAt,
    kind: kind === 'observation' ? 'observation' : 'bug',
    screenshotIds: Array.isArray(screenshotArtifactIds) ? (screenshotArtifactIds as string[]) : [],
    notes,
  };
}

export async function loadMembers(runId: string): Promise<Member[]> {
  const rows = await prisma.finding.findMany({ where: { runId }, orderBy: { createdAt: 'asc' } });
  return rows.map(toMember);
}
