import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from 'playwright';

const require = createRequire(import.meta.url);
let cached: string | undefined;

/** web-vitals (IIFE build) plus a long-task recorder, injected before any page script runs. */
export function perfInitScript(): string {
  cached ??= readFileSync(
    path.join(path.dirname(require.resolve('web-vitals')), 'web-vitals.iife.js'),
    'utf8',
  );
  return `${cached}
;(() => {
  window.__perf = { vitals: {}, longTasks: [] };
  const rec = (m) => { window.__perf.vitals[m.name] = m.value; };
  const o = { reportAllChanges: true };
  try { webVitals.onLCP(rec, o); webVitals.onCLS(rec, o); webVitals.onINP(rec, o); webVitals.onFCP(rec, o); webVitals.onTTFB(rec, o); } catch {}
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.longTasks.push(e.duration); })
      .observe({ type: 'longtask', buffered: true });
  } catch {}
})();`;
}

export interface ResourceInfo {
  url: string;
  type: string;
  decodedBytes: number;
  transferBytes: number;
  blocking: boolean;
}

export interface ImageInfo {
  src: string;
  natural: { w: number; h: number };
  displayedW: number;
}

export interface PageMeasure {
  vitals: Partial<Record<'LCP' | 'CLS' | 'INP' | 'FCP' | 'TTFB', number>>;
  longTasksMs: number[];
  resources: ResourceInfo[];
  images: ImageInfo[];
}

/** Presses Tab a few times (real key events, no clicks) so INP has an interaction to measure. */
export async function interactForInp(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab').catch(() => undefined);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(300);
}

export function collectMeasure(page: Page): Promise<PageMeasure> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __perf?: { vitals: Record<string, number>; longTasks: number[] };
    };
    const res = performance.getEntriesByType('resource') as (PerformanceResourceTiming & {
      renderBlockingStatus?: string;
    })[];
    return {
      vitals: w.__perf?.vitals ?? {},
      longTasksMs: w.__perf?.longTasks ?? [],
      resources: res.map((r) => ({
        url: r.name,
        type: r.initiatorType,
        decodedBytes: r.decodedBodySize,
        transferBytes: r.transferSize,
        blocking: r.renderBlockingStatus === 'blocking',
      })),
      images: Array.from(document.images)
        .filter((i) => i.complete && i.naturalWidth > 0)
        .map((i) => ({
          src: i.currentSrc,
          natural: { w: i.naturalWidth, h: i.naturalHeight },
          displayedW: Math.round(i.getBoundingClientRect().width),
        })),
    };
  });
}

/** Total time beyond 50 ms of every long task (the Total Blocking Time definition). */
export function blockingTime(longTasksMs: number[]): number {
  return Math.round(longTasksMs.reduce((s, d) => s + Math.max(0, d - 50), 0));
}
