import { prisma, fromJson, toJson } from '@qa-pilot/db';
import { RUN_STEPS, RunConfigSchema, type BrowserId, type TestingType } from '@qa-pilot/shared';
import { BrowserPool } from './browser/pool';
import { qaConfig } from './config';
import { crawl } from './crawler/crawler';
import { createAiService, resolveProvider } from './ai/resolve';
import { PROMPT_VERSION } from './ai/prompts';
import { env } from './env';
import { captureScreenshot } from './evidence/screenshot';
import { LocalStorageProvider } from './evidence/storage';
import { logger } from './logger';
import { createModuleContext } from './modules/context';
import { MODULES } from './modules/registry';
import { runValidation } from './validation';
import { storeExecutiveSummary } from './validation/run-summary';
import type { PageRef } from './modules/types';
import { RunStoppedError, SafetyGuard, SsrfError } from './safety';
import { clearCredentials, signInForRun } from './auth/run-login';

export async function emit(runId: string, message: string, level = 'info'): Promise<void> {
  await prisma.runEvent.create({ data: { runId, message, level } });
}

async function setProgress(runId: string, stepIndex: number): Promise<void> {
  await prisma.run.update({
    where: { id: runId },
    data: { progress: Math.round((stepIndex / RUN_STEPS.length) * 100) },
  });
}

/** Cancellation flag cached for ~1s so hot loops do not hammer the database. */
function cancelChecker(runId: string): () => Promise<boolean> {
  let last = 0;
  let value = false;
  return async () => {
    if (value || Date.now() - last < 1000) return value;
    last = Date.now();
    const r = await prisma.run.findUnique({
      where: { id: runId },
      select: { cancelRequested: true },
    });
    value = !r || r.cancelRequested;
    return value;
  };
}

/**
 * Real pipeline: Discovery, then each registered test module (Smoke, Functional, Negative so far).
 * reported honestly as "not implemented yet" instead of producing fake results.
 */
export async function runPipeline(runId: string): Promise<void> {
  const claimed = await prisma.run.updateMany({
    where: { id: runId, status: 'queued' },
    data: { status: 'running', startedAt: new Date() },
  });
  if (claimed.count === 0) return;
  const run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
  const config = RunConfigSchema.parse(fromJson(run.config, {}));
  await emit(runId, `Run started for ${run.targetUrl}`);
  if (env.QA_ALLOW_PRIVATE_TARGETS)
    await emit(
      runId,
      'DEV MODE: private/loopback targets are allowed (QA_ALLOW_PRIVATE_TARGETS)',
      'warn',
    );

  let step = 'Discovery';
  let currentType: TestingType = 'smoke';
  const recordBlocked = async (name: string, reason: string, details: Record<string, unknown>) => {
    await prisma.scenario.create({
      data: {
        runId,
        testingType: currentType,
        name: `${step}: ${name}`.slice(0, 200),
        status: 'blocked',
        blockedReason: reason,
        details: toJson(details),
      },
    });
    await emit(runId, `${reason}: ${name}`, 'warn');
  };
  const pendingBlocks: Promise<unknown>[] = [];
  const guard = new SafetyGuard({
    allowPrivateTargets: env.QA_ALLOW_PRIVATE_TARGETS,
    deadline: Date.now() + config.maxRunMinutes * 60_000,
    isCancelled: cancelChecker(runId),
    onBlocked: (e) => {
      pendingBlocks.push(recordBlocked(e.name, e.blockedReason, e.details).catch(() => undefined));
    },
  });
  const pool = new BrowserPool(guard);
  const storage = new LocalStorageProvider(env.STORAGE_DIR);

  try {
    await guard.assertPublicUrl(run.targetUrl); // SSRF check on the target itself
    const browserId: BrowserId = config.browsers.includes('chromium')
      ? 'chromium'
      : (config.browsers[0] ?? 'chromium');
    if (!(await pool.isAvailable(browserId))) throw new Error(pool.unavailableReason(browserId));

    const auth = await signInForRun({
      runId,
      guard,
      pool,
      browserId,
      targetUrl: run.targetUrl,
      emit: (m, l) => emit(runId, m, l),
    });
    if (auth) config.storageState = auth.storageState;
    await setProgress(runId, 0);
    await emit(
      runId,
      `Discovery: crawling up to ${config.maxPages} pages (depth ${config.maxDepth}) with ${browserId}`,
    );
    let shot = false;
    const result = await crawl(
      {
        startUrl: run.targetUrl,
        maxPages: config.maxPages,
        maxDepth: config.maxDepth,
        respectRobots: config.respectRobotsTxt,
        concurrency: qaConfig.crawl.concurrencyPerDomain,
        delayMs: qaConfig.crawl.delayMs,
        pageTimeoutMs: qaConfig.limits.pageTimeoutMs,
        extraSeeds: auth && auth.landedUrl !== run.targetUrl ? [auth.landedUrl] : [],
      },
      {
        guard,
        newContext: () => pool.newContext(browserId, { storageState: config.storageState }),
        onEvent: (m, l) => emit(runId, m, l),
        onBlocked: recordBlocked,
        onPage: async (p) => {
          await prisma.page.upsert({
            where: { runId_url: { runId, url: p.url } },
            create: {
              runId,
              url: p.url,
              title: p.title,
              depth: p.depth,
              statusCode: p.statusCode,
              loadTimeMs: p.loadTimeMs,
              parentUrl: p.parentUrl,
              finalUrl: p.finalUrl,
              contentType: p.contentType,
              error: p.error,
            },
            update: {},
          });
        },
        afterLoad: async (page, info) => {
          if (shot || info.depth !== 0) return;
          shot = true;
          await captureScreenshot(page, storage, runId, { label: 'Home page' });
        },
      },
    );
    await Promise.all(pendingBlocks);
    await emit(
      runId,
      `Discovery done: ${result.pages.length} page(s), ${result.externalLinks.length} external link(s) noted (not crawled)`,
    );

    const limits = qaConfig.modes[config.mode];
    const resolved = await resolveProvider(env, config.aiVisualAnalysis);
    const ai = createAiService(resolved, (m, l) => emit(runId, m, l));
    await prisma.run.update({
      where: { id: runId },
      data: { aiProvider: resolved.provider.id, promptVersion: PROMPT_VERSION },
    });
    await emit(
      runId,
      resolved.notice ?? `AI analysis: ${resolved.provider.label}`,
      resolved.notice ? 'warn' : 'info',
    );
    const pageRows = await prisma.page.findMany({
      where: { runId },
      orderBy: [{ depth: 'asc' }, { url: 'asc' }],
    });
    const pages: PageRef[] = pageRows.map((p) => ({
      id: p.id,
      url: p.url,
      title: p.title,
      depth: p.depth,
      statusCode: p.statusCode,
      finalUrl: p.finalUrl,
      contentType: p.contentType,
      error: p.error,
    }));
    const browserVersion = await pool.version(browserId);
    const byStep = new Map(MODULES.map((m) => [m.step, m]));
    for (const [i, name] of RUN_STEPS.entries()) {
      if (i === 0) continue;
      await guard.assertActive();
      await setProgress(runId, i);
      const mod = byStep.get(name);
      if (name === 'Validation') {
        step = name;
        await emit(runId, `${name}: started`);
        try {
          await Promise.all(pendingBlocks);
          await runValidation({
            runId,
            config,
            limits,
            baseUrl: run.targetUrl,
            pages,
            guard,
            pool,
            storage,
            primary: browserId,
            robotsAllowed: result.isAllowed,
            ai,
            emit: (m, l) => emit(runId, m, l),
          });
        } catch (err) {
          if (err instanceof RunStoppedError) throw err;
          const msg = err instanceof Error ? err.message : String(err);
          logger.error({ err, runId }, 'validation crashed');
          await emit(runId, `${name}: error, findings stay unconfirmed (${msg})`, 'error');
        }
        continue;
      }
      if (name === 'Report') {
        step = name;
        try {
          const source = await storeExecutiveSummary(runId, ai);
          await emit(
            runId,
            `${name}: executive summary written (${source === 'ai' ? 'AI' : 'template'}) and quality score stored`,
          );
        } catch (err) {
          if (err instanceof RunStoppedError) throw err;
          await emit(
            runId,
            `${name}: summary failed (${err instanceof Error ? err.message : String(err)})`,
            'error',
          );
        }
        continue;
      }
      if (!mod) {
        await emit(runId, `${name}: not implemented yet (skipped)`, 'warn');
        continue;
      }
      if (!config.testingTypes.includes(mod.id)) {
        await emit(runId, `${name}: skipped (testing type not selected)`);
        continue;
      }
      step = name;
      currentType = mod.id;
      await emit(runId, `${name}: started`);
      const ctx = createModuleContext({
        runId,
        config,
        limits,
        baseUrl: run.targetUrl,
        pages,
        guard,
        pool,
        storage,
        browserId,
        browserVersion,
        robotsAllowed: result.isAllowed,
        ai,
        emit: (m, l) => emit(runId, m, l),
      });
      try {
        const r = await mod.run(ctx);
        await Promise.all(pendingBlocks);
        const failed = r.scenarios.filter((x) => x.status === 'failed').length;
        await emit(
          runId,
          `${name}: done, ${r.scenarios.length} scenario(s) (${failed} failed), ${r.findings.length} candidate finding(s)`,
        );
      } catch (err) {
        if (err instanceof RunStoppedError) throw err;
        // One failing module must never crash the run (spec §11).
        const msg = err instanceof Error ? err.message : String(err);
        logger.error({ err, runId, module: mod.id }, 'module crashed');
        await prisma.scenario.create({
          data: {
            runId,
            testingType: mod.id,
            name: `${name} module error`,
            status: 'skipped',
            details: toJson({ error: msg }),
          },
        });
        await emit(runId, `${name}: module error, continuing (${msg})`, 'error');
      }
    }
    await prisma.run.update({
      where: { id: runId },
      data: { status: 'completed', progress: 100, finishedAt: new Date() },
    });
    await emit(runId, 'Run completed');
  } catch (err) {
    await Promise.all(pendingBlocks);
    if (err instanceof RunStoppedError) {
      const cancelled = err.reason === 'cancelled';
      await prisma.run.update({
        where: { id: runId },
        data: {
          status: cancelled ? 'cancelled' : 'failed',
          error: cancelled ? null : err.message,
          finishedAt: new Date(),
        },
      });
      await emit(runId, cancelled ? 'Run cancelled by user' : err.message, 'warn');
    } else {
      logger.error({ err, runId }, 'pipeline failed');
      const message =
        err instanceof SsrfError
          ? `Target rejected: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err);
      await prisma.run.update({
        where: { id: runId },
        data: { status: 'failed', error: message, finishedAt: new Date() },
      });
      await emit(runId, `Run failed: ${message}`, 'error');
    }
  } finally {
    await clearCredentials(runId);
    await pool.close();
  }
}
