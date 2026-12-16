/**
 * Small helper library injected into every page (see BrowserPool). Page-side code reaches it
 * through `window.__qa`; keep it dependency-free and defensive (it runs on arbitrary sites).
 */
export const PAGE_HELPERS_SCRIPT = `(() => {
  // The worker runs under tsx, which wraps named inner functions in __name(...). Functions passed to
  // page.evaluate are serialized without that helper, so provide a no-op version inside every page.
  if (typeof window.__name !== 'function') window.__name = (fn) => fn;
  if (window.__qa) return;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0;
  };
  const unique = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  const selector = (el) => {
    if (el.id) { const s = '#' + CSS.escape(el.id); if (unique(s)) return s; }
    const parts = [];
    let e = el;
    while (e && e.nodeType === 1 && e !== document.documentElement) {
      let p = e.tagName.toLowerCase();
      if (e.id) { const s = '#' + CSS.escape(e.id); if (unique(s)) { parts.unshift(s); break; } }
      const sibs = e.parentElement ? Array.from(e.parentElement.children).filter((c) => c.tagName === e.tagName) : [];
      if (sibs.length > 1) p += ':nth-of-type(' + (sibs.indexOf(e) + 1) + ')';
      parts.unshift(p);
      e = e.parentElement;
    }
    return parts.join(' > ');
  };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || el.getAttribute('alt') || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
  // Cheap "did the DOM change" signature: classes, inline styles, ARIA/open state and visible-element count.
  const signature = () => {
    let h = 0, vis = 0;
    const els = document.body ? document.body.querySelectorAll('*') : [];
    const n = Math.min(els.length, 4000);
    for (let i = 0; i < n; i++) {
      const el = els[i];
      const s = (el.className && el.className.baseVal === undefined ? el.className : '') + '|' + (el.getAttribute('style') || '') + '|' + (el.getAttribute('aria-expanded') || '') + (el.getAttribute('aria-hidden') || '') + (el.hasAttribute('hidden') ? 'h' : '') + (el.hasAttribute('open') ? 'o' : '');
      for (let j = 0; j < s.length; j++) h = (h * 31 + s.charCodeAt(j)) | 0;
      if (i < 1500 && visible(el)) vis++;
    }
    return [document.body ? document.body.innerHTML.length : 0, els.length, vis, h, document.title].join(':');
  };
  window.__qa = { visible, selector, label, signature };
})();`;

export interface QaPageHelpers {
  visible(el: Element): boolean;
  selector(el: Element): string;
  label(el: Element): string;
  signature(): string;
}
export interface QaWindow extends Window {
  __qa: QaPageHelpers;
}
