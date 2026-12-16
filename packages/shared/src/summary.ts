export interface ExecutiveSummary {
  summary: string;
  assessment: string;
  criticalFindings: { id: string; description: string }[];
  recommendations: string[];
}

export interface RunStats {
  pages: number;
  scenarios: number;
  passed: number;
  failed: number;
  blocked: number;
  bugsBySeverity: Record<string, number>;
  observations: number;
  topBugs: { id: string; title: string; severity: string; url: string }[];
}

const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

/** Used when AI is off or fails: plain facts from the numbers, nothing invented. */
export function templateSummary(s: RunStats): ExecutiveSummary {
  const bugs = total(s.bugsBySeverity);
  const crit = s.bugsBySeverity.Critical ?? 0;
  const high = s.bugsBySeverity.High ?? 0;
  return {
    summary: `QA Pilot tested ${s.pages} page(s) with ${s.scenarios} scenario(s): ${s.passed} passed, ${s.failed} failed and ${s.blocked} were blocked by the production safety rules.`,
    assessment:
      bugs === 0
        ? 'No confirmed bugs were found in the pages that were tested.'
        : `${bugs} confirmed bug(s) were found (${crit} critical, ${high} high). ${s.observations} further observation(s) need a human decision.`,
    criticalFindings: s.topBugs.slice(0, 5).map((b) => ({ id: b.id, description: b.title })),
    recommendations:
      bugs === 0
        ? ['Re-run the test after the next release to catch regressions.']
        : [
            crit + high > 0
              ? 'Fix the critical and high severity bugs first.'
              : 'Fix the medium severity bugs first.',
            'Review the observations and decide which ones to act on.',
            'Re-run the test after the fixes to confirm they work.',
          ],
  };
}
