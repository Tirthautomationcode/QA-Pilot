import type { Page } from 'playwright';

export interface PageSummary {
  title: string;
  text: string;
  structure: string;
  /** Selectors that exist in the page, so AI-given selectors can be checked against them. */
  selectors: string[];
}

/** Compact, bounded description of a page for the AI (text, structure, styles of the main elements). */
export function summarizePage(page: Page, withStyles: boolean): Promise<PageSummary> {
  return page.evaluate((styles) => {
    const w = window as unknown as {
      __qa: { selector(e: Element): string; visible(e: Element): boolean };
    };
    const clip = (s: string | null | undefined, n: number) =>
      (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectors: string[] = [];
    const lines: string[] = [];
    const els = Array.from(
      document.querySelectorAll(
        'h1,h2,h3,h4,nav,header,footer,main,a[href],button,img,form,input,select,textarea,[role]',
      ),
    ).filter((e) => w.__qa.visible(e));
    for (const e of els.slice(0, 90)) {
      const sel = w.__qa.selector(e);
      selectors.push(sel);
      const r = e.getBoundingClientRect();
      let line = `${sel} | ${e.tagName.toLowerCase()} | "${clip(e.textContent, 50)}" | ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
      if (e.tagName === 'A') line += ` | href=${clip(e.getAttribute('href'), 80)}`;
      if (e.tagName === 'IMG') line += ` | alt="${clip(e.getAttribute('alt'), 40)}"`;
      if (styles) {
        const c = getComputedStyle(e);
        line += ` | font ${c.fontSize} ${c.fontFamily.split(',')[0]} | color ${c.color} on ${c.backgroundColor}`;
      }
      lines.push(line);
    }
    return {
      title: document.title,
      text: clip(document.body?.innerText, 6000),
      structure: lines.join('\n'),
      selectors,
    };
  }, withStyles);
}
