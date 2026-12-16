import './env';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '@qa-pilot/db';
import { startFixture } from '../../../fixtures/test-site/server.mjs';
import { BrowserPool } from './browser/pool';
import { captureScreenshot } from './evidence/screenshot';
import { LocalStorageProvider } from './evidence/storage';
import { SafetyGuard } from './safety';

let fixture: { server: import('node:http').Server; url: string };
let runId: string;
beforeAll(async () => {
  fixture = (await startFixture(0)) as typeof fixture;
  runId = (
    await prisma.run.create({
      data: { targetUrl: fixture.url, normalizedDomain: '127.0.0.1', config: '{}' },
    })
  ).id;
});
afterAll(async () => {
  fixture.server.close();
  await prisma.run.delete({ where: { id: runId } });
});

describe('evidence capture', () => {
  it('stores a highlighted screenshot and an artifact row, and removes the overlay', async () => {
    const storage = new LocalStorageProvider(await mkdtemp(path.join(os.tmpdir(), 'qa-pilot-')));
    const guard = new SafetyGuard({ allowPrivateTargets: true });
    const pool = new BrowserPool(guard);
    try {
      const page = await (await pool.newContext('chromium')).newPage();
      await page.goto(fixture.url);
      const plain = await captureScreenshot(page, storage, runId, {});
      const shot = await captureScreenshot(page, storage, runId, { selector: '#dead-button' });
      expect(shot.highlighted).toBe(true);
      expect(await storage.exists(shot.key)).toBe(true);
      expect((await storage.get(shot.key)).equals(await storage.get(plain.key))).toBe(false);
      expect(await page.locator('#__qa_pilot_highlight').count()).toBe(0);
      expect(await prisma.artifact.count({ where: { runId, type: 'screenshot' } })).toBe(2);
      await expect(storage.get('../../etc/passwd')).rejects.toThrow('Invalid storage key');
    } finally {
      await pool.close();
    }
  });
});
