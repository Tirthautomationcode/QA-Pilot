import { SEVERITY_ORDER } from '@qa-pilot/shared';
import { qaConfig } from '../config';
import type { Decision, Group, Member, Outcome } from './types';

/** Evidence = a screenshot, or measured data the module attached (request, metrics, messages, ...). */
export function hasEvidence(m: Member): boolean {
  if (m.screenshotIds.length > 0) return true;
  return Object.values(m.notes).some((v) =>
    v === null || v === undefined || v === '' ? false : Array.isArray(v) ? v.length > 0 : true,
  );
}

/**
 * Spec §7.4 steps 1, 3 and 6. Deterministic findings are confirmed once reproduced; AI-only findings
 * also need confidence ≥ 0.75; anything without evidence stays an observation.
 */
export function decide(g: Group, outcome: Outcome, attempts: number): Decision {
  const base = { attempts, reproducedCount: outcome === 'reproduced' ? 1 : 0 };
  if (g.kind === 'observation')
    return {
      ...base,
      status: 'observation',
      reason: 'Recommendation or heuristic result, not a confirmed defect',
    };
  if (!g.members.some(hasEvidence))
    return {
      ...base,
      status: 'observation',
      reason: 'No screenshot or measured evidence was captured',
    };
  if (g.rep.source === 'ai' && g.rep.confidence < qaConfig.ai.minConfidence)
    return {
      ...base,
      status: 'observation',
      reason: `AI-only finding with confidence ${g.rep.confidence.toFixed(2)} (minimum ${qaConfig.ai.minConfidence})`,
    };
  // AI judgments are not machine-reproducible; their evidence (a real selector or quoted text) was
  // verified when they were recorded, and the confidence gate above has passed.
  if (g.rep.source === 'ai' && outcome === 'not-checked')
    return {
      ...base,
      status: 'confirmed',
      reason: `AI finding with confidence ${g.rep.confidence.toFixed(2)}; its selector or quoted text was verified on the page (AI judgments are not re-run)`,
    };
  if (outcome === 'reproduced')
    return {
      ...base,
      status: 'confirmed',
      reason: `Reproduced in a fresh browser context (${attempts} attempt${attempts === 1 ? '' : 's'})`,
    };
  if (outcome === 'not-reproduced')
    return {
      ...base,
      status: 'intermittent',
      reason: `Did not reproduce in a fresh context (${attempts} attempt${attempts === 1 ? '' : 's'}), so it may be intermittent`,
    };
  return {
    ...base,
    status: 'observation',
    reason: 'Not re-verified (re-check limit for this run mode reached)',
  };
}

export interface Ranked {
  group: Group;
  decision: Decision;
}

/** Confirmed bugs first-class: sorted by severity, then page, then title (spec §7.1 ID rule). */
export function rank(items: Ranked[]): Ranked[] {
  return [...items].sort(
    (a, b) =>
      SEVERITY_ORDER[a.group.severity] - SEVERITY_ORDER[b.group.severity] ||
      a.group.rep.url.localeCompare(b.group.rep.url) ||
      a.group.rep.title.localeCompare(b.group.rep.title),
  );
}

/** BUG-001… for confirmed bugs, OBS-001… for observations and intermittent issues. */
export function assignIds(sorted: Ranked[]): (Ranked & { displayId: string })[] {
  let bug = 0;
  let obs = 0;
  return sorted.map((r) => ({
    ...r,
    displayId:
      r.decision.status === 'confirmed'
        ? `BUG-${String(++bug).padStart(3, '0')}`
        : `OBS-${String(++obs).padStart(3, '0')}`,
  }));
}
