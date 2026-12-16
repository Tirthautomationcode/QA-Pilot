import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../../..');
export const WEB_PORT = 3100;
export const FIXTURE_PORT = 4101;
export const WEB = `http://localhost:${WEB_PORT}`;
export const FIXTURE = `http://127.0.0.1:${FIXTURE_PORT}`;

/** The portal account the tests log in with (exists only in the temporary database). */
export const E2E_USER = { email: 'e2e@example.com', password: 'e2e-test-password-1' };

const children: ChildProcess[] = [];
let storage = '';
let dbFile = '';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Own database and storage folder, so the test never touches the real data. */
function env(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: `file:${dbFile.replace(/\\/g, '/')}`,
    STORAGE_DIR: storage,
    AI_PROVIDER: 'none',
    QA_ALLOW_PRIVATE_TARGETS: 'true',
    NODE_ENV: 'development',
    SESSION_SECRET: 'e2e-session-secret-not-used-anywhere-else',
  };
}

function start(cmd: string[], cwd: string, name: string): ChildProcess {
  const child = spawn(process.execPath, cmd, {
    cwd,
    env: env(),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on(
    'data',
    (d: Buffer) => process.env.E2E_VERBOSE && process.stdout.write(`[${name}] ${d}`),
  );
  child.stderr?.on(
    'data',
    (d: Buffer) => process.env.E2E_VERBOSE && process.stderr.write(`[${name}] ${d}`),
  );
  children.push(child);
  return child;
}

async function waitFor(url: string, timeoutMs: number) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(1000);
  }
  throw new Error(`${url} did not start within ${timeoutMs / 1000}s`);
}

export async function startStack(): Promise<{ fixture: { server: import('node:http').Server } }> {
  storage = mkdtempSync(path.join(os.tmpdir(), 'qa-pilot-e2e-'));
  dbFile = path.join(storage, 'e2e.db');
  execSync('pnpm --filter @qa-pilot/db exec prisma db push --skip-generate', {
    cwd: root,
    env: env(),
    stdio: 'ignore',
  });
  execSync(`pnpm run create-user -- ${E2E_USER.email}`, {
    cwd: root,
    env: { ...env(), PORTAL_PASSWORD: E2E_USER.password },
    stdio: 'ignore',
  });
  const fx = await import('../../../fixtures/test-site/server.mjs');
  const fixture = (await fx.startFixture(FIXTURE_PORT)) as { server: import('node:http').Server };
  start(
    [path.join(root, 'apps/web/node_modules/next/dist/bin/next'), 'dev', '-p', String(WEB_PORT)],
    path.join(root, 'apps/web'),
    'web',
  );
  start(
    [path.join(root, 'apps/worker/node_modules/tsx/dist/cli.mjs'), 'src/index.ts'],
    path.join(root, 'apps/worker'),
    'worker',
  );
  await waitFor(`${WEB}/api/health`, 120_000);
  return { fixture };
}

/** Stops only the processes this test started (by PID, including their children). */
export async function stopStack(fixture?: { server: import('node:http').Server }) {
  fixture?.server.close();
  for (const c of children) {
    if (c.pid) {
      try {
        execSync(`taskkill /F /T /PID ${c.pid}`, { stdio: 'ignore' });
      } catch {
        try {
          process.kill(-c.pid);
        } catch {
          /* already gone */
        }
      }
    }
  }
  await sleep(1500);
  if (storage) rmSync(storage, { recursive: true, force: true });
}

export async function fixtureControl(what: 'fix-broken-link' | 'add-broken-image' | 'reset') {
  await fetch(`${FIXTURE}/__fixture/${what}`);
}
