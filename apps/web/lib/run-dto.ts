import type { Run } from '@qa-pilot/db';

export type RunDto = {
  id: string;
  targetUrl: string;
  status: string;
  progress: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  qualityScore: number | null;
  aiProvider: string | null;
  error: string | null;
  /** Masked account the run was signed in as (never the password), or null. */
  signedInAs: string | null;
  counts: {
    pages: number;
    scenarios: number;
    passed: number;
    failed: number;
    blocked: number;
    bugs: Record<string, number>;
    observations: number;
    findings: Record<string, number>;
  };
};

function signedInAs(authInfo: string | null): string | null {
  if (!authInfo) return null;
  try {
    const a = JSON.parse(authInfo) as { emailMasked?: string; status?: string };
    return a.status === 'failed' ? null : (a.emailMasked ?? null);
  } catch {
    return null;
  }
}

export function toRunDto(run: Run, counts: RunDto['counts']): RunDto {
  return {
    id: run.id,
    targetUrl: run.targetUrl,
    status: run.status,
    progress: run.progress,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    qualityScore: run.qualityScore,
    aiProvider: run.aiProvider,
    error: run.error,
    signedInAs: signedInAs(run.authInfo),
    counts,
  };
}
