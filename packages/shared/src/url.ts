export type NormalizeResult =
  { ok: true; url: string; host: string } | { ok: false; error: string };

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Validates and normalizes a target URL: http/https only, valid hostname,
 * lowercase host, no trailing slash on bare origins, fragment removed.
 * (SSRF/IP-range checks happen in the worker SafetyGuard, after DNS resolution.)
 */
export function normalizeUrl(input: string): NormalizeResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'Enter a URL.' };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: 'That is not a valid URL. Include http:// or https://.' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'Only http and https URLs are supported.' };
  }
  if (u.username || u.password)
    return { ok: false, error: 'URLs with credentials are not allowed.' };
  const host = u.hostname.toLowerCase();
  const isIp = IPV4_RE.test(host) || host.startsWith('[');
  if (!isIp && host !== 'localhost' && !HOSTNAME_RE.test(host)) {
    return { ok: false, error: 'That hostname is not valid.' };
  }
  u.hash = '';
  u.hostname = host;
  let out = u.toString();
  if (u.pathname === '/' && !u.search) out = out.replace(/\/$/, '');
  return { ok: true, url: out, host };
}
