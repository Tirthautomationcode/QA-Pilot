import type { ElementHandle } from 'playwright';

export interface ElementInfo {
  tag: string;
  type?: string;
  text: string;
  ariaLabel?: string;
  value?: string;
  title?: string;
  href?: string;
  /** Element is inside (or associated with) a <form>. */
  insideForm: boolean;
}

export type ClickVerdict = { safe: true } | { safe: false; reason: string };

// Word-boundary patterns, English plus a few common European languages.
const DANGEROUS_WORDS = [
  'submit',
  'send',
  'book',
  'book now',
  'booking',
  'reserve',
  'place order',
  'checkout',
  'check out',
  'pay',
  'payment',
  'buy',
  'buy now',
  'purchase',
  'register',
  'sign up',
  'signup',
  'subscribe',
  'delete',
  'remove',
  'cancel subscription',
  'confirm',
  'apply now',
  'donate',
  'logout',
  'log out',
  'sign out',
  'signout',
  'kaufen',
  'bestellen',
  'senden',
  'absenden',
  'löschen',
  'acheter',
  'commander',
  'envoyer',
  'supprimer',
  'comprar',
  'enviar',
  'pagar',
  'eliminar',
  'suscribirse',
];
const DANGEROUS_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${DANGEROUS_WORDS.map((w) => w.replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`,
  'iu',
);
const PAYMENT_URL_RE =
  /(checkout|\/pay(ment|ments)?(\/|$|\?)|billing|\/order(s)?\/(new|confirm|place)|paypal\.com|stripe\.com|\/donate)/i;
const BLOCKED_SCHEMES = ['mailto:', 'tel:', 'sms:', 'javascript:'];

/** Pure classifier: decides whether an element may be clicked on a production site. */
export function classifyElement(info: ElementInfo): ClickVerdict {
  const tag = info.tag.toLowerCase();
  const type = info.type?.toLowerCase();

  if (type === 'submit' || type === 'image')
    return { safe: false, reason: 'Element is a submit control' };
  if (
    tag === 'button' &&
    info.insideForm &&
    (type === undefined || type === '' || type === 'submit')
  )
    return { safe: false, reason: 'Button inside a form would submit it' };

  if (info.href) {
    const href = info.href.trim().toLowerCase();
    const scheme = BLOCKED_SCHEMES.find((s) => href.startsWith(s));
    if (scheme) return { safe: false, reason: `Link uses the ${scheme} scheme` };
    if (PAYMENT_URL_RE.test(href))
      return { safe: false, reason: 'Link points to a payment or checkout URL' };
  }

  for (const [label, value] of [
    ['text', info.text],
    ['aria-label', info.ariaLabel],
    ['value', info.value],
    ['title', info.title],
  ] as const) {
    const m = value ? DANGEROUS_RE.exec(value) : null;
    if (m)
      return {
        safe: false,
        reason: `Element ${label} matches restricted action "${m[1]?.toLowerCase()}"`,
      };
  }
  return { safe: true };
}

/** Reads the facts the classifier needs from a live element. */
export function describeElement(handle: ElementHandle): Promise<ElementInfo> {
  return handle.evaluate((el): ElementInfo => {
    const e = el as HTMLElement & {
      type?: string;
      value?: string;
      href?: string;
      form?: HTMLFormElement | null;
    };
    return {
      tag: e.tagName.toLowerCase(),
      type: e.getAttribute('type') ?? undefined,
      text: (e.innerText || e.textContent || '').trim().slice(0, 200),
      ariaLabel: e.getAttribute('aria-label') ?? undefined,
      value: e.getAttribute('value') ?? undefined,
      title: e.getAttribute('title') ?? undefined,
      href: e.getAttribute('href') ? (e as HTMLAnchorElement).href : undefined,
      insideForm: !!e.closest('form') || !!e.form || e.hasAttribute('form'),
    };
  });
}
