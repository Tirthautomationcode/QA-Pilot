import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';

// Private targets must be enabled BEFORE env.ts is evaluated (fixture runs on loopback).
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

type Fixture = { server: import('node:http').Server; url: string };
let fixture: Fixture;
let prisma: typeof import('@qa-pilot/db').prisma;
let fx: typeof import('../../../fixtures/test-site/server.mjs');
const runs: string[] = [];
let first = '';
let second = '';

async function execute(): Promise<string> {
  const config = RunConfigSchema.parse({
    mode: 'deep',
    browsers: ['chromium'],
    viewports: [1366],
    testingTypes: ['regression', 'smoke', 'ui'],
    maxPages: 30,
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
  const { runPipeline } = await import('./orchestrator');
  await runPipeline(run.id);
  return run.id;
}

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  fx = await import('../../../fixtures/test-site/server.mjs');
  fixture = (await fx.startFixture(0)) as Fixture;
  first = await execute();
  fx.state.brokenLinkFixed = true;
  fx.state.newBrokenImage = true;
  second = await execute();
}, 900_000);

afterAll(async () => {
  fx.state.brokenLinkFixed = false;
  fx.state.newBrokenImage = false;
  fixture?.server.close();
  if (!process.env.KEEP_RUN)
    for (const id of runs) await prisma.run.delete({ where: { id } }).catch(() => undefined);
});

describe('Phase 9 regression module', () => {
  it('flags pages whose shared header differs or is missing, as observations only', async () => {
    const f = await prisma.finding.findMany({
      where: { runId: first, ruleId: { startsWith: 'regression.component' } },
    });
    const paths = f.map((x) => `${new URL(x.url).pathname}:${x.ruleId.split('-')[1]}`);
    expect(paths).toContain('/dead-end:missing');
    expect(paths.some((p) => p.startsWith('/broken-menu'))).toBe(true);
    for (const x of f) expect(JSON.parse(x.evidence).kind).toBe('observation');
    const bugs = await prisma.bug.findMany({ where: { runId: first, testingType: 'regression' } });
    for (const b of bugs) expect(b.status).not.toBe('confirmed');
  });

  it('has no baseline on the first run but saves screenshots for the next one', async () => {
    const sc = await prisma.scenario.findMany({
      where: { runId: first, name: { startsWith: 'Visual comparison' } },
    });
    expect(sc.length).toBeGreaterThan(0);
    for (const s of sc) expect(s.status).toBe('skipped');
    expect(
      await prisma.artifact.count({ where: { runId: first, type: 'baseline' } }),
    ).toBeGreaterThan(0);
    const run = await prisma.run.findUniqueOrThrow({ where: { id: first } });
    expect(run.regression).toBeNull();
  });

  it('on the second run reports the visual change with a diff image', async () => {
    const f = await prisma.finding.findMany({
      where: { runId: second, ruleId: 'regression.visual-change' },
    });
    expect(f.map((x) => new URL(x.url).pathname)).toContain('/');
    const ids = (JSON.parse(f[0]!.evidence) as { screenshotArtifactIds: string[] })
      .screenshotArtifactIds;
    const types = (await prisma.artifact.findMany({ where: { id: { in: ids } } })).map(
      (a) => a.type,
    );
    expect(types).toContain('visual-diff');
  });

  it('classifies bugs as new, still open and fixed against the previous run', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: second } });
    const summary = JSON.parse(run.regression ?? 'null') as {
      baselineRunId: string;
      newCount: number;
      stillOpenCount: number;
      fixedBugIds: string[];
    };
    expect(summary.baselineRunId).toBe(first);
    expect(summary.stillOpenCount).toBeGreaterThan(0);
    expect(summary.newCount).toBeGreaterThan(0); // the new broken image
    const fixed = await prisma.bug.findMany({ where: { id: { in: summary.fixedBugIds } } });
    expect(fixed.some((b) => (b.fingerprint ?? '').includes('broken-link'))).toBe(true); // /broken-link works again
    const now = await prisma.bug.findMany({ where: { runId: second, status: 'confirmed' } });
    const statuses = new Set(now.map((b) => b.regressionStatus));
    expect(statuses).toEqual(new Set(['new', 'still_open']));
    expect(now.every((b) => b.regressionStatus !== null)).toBe(true);
  });
});
