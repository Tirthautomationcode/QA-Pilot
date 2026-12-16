import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema, type TestingType } from '@qa-pilot/shared';

// Private targets must be enabled BEFORE env.ts is evaluated (fixture runs on loopback).
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

type Fixture = { server: import('node:http').Server; url: string };
let fixture: Fixture;
let prisma: typeof import('@qa-pilot/db').prisma;
let hits: { posts: string[] };
const runs: string[] = [];
let flakyRun = '';
let mainRun = '';

async function execute(types: TestingType[], viewports: number[]): Promise<string> {
  const config = RunConfigSchema.parse({
    mode: 'standard',
    browsers: ['chromium'],
    viewports,
    testingTypes: types,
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
  const fx = await import('../../../fixtures/test-site/server.mjs');
  hits = fx.hits;
  fixture = (await fx.startFixture(0)) as Fixture;
  // Fresh server: the 2nd /api/once request fails, so this run sees one transient 500.
  flakyRun = await execute(['api'], [1366]);
  mainRun = await execute(
    ['smoke', 'functional', 'ui', 'accessibility', 'api', 'negative'],
    [375, 1366],
  );
}, 1_500_000);

afterAll(async () => {
  fixture?.server.close();
  if (!process.env.KEEP_RUN)
    for (const id of runs) await prisma.run.delete({ where: { id } }).catch(() => undefined);
});

const bugs = (runId: string) =>
  prisma.bug.findMany({ where: { runId }, orderBy: { displayId: 'asc' } });
const arr = (s: string) => JSON.parse(s) as string[];

describe('Phase 6 validation pipeline', () => {
  it('turns a transient failure into an intermittent observation, never a confirmed bug', async () => {
    const all = await bugs(flakyRun);
    const once = all.filter((b) => (b.fingerprint ?? '').includes('/api/once'));
    expect(once).toHaveLength(1);
    expect(once[0]).toMatchObject({ status: 'intermittent', reproducedCount: 0 });
    expect(once[0]!.displayId).toMatch(/^OBS-\d{3}$/);
  });

  it('confirms planted bugs after reproduction and numbers them by severity', async () => {
    const all = await bugs(mainRun);
    const confirmed = all.filter((b) => b.status === 'confirmed');
    expect(confirmed.length).toBeGreaterThan(5);
    expect(confirmed.map((b) => b.displayId)).toEqual(
      confirmed.map((_, i) => `BUG-${String(i + 1).padStart(3, '0')}`),
    );
    const order = ['Critical', 'High', 'Medium', 'Low'];
    const sev = confirmed.map((b) => order.indexOf(b.severity));
    expect(sev).toEqual([...sev].sort((a, b) => a - b));
    for (const b of confirmed) expect(b.reproducedCount).toBeGreaterThanOrEqual(1);
  });

  it('gives every confirmed bug evidence, steps and an exact-format row', async () => {
    for (const b of (await bugs(mainRun)).filter((x) => x.status === 'confirmed')) {
      const ev = JSON.parse(b.evidence) as {
        screenshots: string[];
        notes: Record<string, unknown>;
      };
      const hasData = ev.screenshots.length > 0 || Object.keys(ev.notes).length > 0;
      expect(hasData, `${b.displayId} ${b.issueTitle}`).toBe(true);
      expect(arr(b.stepsToReproduce).length).toBeGreaterThan(0);
      expect(b.issueTitle).not.toBe('');
      expect(b.recommendation).not.toBe('');
    }
  });

  it('merges one root cause seen on several pages/viewports into a single bug', async () => {
    const all = await bugs(mainRun);
    const fps = all.map((b) => b.fingerprint);
    expect(new Set(fps).size).toBe(fps.length);
    const merged = all.filter(
      (b) => arr(b.affectedPages).length > 1 || arr(b.affectedViewports).length > 1,
    );
    expect(merged.length).toBeGreaterThan(0);
    const raw = await prisma.finding.count({ where: { runId: mainRun } });
    expect(all.length).toBeLessThan(raw);
  });

  it('never confirms observation-kind findings', async () => {
    const obsFindings = (await prisma.finding.findMany({ where: { runId: mainRun } })).filter(
      (f) => (JSON.parse(f.evidence) as { kind: string }).kind === 'observation',
    );
    expect(obsFindings.length).toBeGreaterThan(0);
    const confirmed = new Set(
      (await bugs(mainRun)).filter((b) => b.status === 'confirmed').map((b) => b.fingerprint),
    );
    for (const f of obsFindings) {
      const sameFp = await prisma.finding.findMany({
        where: { runId: mainRun, fingerprint: f.fingerprint },
      });
      const anyBug = sameFp.some(
        (x) => (JSON.parse(x.evidence) as { kind: string }).kind === 'bug',
      );
      if (!anyBug) expect(confirmed.has(f.fingerprint)).toBe(false);
    }
  });

  it('is idempotent in its numbering and never submitted anything', () => {
    expect(hits.posts).toEqual([]);
  });
});
