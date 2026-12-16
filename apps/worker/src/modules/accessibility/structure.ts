import type { Page } from 'playwright';

export interface Heading {
  level: number;
  text: string;
  selector: string;
}

export function collectHeadings(page: Page): Promise<Heading[]> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __qa: { visible(e: Element): boolean; selector(e: Element): string };
    };
    return Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]'))
      .filter((h) => w.__qa.visible(h))
      .slice(0, 200)
      .map((h) => ({
        level: Number(h.tagName[1]) || Number(h.getAttribute('aria-level')) || 2,
        text: (h.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
        selector: w.__qa.selector(h),
      }));
  });
}

export interface HeadingIssues {
  noH1: boolean;
  multipleH1: boolean;
  skips: { from: Heading; to: Heading }[];
}

/** Heading outline problems: no h1, several h1, or a level skipped on the way down (h2 → h4). */
export function headingIssues(headings: Heading[]): HeadingIssues {
  const h1 = headings.filter((h) => h.level === 1);
  const skips: HeadingIssues['skips'] = [];
  for (let i = 1; i < headings.length; i++) {
    const a = headings[i - 1]!;
    const b = headings[i]!;
    if (b.level > a.level + 1) skips.push({ from: a, to: b });
  }
  return { noH1: headings.length > 0 && h1.length === 0, multipleH1: h1.length > 1, skips };
}

/** Infinite animations still running while the user asked for reduced motion. */
export async function runningAnimationsUnderReducedMotion(page: Page): Promise<string[]> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(250);
  const found = await page.evaluate(() => {
    const w = window as unknown as {
      __qa: { visible(e: Element): boolean; selector(e: Element): string };
    };
    const out = new Set<string>();
    for (const a of document.getAnimations()) {
      const el = (a.effect as KeyframeEffect | null)?.target;
      if (!el || a.playState !== 'running' || !w.__qa.visible(el)) continue;
      if (a.effect?.getComputedTiming().iterations === Infinity) out.add(w.__qa.selector(el));
    }
    return Array.from(out).slice(0, 8);
  });
  await page.emulateMedia({ reducedMotion: null });
  return found;
}

/** Doubles the root font size (what "text only" zoom does for rem/em-based sites). Returns the effect. */
export async function enlargeText(page: Page): Promise<{ before: number; after: number }> {
  const before = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  await page.addStyleTag({ content: 'html{font-size:200% !important}' });
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  return { before, after };
}
