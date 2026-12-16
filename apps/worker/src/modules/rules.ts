import type { Severity } from '@qa-pilot/shared';

/** Severity for a page that did not load properly (spec §7.3). */
export function severityForPageStatus(opts: {
  status: number | null;
  error: string | null;
  isHome: boolean;
  isKey: boolean;
}): Severity {
  const down = opts.error !== null || opts.status === null || opts.status >= 500;
  if (opts.isHome && (down || opts.status !== null)) return 'Critical';
  if (opts.status !== null && opts.status >= 500) return opts.isKey ? 'Critical' : 'High';
  if (opts.error !== null || opts.status === null) return opts.isKey ? 'High' : 'Medium';
  return opts.isKey ? 'High' : 'Medium'; // 4xx
}

const SOFT_404_RE =
  /(page\s+(was\s+)?not\s+found|404|(does(n'?t| not)\s+exist)|nothing\s+(was\s+)?found|no longer available|couldn'?t find (that|this) page)/i;

/** A 200 response whose title or main heading says "not found". */
export function looksLikeSoft404(title: string | null, h1: string | null): boolean {
  return [title, h1].some((t) => !!t && SOFT_404_RE.test(t));
}

export type LinkVerdict = 'ok' | 'broken' | 'unverifiable';

/** Status codes that mean "the site refuses bots / rate limits us", not "link is broken". */
export function classifyLinkStatus(status: number): LinkVerdict {
  if (status < 400) return 'ok';
  if ([401, 403, 405, 406, 429, 451, 999].includes(status)) return 'unverifiable';
  return 'broken';
}

/** Raw HTML contains the probe exactly as sent => it was reflected without escaping. */
export function isReflectedUnescaped(html: string, probe: string): boolean {
  return html.includes(probe);
}

const GENERIC_ERROR_RE =
  /(Traceback \(most recent call last\)|SQLSTATE\[|Fatal error:|Uncaught (Exception|Error)|Stack trace:|at [\w$.]+ \([^)]*\.(js|ts|php|java):\d+|ORA-\d{5}|You have an error in your SQL syntax)/i;
/** Raw server errors / stack traces leaking into page output. */
export function looksLikeServerErrorLeak(text: string): boolean {
  return GENERIC_ERROR_RE.test(text);
}

const IGNORED_CLICK_LABEL_RE =
  /\b(copy|print|share|download|like|play|pause|mute|unmute|cookie|accept|reject|decline|dismiss|close)\b/i;
/** Elements whose click legitimately has no visible effect (spec §7.4 expected-behavior filter). */
export function isExpectedNoOpLabel(label: string): boolean {
  return IGNORED_CLICK_LABEL_RE.test(label);
}

export function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || '/';
  } catch {
    return url;
  }
}

export function osLabel(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : 'Linux';
}
