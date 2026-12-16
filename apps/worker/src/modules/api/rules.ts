import type { Severity } from '@qa-pilot/shared';

export type StatusClass = 'ok' | 'auth' | 'client-error' | 'server-error';

/** 401/403 mean "log in first", which is expected for a logged-out audit, not a bug. */
export function classifyStatus(status: number): StatusClass {
  if (status >= 500) return 'server-error';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 400) return 'client-error';
  return 'ok';
}

export function severityForFailure(cls: StatusClass | 'network'): Severity | null {
  if (cls === 'server-error' || cls === 'network') return 'Medium';
  if (cls === 'client-error') return 'Low';
  return null;
}

export function isJsonContentType(ct: string | undefined): boolean {
  return !!ct && /json/i.test(ct);
}

/** Should the body be validated as JSON? Declared JSON, or an undeclared body that looks like JSON. */
export function shouldValidateJson(ct: string | undefined, body: string): boolean {
  if (isJsonContentType(ct)) return true;
  if (ct && /html|xml|image|font|javascript|css/i.test(ct)) return false;
  return /^\s*[[{]/.test(body);
}

export function parseJson(
  body: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'invalid JSON' };
  }
}

/** Compact structural fingerprint of a JSON body: sorted top-level keys, or array/scalar. */
export function jsonShape(body: string): string {
  const p = parseJson(body);
  if (!p.ok) return 'invalid';
  const v = p.value;
  if (Array.isArray(v)) return 'array';
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().join(',')}}`;
  return typeof v;
}

/** Two GET responses for the same URL should agree on status and JSON structure. */
export function responsesConsistent(
  a: { status: number; body: string },
  b: { status: number; body: string },
): boolean {
  return a.status === b.status && (a.status >= 400 || jsonShape(a.body) === jsonShape(b.body));
}

export function isCorsMessage(text: string): boolean {
  return /(blocked by CORS policy|Access-Control-Allow-Origin|CORS (error|request did not succeed|header))/i.test(
    text,
  );
}

export function isMixedContentMessage(text: string): boolean {
  return /mixed content/i.test(text);
}

/** http: sub-request on an https: page. */
export function isMixedContent(pageUrl: string, requestUrl: string): boolean {
  try {
    return new URL(pageUrl).protocol === 'https:' && new URL(requestUrl).protocol === 'http:';
  } catch {
    return false;
  }
}

/** Resource failures are reported from the network log, so the console duplicate is dropped. */
export function isIgnorableConsole(text: string): boolean {
  return /^Failed to load resource/i.test(text) || /favicon\.ico/i.test(text);
}

/** Message with volatile parts (numbers, URLs, hashes) removed, for stable fingerprints. */
export function normalizeMessage(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<id>')
    .replace(/\d+/g, '#')
    .slice(0, 100)
    .trim();
}

export function pathKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}
