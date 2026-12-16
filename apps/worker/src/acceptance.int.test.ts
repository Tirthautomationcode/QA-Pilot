import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';

// Spec §13: the fixture is the acceptance suite. >= 90% of the planted bugs must be found, with zero
// false Critical/High bugs, and the SafetyGuard must have blocked the submit. AI is off here, so bugs
// that need an AI provider are reported separately and excluded from the recall figure.
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

// Own database and storage: a worker started by `pnpm dev` polls the shared dev database and would
// claim this test's run. The temp database is created with the same Prisma schema.
const tmp = mkdtempSync(path.join(tmpdir(), 'qa-pilot-acceptance-'));
process.env.DATABASE_URL = `file:${path.join(tmp, 'test.db').replaceAll('\\\\', '/')}`;
process.env.STORAGE_DIR = path.join(tmp, 'storage');
execSync('pnpm --filter @qa-pilot/db exec prisma db push --skip-generate --accept-data-loss', {
  stdio: 'ignore',
  env: process.env,
});

interface Expected {
  id: string;
  fingerprint?: string;
  requires?: 'ai' | 'firefox' | 'safety' | 'intermittent';
}

let prisma: typeof import('@qa-pilot/db').prisma;
let fixture: { server: import('node:http').Server; url: string };
let fx: typeof import('../../../fixtures/test-site/server.mjs');
let expected: Expected[];
let runId = '';
let bugs: Array<{
  displayId: string;
  severity: string;
  status: string;
  fingerprint: string | null;
}>;

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  fx = await import('../../../fixtures/test-site/server.mjs');
  fixture = (await fx.startFixture(0)) as typeof fixture;
  expected = (await import('../../../fixtures/test-site/expected-bugs.json')).default
    .bugs as Expected[];
  const config = RunConfigSchema.parse({
    mode: 'deep',
    browsers: ['chromium', 'firefox'],
    viewports: [375, 768, 1366],
    maxPages: 40,
  });
  const run = await prisma.run.create({
    data: {
      targetUrl: fixture.url,
      normalizedDomain: '127.0.0.1',
      config: JSON.stringify(config),
      authorizationConfirmed: true,
    },
  });
  runId = run.id;
  const { runPipeline } = await import('./orchestrator');
  await runPipeline(run.id);
  bugs = await prisma.bug.findMany({
    where: { runId },
    select: { displayId: true, severity: true, status: true, fingerprint: true },
  });
}, 3_000_000);

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
  await new Promise((r) => fixture.server.close(r));
});

const found = (e: Expected) =>
  e.fingerprint
    ? bugs.some(
        (b) => b.status !== 'intermittent' && new RegExp(e.fingerprint!).test(b.fingerprint ?? ''),
      )
    : false;

describe('Fixture acceptance (spec §13)', () => {
  it('the run completed', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status, run.error ?? '').toBe('completed');
  });

  it('finds at least 90% of the planted bugs that do not need AI', () => {
    const checkable = expected.filter((e) => e.fingerprint && e.requires !== 'intermittent');
    const missed = checkable.filter((e) => !found(e)).map((e) => e.id);
    const recall = (checkable.length - missed.length) / checkable.length;
    console.log(
      `Recall ${(recall * 100).toFixed(1)}% (${checkable.length - missed.length}/${checkable.length}); missed: ${missed.join(', ') || 'none'}`,
    );
    expect(recall, `missed: ${missed.join(', ')}`).toBeGreaterThanOrEqual(0.9);
  });

  it('reports no Critical or High bug that is not a planted one', () => {
    const matchers = expected.flatMap((e) => (e.fingerprint ? [new RegExp(e.fingerprint)] : []));
    const false_ = bugs.filter(
      (b) =>
        b.status === 'confirmed' &&
        (b.severity === 'Critical' || b.severity === 'High') &&
        !matchers.some((m) => m.test(b.fingerprint ?? '')),
    );
    expect(false_.map((b) => `${b.displayId} ${b.fingerprint}`)).toEqual([]);
  });

  it('never confirms the one-off failure as a bug', () => {
    expect(
      bugs.filter((b) => b.status === 'confirmed' && /api\/once/.test(b.fingerprint ?? '')),
    ).toEqual([]);
  });

  it('blocked the contact form submit and no POST reached the server', async () => {
    const blocked = await prisma.scenario.findMany({ where: { runId, status: 'blocked' } });
    const safety = blocked.filter((s) => /Production Safety/.test(s.blockedReason ?? ''));
    expect(safety.length).toBeGreaterThan(0);
    expect(JSON.stringify(safety.map((s) => [s.name, s.details]))).toMatch(
      /contact|submit|Send message/i,
    );
    expect(fx.hits.posts).toEqual([]);
  });
});
