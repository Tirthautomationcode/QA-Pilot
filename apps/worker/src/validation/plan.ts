import type { Group, Member } from './types';

export const DEFAULT_VIEWPORT = '1366×768';

/** What one fresh run must show again for a finding to count as reproduced. */
export const keyOf = (fingerprint: string, viewport: string | null, browser: string | null) =>
  `${fingerprint}|${viewport ?? DEFAULT_VIEWPORT}|${browser ?? ''}`;

export const widthOf = (viewport: string | null): number | null => {
  const w = Number((viewport ?? '').split('×')[0]);
  return Number.isFinite(w) && w > 0 ? w : null;
};

export interface Target {
  group: Group;
  member: Member;
}

export interface Job {
  /** Same page + same module = one run that can verify several findings. */
  id: string;
  testingType: string;
  url: string;
  widths: number[];
  browsers: string[];
  expect: Map<string, Target>;
  /** End-to-End findings are re-checked by replaying their journey (stored with the finding). */
  replay?: unknown;
}

/** Lighthouse metrics cannot come from a module re-run (it skips Lighthouse): they are re-measured directly. */
export const isLighthouse = (m: Member) => m.fingerprint.startsWith('lh-');

const jobId = (m: Member) =>
  m.testingType === 'e2e'
    ? `e2e|${JSON.stringify((m.recheck?.journey as { name?: string } | undefined)?.name ?? '')}|${m.url}`
    : `${m.testingType}|${m.url}`;

/**
 * Groups targets into jobs, most severe first, and keeps at most `maxJobs` jobs. Targets of jobs
 * over the limit are returned as `skipped` so they are reported honestly as "not re-verified".
 */
export function planJobs(
  targets: Target[],
  maxJobs: number,
): { jobs: Job[]; lighthouse: Target[]; skipped: Target[] } {
  const jobs = new Map<string, Job>();
  const lighthouse: Target[] = [];
  const skipped: Target[] = [];
  const ordered = [...targets].sort((a, b) => SEV[a.group.severity] - SEV[b.group.severity]);
  const full = () => jobs.size + lighthouse.length >= maxJobs;
  for (const t of ordered) {
    if (isLighthouse(t.member)) {
      if (full()) skipped.push(t);
      else lighthouse.push(t);
      continue;
    }
    const id = jobId(t.member);
    let job = jobs.get(id);
    if (!job) {
      if (full()) {
        skipped.push(t);
        continue;
      }
      job = {
        id,
        testingType: t.member.testingType,
        url: t.member.url,
        widths: [],
        browsers: [],
        expect: new Map(),
      };
      jobs.set(id, job);
    }
    if (t.member.testingType === 'e2e' && t.member.recheck?.journey)
      job.replay = t.member.recheck.journey;
    const w = widthOf(t.member.viewport);
    if (w && !job.widths.includes(w)) job.widths.push(w);
    if (t.member.browser && !job.browsers.includes(t.member.browser))
      job.browsers.push(t.member.browser);
    job.expect.set(keyOf(t.member.fingerprint, t.member.viewport, t.member.browser), t);
  }
  return { jobs: [...jobs.values()], lighthouse, skipped };
}

const SEV = { Critical: 0, High: 1, Medium: 2, Low: 3 } as const;
