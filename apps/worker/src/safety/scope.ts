import { getDomain } from 'tldts';

const stripWww = (h: string) => h.toLowerCase().replace(/^www\./, '');

/**
 * Crawl scope. Default: the same host (www and apex are treated as one).
 * With includeSubdomains: any host sharing the registrable domain.
 */
export function isInScope(url: string, rootUrl: string, includeSubdomains = false): boolean {
  let u: URL;
  let r: URL;
  try {
    u = new URL(url);
    r = new URL(rootUrl);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (stripWww(u.hostname) === stripWww(r.hostname)) return true;
  if (!includeSubdomains) return false;
  const a = getDomain(u.hostname);
  const b = getDomain(r.hostname);
  return !!a && a === b;
}
