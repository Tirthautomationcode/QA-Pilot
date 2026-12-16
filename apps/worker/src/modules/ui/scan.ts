import type { Page } from 'playwright';
import type { Box, LayoutMetrics } from '../layout-rules';

export interface ElementRef {
  selector: string;
  label: string;
}

export interface StyleGroup {
  /** e.g. "button.btn", "h2" */
  group: string;
  items: (ElementRef & { props: Record<string, string> })[];
}

export interface LayoutScan {
  metrics: LayoutMetrics;
  /** Root-cause elements that stick out past the right edge of the viewport. */
  offscreen: (ElementRef & { right: number })[];
  interactive: (ElementRef & Box)[];
  clipped: (ElementRef & { axis: 'x' | 'y'; visible: number; total: number })[];
  brokenImages: (ElementRef & { src: string; large: boolean })[];
  distortedImages: (ElementRef & {
    natural: { w: number; h: number };
    rendered: { w: number; h: number };
  })[];
  failedFonts: string[];
  styleGroups: StyleGroup[];
  fontSizes: string[];
  fontFamilies: string[];
  /** Interactive elements below the WCAG minimum, excluding inline links inside running text. */
  smallTargets: (ElementRef & { w: number; h: number })[];
  bodyFontPx: number | null;
}

/** Scrolls through the page once so lazy images and fonts load, then returns to the top. */
export async function settle(page: Page): Promise<void> {
  await page
    .evaluate(async () => {
      const step = Math.max(window.innerHeight - 100, 300);
      const max = Math.min(document.documentElement.scrollHeight, 20_000);
      for (let y = 0; y < max; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
      await document.fonts?.ready;
    })
    .catch(() => undefined);
  await page.waitForTimeout(150);
}

/** One DOM pass that collects everything the UI and Responsive modules judge. Pure reading, no clicks. */
export function scanLayout(page: Page): Promise<LayoutScan> {
  return page.evaluate(() => {
    const qa = (
      window as unknown as {
        __qa: {
          visible(e: Element): boolean;
          selector(e: Element): string;
          label(e: Element): string;
        };
      }
    ).__qa;
    const ref = (el: Element) => ({ selector: qa.selector(el), label: qa.label(el) });
    const all = Array.from(document.body?.querySelectorAll('*') ?? []).slice(0, 3000);
    const vw = document.documentElement.clientWidth;
    const css = new Map<Element, CSSStyleDeclaration>();
    const style = (el: Element) => {
      let s = css.get(el);
      if (!s) {
        s = getComputedStyle(el);
        css.set(el, s);
      }
      return s;
    };
    const skipTag = new Set([
      'SCRIPT',
      'STYLE',
      'META',
      'LINK',
      'NOSCRIPT',
      'TEMPLATE',
      'HEAD',
      'BR',
    ]);
    const visibleEls = all.filter((e) => !skipTag.has(e.tagName) && qa.visible(e));

    // --- horizontal overflow: root causes only, ignoring content that scrolls/clips inside a container
    const clipsX = (e: Element) =>
      ['auto', 'scroll', 'hidden', 'clip'].includes(style(e).overflowX);
    const sticksOut = new Set<Element>();
    for (const el of visibleEls) {
      const r = el.getBoundingClientRect();
      if (r.right <= vw + 1 || style(el).position === 'fixed') continue;
      let p = el.parentElement;
      let contained = false;
      while (p && p !== document.body && p !== document.documentElement) {
        if (clipsX(p)) {
          contained = true;
          break;
        }
        p = p.parentElement;
      }
      if (!contained) sticksOut.add(el);
    }
    const offscreen = Array.from(sticksOut)
      .filter((e) => !e.parentElement || !sticksOut.has(e.parentElement))
      .map((e) => ({ ...ref(e), right: Math.round(e.getBoundingClientRect().right) }))
      .sort((a, b) => b.right - a.right)
      .slice(0, 5);

    // --- clickable elements and their boxes
    const interactiveEls = visibleEls
      .filter((e) =>
        e.matches(
          'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link]',
        ),
      )
      .slice(0, 150);
    const interactive = interactiveEls.map((e) => {
      const r = e.getBoundingClientRect();
      return { ...ref(e), x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
    });

    // --- clipped text
    const SKIP_CLIP = /slider|carousel|swiper|marquee|ticker|scroll/i;
    const clipped: LayoutScan['clipped'] = [];
    for (const el of visibleEls) {
      const s = style(el);
      if (clipped.length >= 8) break;
      if (!el.textContent || el.textContent.trim().length < 2) continue;
      if (el.closest('[class*=slider],[class*=carousel],[class*=swiper],[class*=marquee]'))
        continue;
      if (SKIP_CLIP.test(el.className?.toString() ?? '')) continue;
      const hiddenX = ['hidden', 'clip'].includes(s.overflowX);
      const hiddenY = ['hidden', 'clip'].includes(s.overflowY);
      const clamp =
        (s.webkitLineClamp !== 'none' && s.webkitLineClamp !== '') || s.display === '-webkit-box';
      if (
        hiddenX &&
        s.textOverflow !== 'ellipsis' &&
        el.clientWidth > 0 &&
        el.scrollWidth > el.clientWidth + 2
      )
        clipped.push({ ...ref(el), axis: 'x', visible: el.clientWidth, total: el.scrollWidth });
      else if (hiddenY && !clamp && el.clientHeight > 10 && el.scrollHeight > el.clientHeight + 4)
        clipped.push({ ...ref(el), axis: 'y', visible: el.clientHeight, total: el.scrollHeight });
    }

    // --- images
    const brokenImages: LayoutScan['brokenImages'] = [];
    const distortedImages: LayoutScan['distortedImages'] = [];
    for (const img of Array.from(document.images)) {
      if (!img.currentSrc && !img.getAttribute('src')) continue;
      const shown = style(img).display !== 'none' && style(img).visibility !== 'hidden';
      if (!shown) continue;
      const r = img.getBoundingClientRect();
      if (img.complete && img.naturalWidth === 0) {
        brokenImages.push({
          ...ref(img),
          label: img.alt || img.getAttribute('src') || '',
          src: img.currentSrc || img.getAttribute('src') || '',
          large: r.width >= vw * 0.4 && r.top < window.innerHeight * 1.5,
        });
      } else if (img.complete && img.naturalWidth > 0 && style(img).objectFit === 'fill') {
        distortedImages.push({
          ...ref(img),
          natural: { w: img.naturalWidth, h: img.naturalHeight },
          rendered: { w: Math.round(r.width), h: Math.round(r.height) },
        });
      }
    }

    // --- fonts that failed to load
    const failedFonts: string[] = [];
    document.fonts?.forEach((f) => {
      if (f.status === 'error') failedFonts.push(f.family.replace(/["']/g, ''));
    });

    // --- style consistency groups: same tag + same class list
    const props = (e: Element) => {
      const s = style(e);
      return {
        'font size': s.fontSize,
        'font weight': s.fontWeight,
        'border radius': s.borderTopLeftRadius,
        padding: s.padding,
      };
    };
    const groups = new Map<string, LayoutScan['styleGroups'][number]>();
    const groupable = visibleEls.filter((e) =>
      e.matches(
        'button, input[type=submit], input[type=button], [role=button], h1, h2, h3, h4, [class*=card]',
      ),
    );
    for (const el of groupable.slice(0, 400)) {
      const cls = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).sort().join('.');
      const tag = el.tagName.toLowerCase();
      const key = cls ? `${tag}.${cls}` : tag;
      let g = groups.get(key);
      if (!g) {
        g = { group: key, items: [] };
        groups.set(key, g);
      }
      g.items.push({ ...ref(el), props: props(el) });
    }

    // --- typography
    const sizes = new Set<string>();
    const families = new Set<string>();
    for (const el of visibleEls) {
      const hasText = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0,
      );
      if (!hasText) continue;
      const s = style(el);
      sizes.add(s.fontSize);
      families.add((s.fontFamily.split(',')[0] ?? '').replace(/["']/g, '').trim().toLowerCase());
    }

    // --- tap targets (not inline links inside a sentence)
    const smallTargets: LayoutScan['smallTargets'] = [];
    for (const el of interactiveEls) {
      if (smallTargets.length >= 8) break;
      const r = el.getBoundingClientRect();
      if (r.width >= 24 && r.height >= 24) continue;
      if (
        el instanceof HTMLInputElement &&
        ['checkbox', 'radio'].includes(el.type) &&
        el.labels?.length
      )
        continue;
      const inText =
        el.tagName === 'A' &&
        style(el).display === 'inline' &&
        Array.from(el.parentElement?.childNodes ?? []).some(
          (n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 12,
        );
      if (inText) continue;
      smallTargets.push({ ...ref(el), w: Math.round(r.width), h: Math.round(r.height) });
    }

    // --- body text size
    const p = visibleEls.find((e) => e.tagName === 'P' && (e.textContent ?? '').trim().length > 40);
    const bodyFontPx = p ? parseFloat(style(p).fontSize) : null;

    const heights = document.documentElement;
    return {
      metrics: {
        docHeight: Math.round(heights.scrollHeight),
        docWidth: Math.round(heights.scrollWidth),
        clientWidth: vw,
        visibleIds: visibleEls
          .filter((e) => e.id)
          .map((e) => e.id)
          .slice(0, 300),
        headings: visibleEls
          .filter((e) => /^H[1-3]$/.test(e.tagName))
          .map((e) => (e.textContent ?? '').trim().slice(0, 60))
          .slice(0, 30),
      },
      offscreen,
      interactive,
      clipped,
      brokenImages: brokenImages.slice(0, 8),
      distortedImages: distortedImages.slice(0, 8),
      failedFonts,
      styleGroups: Array.from(groups.values()).filter((g) => g.items.length >= 4),
      fontSizes: Array.from(sizes),
      fontFamilies: Array.from(families),
      smallTargets,
      bodyFontPx,
    };
  });
}
