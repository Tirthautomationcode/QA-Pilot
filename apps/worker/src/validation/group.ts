import { SEVERITY_ORDER } from '@qa-pilot/shared';
import type { Group, Member } from './types';

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

/** Best member to show: highest severity, then with a screenshot, then earliest. */
export function pickRep(members: Member[]): Member {
  return [...members].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      Number(b.screenshotIds.length > 0) - Number(a.screenshotIds.length > 0) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  )[0]!;
}

/**
 * Spec §7.4 step 5: findings with the same fingerprint share a root cause (same rule, same normalized
 * selector, same component), whichever page, viewport or browser they were seen on.
 */
export function buildGroups(members: Member[]): Group[] {
  const by = new Map<string, Member[]>();
  for (const m of members) by.set(m.fingerprint, [...(by.get(m.fingerprint) ?? []), m]);
  return [...by.entries()].map(([fingerprint, ms]) => {
    const rep = pickRep(ms);
    const worst = ms.reduce(
      (w, m) => (SEVERITY_ORDER[m.severity] < SEVERITY_ORDER[w] ? m.severity : w),
      rep.severity,
    );
    return {
      fingerprint,
      members: ms,
      rep,
      kind: ms.some((m) => m.kind === 'bug') ? 'bug' : 'observation',
      severity: worst,
      pages: uniq(ms.map((m) => m.url)),
      viewports: uniq(ms.flatMap((m) => (m.viewport ? [m.viewport] : []))),
      browsers: uniq(ms.flatMap((m) => (m.browser ? [m.browser] : []))),
    };
  });
}

/** Another member to try if the representative did not reproduce: a different page if there is one. */
export function pickAlternate(g: Group, tried: Member): Member {
  return (
    g.members.find((m) => m.url !== tried.url && m.testingType === tried.testingType) ??
    g.members.find((m) => m.url !== tried.url) ??
    tried
  );
}
