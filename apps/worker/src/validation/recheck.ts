import type { BrowserId, RunConfig } from '@qa-pilot/shared';
import { createDisabledAi } from '../ai/disabled';
import type { AiService } from '../ai/service';
import type { BrowserPool } from '../browser/pool';
import type { StorageProvider } from '../evidence/storage';
import { createModuleContext } from '../modules/context';
import { runLighthouse, type LighthouseMetrics } from '../modules/performance/lighthouse';
import { rate, type MetricId } from '../modules/performance/thresholds';
import { MODULES } from '../modules/registry';
import type { ModuleContext, ModuleLimits, ModuleResult, PageRef } from '../modules/types';
import type { SafetyGuard } from '../safety';
import { runJourney } from '../modules/e2e/run';
import type { Journey } from '../modules/e2e/plan';
import { keyOf, type Job, type Target } from './plan';

export interface RecheckEnv {
  runId: string;
  config: RunConfig;
  limits: ModuleLimits;
  baseUrl: string;
  pages: PageRef[];
  guard: SafetyGuard;
  pool: BrowserPool;
  storage: StorageProvider;
  primary: BrowserId;
  robotsAllowed(url: string): boolean;
  /** Used only to polish bug wording. Re-check runs always get a disabled AI. */
  ai: AiService;
}

/** Keys of the findings a fresh run produced again, or an error if the run itself failed. */
export type JobResult = { keys: Set<string> } | { error: string };

/**
 * Spec §7.4 step 1: re-run the module on that one page in brand-new browser contexts and see whether
 * the same finding (same fingerprint, viewport and browser) appears again. Nothing is persisted.
 */
export async function runModuleJob(env: RecheckEnv, job: Job): Promise<JobResult> {
  const mod = MODULES.find((m) => m.id === job.testingType);
  if (!mod) return { error: `No module for ${job.testingType}` };
  const page: PageRef = env.pages.find((p) => p.url === job.url) ?? {
    id: '',
    url: job.url,
    title: null,
    depth: 1,
    statusCode: 200,
    finalUrl: null,
    contentType: 'text/html',
    error: null,
  };
  const browsers = [...new Set<BrowserId>([env.primary, ...(job.browsers as BrowserId[])])];
  const config: RunConfig = {
    ...env.config,
    browsers,
    viewports: job.widths.length ? job.widths : env.config.viewports,
  };
  try {
    const ctx = createModuleContext({
      runId: env.runId,
      config,
      limits: { ...env.limits, maxPages: 1 },
      baseUrl: env.baseUrl,
      pages: [page],
      guard: env.guard,
      pool: env.pool,
      storage: env.storage,
      browserId: env.primary,
      browserVersion: await env.pool.version(env.primary),
      robotsAllowed: env.robotsAllowed,
      emit: async () => undefined,
      persist: false,
      recheck: true,
      ai: createDisabledAi(),
    });
    const r = job.replay ? await replayJourney(ctx, job.replay as Journey) : await mod.run(ctx);
    return {
      keys: new Set(r.findings.map((f) => keyOf(f.fingerprint, f.viewport ?? null, f.browser))),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'RunStoppedError') throw err;
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

async function replayJourney(ctx: ModuleContext, j: Journey): Promise<ModuleResult> {
  await runJourney(ctx, j);
  return ctx.result();
}

const LH_KEY: Record<MetricId, keyof LighthouseMetrics> = {
  score: 'score',
  lcp: 'lcpMs',
  cls: 'cls',
  tbt: 'tbtMs',
  fcp: 'fcpMs',
  ttfb: 'ttfbMs',
  speedIndex: 'speedIndexMs',
  inp: 'score', // Lighthouse lab runs have no INP; never reached because no such finding exists
};

/** A Lighthouse finding is reproduced when a new lab run again rates that metric below "good". */
export async function recheckLighthouse(
  env: RecheckEnv,
  t: Target,
): Promise<{ reproduced: boolean } | { error: string }> {
  const formFactor = t.member.fingerprint.startsWith('lh-desktop') ? 'desktop' : 'mobile';
  const metric = t.member.ruleId.replace(/^perf\./, '') as MetricId;
  const r = await runLighthouse(t.member.url, formFactor, env.guard);
  if ('error' in r) return { error: r.error };
  const value = r.metrics[LH_KEY[metric]];
  return value === null || value === undefined
    ? { error: 'metric not reported' }
    : { reproduced: rate(metric, value) !== 'good' };
}
