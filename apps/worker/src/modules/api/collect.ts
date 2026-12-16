import type { Page, Request } from 'playwright';

export interface Entry {
  method: string;
  url: string;
  resourceType: string;
  status?: number;
  contentType?: string;
  durationMs?: number;
  sizeBytes?: number;
  body?: string;
  failed?: string;
  declaredBytes?: number;
}

export interface ConsoleLine {
  type: 'error' | 'warning';
  text: string;
  source?: string;
}

export interface Recording {
  entries: Entry[];
  console: ConsoleLine[];
  /** Uncaught exceptions and unhandled promise rejections. */
  pageErrors: string[];
  /** Resolves when every body read that was started has finished. */
  settled(): Promise<void>;
}

const MAX_BODY = 2 * 1024 * 1024;
const MAX_ENTRIES = 600;

/** Passively records network and console traffic of a page. Nothing is replayed or modified. */
export function record(page: Page): Recording {
  const entries: Entry[] = [];
  const byRequest = new Map<Request, Entry>();
  const started = new Map<Request, number>();
  const pending: Promise<void>[] = [];
  const rec: Recording = {
    entries,
    console: [],
    pageErrors: [],
    settled: async () => void (await Promise.all(pending)),
  };

  page.on('request', (r) => {
    if (entries.length >= MAX_ENTRIES) return;
    const e: Entry = { method: r.method(), url: r.url(), resourceType: r.resourceType() };
    entries.push(e);
    byRequest.set(r, e);
    started.set(r, Date.now());
  });
  page.on('response', (resp) => {
    const e = byRequest.get(resp.request());
    if (!e) return;
    e.status = resp.status();
    e.contentType = resp.headers()['content-type'];
    e.declaredBytes = Number(resp.headers()['content-length']) || undefined;
  });
  page.on('requestfinished', (r) => {
    const e = byRequest.get(r);
    if (!e) return;
    const t = r.timing();
    e.durationMs =
      t.responseEnd >= 0 ? Math.round(t.responseEnd) : Date.now() - (started.get(r) ?? 0);
    pending.push(
      (async () => {
        const sizes = await r.sizes().catch(() => undefined);
        e.sizeBytes = sizes?.responseBodySize || e.declaredBytes;
        const fetchLike = e.resourceType === 'xhr' || e.resourceType === 'fetch';
        if (fetchLike && (e.sizeBytes ?? 0) <= MAX_BODY) {
          const resp = await r.response();
          e.body = (await resp?.text().catch(() => undefined)) ?? undefined;
          e.sizeBytes ||= e.body ? Buffer.byteLength(e.body) : undefined;
        }
      })(),
    );
  });
  page.on('requestfailed', (r) => {
    const e = byRequest.get(r);
    if (e) e.failed = r.failure()?.errorText ?? 'failed';
  });
  page.on('console', (m) => {
    const type = m.type();
    if (type !== 'error' && type !== 'warning') return;
    const loc = m.location();
    rec.console.push({
      type: type === 'error' ? 'error' : 'warning',
      text: m.text().slice(0, 300),
      source: loc.url ? `${loc.url}:${loc.lineNumber}` : undefined,
    });
  });
  page.on('pageerror', (err) => rec.pageErrors.push(String(err.message ?? err).slice(0, 300)));
  return rec;
}
