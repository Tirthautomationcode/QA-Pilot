import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright';

/**
 * Viewport screenshot saved as a quality-60 JPEG (much smaller than a PNG) for the AI to read.
 * `release()` deletes the temp folder; always call it.
 */
export async function aiScreenshot(
  page: Page,
): Promise<{ path: string; release(): Promise<void> }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'qa-pilot-shot-'));
  const file = path.join(dir, 'page.jpg');
  await page.screenshot({ path: file, type: 'jpeg', quality: 60, scale: 'css' });
  return { path: file, release: () => rm(dir, { recursive: true, force: true }) };
}
