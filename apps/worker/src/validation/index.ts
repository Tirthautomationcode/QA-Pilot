import { qaConfig } from '../config';
import { mapPool } from '../modules/helpers';
import { assignIds, decide, rank, type Ranked } from './decide';
import { expectedBehavior } from './expected';
import { buildGroups, pickAlternate } from './group';
import { loadMembers } from './load';
import { persistBugs } from './persist';
import { applyBaseline } from './baseline';
import { polish } from './polish';
import { planJobs, type Target } from './plan';
import { recheckLighthouse, runModuleJob, type RecheckEnv } from './recheck';
import type { Group, Outcome } from './types';

export interface ValidationDeps extends RecheckEnv {
  emit(message: string, level?: string): Promise<void>;
}

interface State {
  outcome: Outcome;
  attempts: number;
  note?: string;
}

/** One round of re-checks for the given targets. Returns each group's outcome. */
async function round(deps: ValidationDeps, targets: Target[], maxJobs: number) {
  const out = new Map<string, State>();
  const { jobs, lighthouse, skipped } = planJobs(targets, maxJobs);
  for (const t of skipped) out.set(t.group.fingerprint, { outcome: 'not-checked', attempts: 0 });
  await mapPool(
    jobs,
    2,
    async (job) => {
      const r = await runModuleJob(deps, job);
      for (const [key, t] of job.expect) {
        out.set(
          t.group.fingerprint,
          'error' in r
            ? { outcome: 'not-checked', attempts: 0, note: r.error }
            : { outcome: r.keys.has(key) ? 'reproduced' : 'not-reproduced', attempts: 1 },
        );
      }
    },
    (job, err) => {
      if (err instanceof Error && err.name === 'RunStoppedError') throw err;
      for (const t of job.expect.values())
        out.set(t.group.fingerprint, { outcome: 'not-checked', attempts: 0 });
    },
  );
  for (const t of lighthouse) {
    const r = await recheckLighthouse(deps, t);
    out.set(
      t.group.fingerprint,
      'error' in r
        ? { outcome: 'not-checked', attempts: 0, note: r.error }
        : { outcome: r.reproduced ? 'reproduced' : 'not-reproduced', attempts: 1 },
    );
  }
  return out;
}

/** Spec §7.4: expected-behavior filter, dedup, reproduce, evidence + confidence gate, rank, number. */
export async function runValidation(deps: ValidationDeps): Promise<void> {
  const maxJobs = qaConfig.modes[deps.config.mode].recheckJobs;
  const all = await loadMembers(deps.runId);
  const kept = [];
  let dropped = 0;
  for (const m of all) {
    const verdict = expectedBehavior(m);
    if (verdict?.action === 'drop') {
      dropped++;
      continue;
    }
    kept.push(verdict ? { ...m, kind: 'observation' as const } : m);
  }
  const groups = buildGroups(kept);
  await deps.emit(
    `Validation: ${all.length} candidate finding(s) → ${groups.length} unique issue(s) (${dropped} dropped as expected behavior)`,
  );

  const eligible = (g: Group) => g.kind === 'bug' && g.rep.source !== 'ai';
  const states = new Map<string, State>();
  const first = groups.filter(eligible).map((g) => ({ group: g, member: g.rep }));
  for (const [fp, s] of await round(deps, first, maxJobs)) states.set(fp, s);

  // Second attempt on a different page for anything that did not reproduce.
  const retry = groups
    .filter((g) => states.get(g.fingerprint)?.outcome === 'not-reproduced')
    .map((g) => ({ group: g, member: pickAlternate(g, g.rep) }))
    .filter((t) => t.member !== t.group.rep);
  if (retry.length) {
    for (const [fp, s] of await round(deps, retry, maxJobs)) {
      if (s.outcome === 'reproduced') states.set(fp, { outcome: 'reproduced', attempts: 2 });
      else if (s.outcome === 'not-reproduced')
        states.set(fp, { outcome: 'not-reproduced', attempts: 2 });
    }
  }

  const ranked: Ranked[] = groups.map((g) => {
    const s = states.get(g.fingerprint) ?? { outcome: 'not-checked' as const, attempts: 0 };
    return { group: g, decision: decide(g, s.outcome, s.attempts) };
  });
  const numbered = assignIds(rank(ranked));
  const final = await polish(deps, numbered);
  await persistBugs(deps.runId, final);
  await deps.emit((await applyBaseline(deps.runId)).message);
  const count = (s: string) => final.filter((f) => f.decision.status === s).length;
  await deps.emit(
    `Validation done: ${count('confirmed')} confirmed bug(s), ${count('intermittent')} intermittent, ${count('observation')} observation(s)`,
  );
}
