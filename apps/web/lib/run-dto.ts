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
    counts,
  };
}
