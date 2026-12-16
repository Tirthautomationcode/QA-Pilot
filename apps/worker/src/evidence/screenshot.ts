import { randomUUID } from 'node:crypto';
import type { Page } from 'playwright';
import { prisma, toJson } from '@qa-pilot/db';
import type { StorageProvider } from './storage';

const HIGHLIGHT_ID = '__qa_pilot_highlight';

export interface ScreenshotOptions {
  /** CSS selector of the problem element; drawn with a red box. */
  selector?: string;
  fullPage?: boolean;
  label?: string;
  bugId?: string;
}

/**
 * Captures a screenshot (optionally with a red highlight box around an element),
 * stores it, and records an Artifact row. Returns the artifact id and storage key.
 */
export async function captureScreenshot(
  page: Page,
  storage: StorageProvider,
  runId: string,
  opts: ScreenshotOptions = {},
): Promise<{ artifactId: string; key: string; highlighted: boolean }> {
  let highlighted = false;
  if (opts.selector) {
    highlighted = await page
      .evaluate(
        ({ selector, id }) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          const box = document.createElement('div');
          box.id = id;
          box.style.cssText = `position:fixed;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:3px solid #e11d48;box-sizing:border-box;pointer-events:none;z-index:2147483647;`;
          document.documentElement.appendChild(box);
          return true;
        },
        { selector: opts.selector, id: HIGHLIGHT_ID },
      )
      .catch(() => false);
  }
  try {
    const data = await page.screenshot({
      fullPage: opts.fullPage ?? false,
      type: 'png',
      timeout: 15_000,
    });
    const key = `${runId}/screenshots/${randomUUID()}.png`;
    await storage.put(key, data);
    const artifact = await prisma.artifact.create({
      data: {
        runId,
        bugId: opts.bugId,
        type: 'screenshot',
        storageKey: key,
        meta: toJson({ url: page.url(), label: opts.label, selector: opts.selector, highlighted }),
      },
    });
    return { artifactId: artifact.id, key, highlighted };
  } finally {
    if (highlighted)
      await page
        .evaluate((id) => document.getElementById(id)?.remove(), HIGHLIGHT_ID)
        .catch(() => undefined);
  }
}
