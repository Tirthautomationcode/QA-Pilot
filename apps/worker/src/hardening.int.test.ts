import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';

process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

let prisma: typeof import('@qa-pilot/db').prisma;
let fixture: { server: import('node:http').Server; url: string };
const runs: string[] = [];

async function createRun(types: string[] = ['smoke', 'functional']): Promise<string> {
  const config = RunConfigSchema.parse({
    mode: 'quick',
    browsers: ['chromium'],
    viewports: [1366],
    testingTypes: types,
    maxPages: 10,
  });
  const run = await prisma.run.create({
    data: {
      targetUrl: fixture.url,
      normalizedDomain: '127.0.0.1',
      config: JSON.stringify(config),
      authorizationConfirmed: true,
    },
  });
  runs.push(run.id);
  return run.id;
}

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  const fx = await import('../../../fixtures/test-site/server.mjs');
  fixture = (await fx.startFixture(0)) as typeof fixture;
}, 60_000);

afterAll(async () => {
  await prisma.run.deleteMany({ where: { id: { in: runs } } });
  await new Promise((r) => fixture.server.close(r));
});

describe('Phase 10 hardening', () => {
  it('runs 3 pipelines concurrently without interference', async () => {
    const { runPipeline } = await import('./orchestrator');
    const { InProcessJobQueue } = await import('./queue');
    const ids = await Promise.all([createRun(), createRun(), createRun()]);
    const queue = new InProcessJobQueue(3);
    await Promise.all(ids.map((id) => queue.enqueue(id, () => runPipeline(id))));
    for (const id of ids) {
      const run = await prisma.run.findUniqueOrThrow({ where: { id } });
      expect(run.status).toBe('completed');
      expect(await prisma.page.count({ where: { runId: id } })).toBeGreaterThan(3);
    }
    // Each run's rows stay inside that run.
    const pageCounts = await Promise.all(
      ids.map((id) => prisma.page.count({ where: { runId: id } })),
    );
    expect(new Set(pageCounts).size).toBe(1);
  }, 600_000);

  it('stops promptly when cancellation is requested mid-run', async () => {
    const { runPipeline } = await import('./orchestrator');
    const id = await createRun(['smoke', 'functional', 'ui', 'negative']);
    const started = runPipeline(id);
    for (let i = 0; i < 120; i++) {
      const r = await prisma.run.findUniqueOrThrow({ where: { id } });
      if (r.status === 'running' && r.progress > 0) break;
      await new Promise((r2) => setTimeout(r2, 250));
    }
    await prisma.run.update({ where: { id }, data: { cancelRequested: true } });
    const t0 = Date.now();
    await started;
    expect(Date.now() - t0).toBeLessThan(60_000);
    const run = await prisma.run.findUniqueOrThrow({ where: { id } });
    expect(run.status).toBe('cancelled');
    expect(run.finishedAt).not.toBeNull();
  }, 300_000);
});
