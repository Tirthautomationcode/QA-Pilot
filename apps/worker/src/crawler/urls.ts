const SKIP_EXT =
  /\.(jpe?g|png|gif|webp|svg|ico|avif|bmp|pdf|zip|gz|tar|rar|7z|mp3|mp4|webm|mov|avi|woff2?|ttf|eot|css|js|json|xml|txt|docx?|xlsx?|pptx?|dmg|exe|apk)$/i;

/** Canonical form used for de-duplication while crawling. Returns null for non-crawlable URLs. */
export function normalizeCrawlUrl(href: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(href, base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  if (SKIP_EXT.test(u.pathname)) return null;
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
  return u.toString();
}

/** Extracts <loc> URLs from a sitemap or sitemap index. */
export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const isIndex = /<sitemapindex/i.test(xml);
  const locs = [
    ...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi),
  ].map((m) => m[1] ?? '');
  return isIndex ? { urls: [], sitemaps: locs } : { urls: locs, sitemaps: [] };
}
