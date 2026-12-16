import type { Page } from 'playwright';

export interface FocusStop {
  selector: string;
  label: string;
  top: number;
  left: number;
  /** Computed style changed or an outline / shadow appeared when focused. */
  indicator: boolean;
  isBody: boolean;
}

export interface KeyboardResult {
  stops: FocusStop[];
  focusableCount: number;
  firstIsSkipLink: boolean;
  beforeMain: number | null;
  stuckAt: FocusStop | null;
}

const SETUP = () => {
  const w = window as unknown as {
    __qa: { visible(e: Element): boolean };
    __snap: Map<Element, string>;
  };
  const key = (el: Element) => {
    const s = getComputedStyle(el);
    return [
      s.outlineStyle,
      s.outlineWidth,
      s.outlineColor,
      s.boxShadow,
      s.borderTopColor,
      s.backgroundColor,
      s.color,
      s.textDecorationLine,
    ].join('|');
  };
  const sel =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  const els = Array.from(document.querySelectorAll<HTMLElement>(sel)).filter(
    (e) => w.__qa.visible(e) && !(e as HTMLButtonElement).disabled,
  );
  w.__snap = new Map(els.map((e) => [e, key(e)]));
  const first = els[0];
  const main = document.querySelector('main, [role=main]');
  const beforeMain = main
    ? els.filter(
        (e) =>
          !main.contains(e) && main.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING,
      ).length
    : null;
  return {
    count: els.length,
    beforeMain,
    firstHref: first?.tagName === 'A' ? first.getAttribute('href') : null,
  };
};

const STOP = () => {
  const w = window as unknown as {
    __qa: { selector(e: Element): string; label(e: Element): string };
    __snap: Map<Element, string>;
  };
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement)
    return { selector: 'body', label: '', top: 0, left: 0, indicator: true, isBody: true };
  const s = getComputedStyle(el);
  const key = [
    s.outlineStyle,
    s.outlineWidth,
    s.outlineColor,
    s.boxShadow,
    s.borderTopColor,
    s.backgroundColor,
    s.color,
    s.textDecorationLine,
  ].join('|');
  const outlined = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
  const r = el.getBoundingClientRect();
  return {
    selector: w.__qa.selector(el),
    label: w.__qa.label(el),
    top: Math.round(r.top + scrollY),
    left: Math.round(r.left + scrollX),
    indicator: outlined || s.boxShadow !== 'none' || key !== w.__snap.get(el),
    isBody: false,
  };
};

/**
 * Presses Tab (never Enter, Space or click) through the page and records where focus goes.
 * Stops at the end of the tab order, or when focus is stuck on one element.
 */
export async function tabThrough(page: Page, maxStops: number): Promise<KeyboardResult> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const setup = await page.evaluate(SETUP);
  const stops: FocusStop[] = [];
  let stuckAt: FocusStop | null = null;
  let repeats = 0;
  const limit = Math.min(maxStops, setup.count + 3);
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(STOP);
    const prev = stops[stops.length - 1];
    if (stop.isBody) {
      if (stops.length > 0) break; // wrapped past the last element
      continue;
    }
    if (prev && prev.selector === stop.selector) {
      if (++repeats >= 2) {
        stuckAt = stop;
        break;
      }
    } else repeats = 0;
    stops.push(stop);
  }
  const firstIsSkipLink =
    !!setup.firstHref &&
    /^#.+/.test(setup.firstHref) &&
    (await page.evaluate(
      (h) => !!document.getElementById(decodeURIComponent(h.slice(1))),
      setup.firstHref,
    ));
  return {
    stops,
    focusableCount: setup.count,
    firstIsSkipLink,
    beforeMain: setup.beforeMain,
    stuckAt,
  };
}

/** Number of times focus jumps far back up the page (not counting the wrap at the end). */
export function backwardJumps(stops: { top: number }[], minJump = 200): number {
  let n = 0;
  for (let i = 1; i < stops.length; i++) if (stops[i]!.top < stops[i - 1]!.top - minJump) n++;
  return n;
}

/** Distinct stops with no visible focus indicator. */
export function missingIndicators(stops: FocusStop[]): FocusStop[] {
  const seen = new Set<string>();
  return stops.filter((s) => !s.indicator && !seen.has(s.selector) && seen.add(s.selector));
}
