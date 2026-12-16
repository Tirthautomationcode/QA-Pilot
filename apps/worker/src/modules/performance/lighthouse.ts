import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { USER_AGENT } from '../../browser/pool';
import { attachBrowserGuard, type BrowserGuard } from '../../safety/cdp-guard';
import type { SafetyGuard } from '../../safety';

const RUNNER = fileURLToPath(new URL('./lh-runner.mjs', import.meta.url));

/**
 * Lighthouse runs in a separate plain-Node process: it is a very large package, so importing it
 * into the worker (which runs under tsx) was slow and, in the dev stack, froze the event loop.
 */
function runInChildProcess(
  port: number,
  url: string,
  formFactor: FormFactor,
  onStart: (proc: ChildProcess) => void,
): Promise<LighthouseMetrics> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [RUNNER, String(port), url, formFactor, USER_AGENT], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d: Buffer) => (out += d));
    proc.stderr.on('data', (d: Buffer) => (err += d));
    proc.on('error', reject);
    proc.on('close', () => {
      const line = out.trim().split('\n').pop() ?? '';
      try {
        const r = JSON.parse(line) as { ok: boolean; error?: string; metrics?: LighthouseMetrics };
        if (r.ok && r.metrics) resolve(r.metrics);
        else reject(new Error(r.error ?? 'Lighthouse failed'));
      } catch {
        reject(new Error(err.trim().split('\n')[0] || 'Lighthouse produced no result'));
      }
    });
    onStart(proc);
  });
}

/** Hard ceiling for one Lighthouse run (including starting the browser). */
export const LIGHTHOUSE_TIMEOUT_MS = 150_000;

export type FormFactor = 'mobile' | 'desktop';

export interface LighthouseMetrics {
  score: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  fcpMs: number | null;
  ttfbMs: number | null;
  speedIndexMs: number | null;
}

/**
 * Chrome picks its own debugging port (--remote-debugging-port=0) and writes it to the profile's
 * DevToolsActivePort file, so there is no window in which another process can take the port.
 */
async function waitForBrowser(
  profile: string,
  child: ChildProcess,
): Promise<{ port: number; wsUrl: string }> {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error('Chromium exited before DevTools was ready');
    try {
      const [port, wsPath] = (
        await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')
      ).split('\n');
      if (port && wsPath) return { port: Number(port), wsUrl: `ws://127.0.0.1:${port}${wsPath}` };
    } catch {
      /* not written yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Chromium DevTools did not start');
}

/**
 * Runs Lighthouse (performance category) against `url` in a dedicated headless Chromium whose
 * every request goes through the SafetyGuard (see attachBrowserGuard). Returns null when
 * Lighthouse or the browser cannot run here; the caller reports that as "environment unavailable".
 */
export async function runLighthouse(
  url: string,
  formFactor: FormFactor,
  guard: SafetyGuard,
  timeoutMs = LIGHTHOUSE_TIMEOUT_MS,
): Promise<{ metrics: LighthouseMetrics; blockedRequests: number } | { error: string }> {
  let child: ChildProcess | undefined;
  let browserGuard: BrowserGuard | undefined;
  let lhProc: ChildProcess | undefined;
  let stage = 'preparing';
  let timer: NodeJS.Timeout | undefined;
  const profile = await mkdtemp(path.join(os.tmpdir(), 'qa-pilot-lh-'));

  const work = (async (): Promise<{ metrics: LighthouseMetrics; blockedRequests: number }> => {
    stage = 'starting Chromium';
    child = spawn(
      chromium.executablePath(),
      [
        '--headless=new',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    const { port, wsUrl } = await waitForBrowser(profile, child);
    stage = 'attaching the SafetyGuard';
    browserGuard = await attachBrowserGuard(wsUrl, guard);
    stage = 'running Lighthouse';
    const metrics = await runInChildProcess(port, url, formFactor, (p) => (lhProc = p));
    return { blockedRequests: browserGuard.stats.blocked, metrics };
  })();
  work.catch(() => undefined); // a late failure after the timeout must not become unhandled

  const timeout = new Promise<{ error: string }>((resolve) => {
    timer = setTimeout(
      () => resolve({ error: `timed out after ${Math.round(timeoutMs / 1000)}s while ${stage}` }),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([work, timeout]);
  } catch (err) {
    return {
      error: `${err instanceof Error ? (err.message.split('\n')[0] ?? 'failed') : 'failed'} (while ${stage})`,
    };
  } finally {
    clearTimeout(timer);
    browserGuard?.close();
    child?.kill();
    lhProc?.kill();
    await new Promise((r) => setTimeout(r, 300));
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
}
