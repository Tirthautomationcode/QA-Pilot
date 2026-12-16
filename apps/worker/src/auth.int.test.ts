import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';
import { encryptJson, generateCredentialKey } from '@qa-pilot/shared/crypto';

process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';
const KEY = generateCredentialKey();
process.env.CREDENTIAL_KEY = KEY;

// Own database: a worker started by `pnpm dev` would otherwise claim these runs.
const tmp = mkdtempSync(path.join(tmpdir(), 'qa-pilot-auth-'));
process.env.DATABASE_URL = `file:${path.join(tmp, 'test.db').replaceAll('\\', '/')}`;
process.env.STORAGE_DIR = path.join(tmp, 'storage');
execSync('pnpm --filter @qa-pilot/db exec prisma db push --skip-generate --accept-data-loss', {
  stdio: 'ignore',
  env: process.env,
});

let prisma: typeof import('@qa-pilot/db').prisma;
let fixture: { server: import('node:http').Server; url: string };
let fx: typeof import('../../../fixtures/test-site/server.mjs');

async function createRun(password: string): Promise<string> {
  const config = RunConfigSchema.parse({
    mode: 'quick',
    browsers: ['chromium'],
    viewports: [1366],
    testingTypes: ['smoke', 'functional', 'ui'],
    aiVisualAnalysis: false,
  });
  const run = await prisma.run.create({
    data: {
      targetUrl: fixture.url,
      normalizedDomain: '127.0.0.1',
      config: JSON.stringify(config),
      authorizationConfirmed: true,
      credentials: encryptJson({ email: fx.TEST_LOGIN.email, password }, KEY),
      authInfo: JSON.stringify({ emailMasked: 'q***@example.com', status: 'pending' }),
    },
  });
  return run.id;
}

async function everythingStored(runId: string): Promise<string> {
  const [run, events, scenarios, findings, bugs, pages, artifacts] = await Promise.all([
    prisma.run.findUnique({ where: { id: runId } }),
    prisma.runEvent.findMany({ where: { runId } }),
    prisma.scenario.findMany({ where: { runId } }),
    prisma.finding.findMany({ where: { runId } }),
    prisma.bug.findMany({ where: { runId } }),
    prisma.page.findMany({ where: { runId } }),
    prisma.artifact.findMany({ where: { runId } }),
  ]);
  return JSON.stringify({
    run: { ...run, credentials: undefined },
    events,
    scenarios,
    findings,
    bugs,
    pages,
    artifacts,
  });
}

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  fx = await import('../../../fixtures/test-site/server.mjs');
  fixture = (await fx.startFixture(0)) as typeof fixture;
}, 60_000);

afterAll(async () => {
  await prisma.$disconnect();
  await new Promise((r) => fixture.server.close(r));
  rmSync(tmp, { recursive: true, force: true });
});

describe('Signed-in testing', () => {
  it('signs in, tests the protected pages, and leaves no password behind', async () => {
    const { runPipeline } = await import('./orchestrator');
    const id = await createRun(fx.TEST_LOGIN.password);
    await runPipeline(id);

    const run = await prisma.run.findUniqueOrThrow({ where: { id } });
    expect(run.status, run.error ?? '').toBe('completed');
    expect(run.credentials, 'credentials are wiped after the run').toBeNull();
    expect(JSON.parse(run.authInfo ?? '{}').status).toBe('signed_in');

    const pages = (await prisma.page.findMany({ where: { runId: id } })).map(
      (p) => new URL(p.url).pathname,
    );
    expect(pages).toContain('/account');
    expect(pages).toContain('/account/settings');
    const bugs = await prisma.bug.findMany({ where: { runId: id } });
    expect(
      bugs.some((b) => /missing-orders/.test(b.fingerprint ?? '')),
      'the broken link inside the protected area is reported',
    ).toBe(true);

    expect(fx.hits.loginPosts).toEqual(['ok']);
    expect(fx.hits.posts, 'no other POST reached the site').toEqual([]);

    const stored = await everythingStored(id);
    expect(stored).not.toContain(fx.TEST_LOGIN.password);
    expect(stored).not.toContain(fx.TEST_LOGIN.email);
  }, 600_000);

  it('stops with a clear message when the password is wrong', async () => {
    const { runPipeline } = await import('./orchestrator');
    fx.hits.loginPosts.length = 0;
    const id = await createRun('definitely-wrong');
    await runPipeline(id);
    const run = await prisma.run.findUniqueOrThrow({ where: { id } });
    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/Login failed/);
    expect(run.error).toMatch(/Invalid email or password/);
    expect(run.error).not.toContain('definitely-wrong');
    expect(run.credentials).toBeNull();
    expect(JSON.parse(run.authInfo ?? '{}').status).toBe('failed');
    expect(await prisma.page.count({ where: { runId: id } }), 'nothing was tested logged-out').toBe(
      0,
    );
    expect(fx.hits.loginPosts).toEqual(['rejected']);
    expect(fx.hits.posts).toEqual([]);
    expect(await everythingStored(id)).not.toContain('definitely-wrong');
  }, 300_000);
});
