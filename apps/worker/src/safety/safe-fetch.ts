import type { SafetyGuard } from './guard';

/** fetch() that applies SSRF checks to every redirect hop. GET/HEAD only. */
export async function safeFetch(
  url: string,
  guard: SafetyGuard,
  init: { method?: 'GET' | 'HEAD'; userAgent: string; timeoutMs?: number; maxRedirects?: number },
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= (init.maxRedirects ?? 5); hop++) {
    await guard.assertPublicUrl(current);
    const res = await fetch(current, {
      method: init.method ?? 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': init.userAgent },
      signal: AbortSignal.timeout(init.timeoutMs ?? 10_000),
    });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects');
}
