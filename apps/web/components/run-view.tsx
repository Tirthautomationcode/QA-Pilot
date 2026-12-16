'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import { RUN_STEPS, stepIndexForProgress } from '@qa-pilot/shared';
import type { RunDto } from '@/lib/run-dto';

type LogLine = { id: number; timestamp: string; level: string; message: string };
type SitePage = {
  id: string;
  url: string;
  title: string | null;
  depth: number;
  statusCode: number | null;
  error: string | null;
};
type Shot = { id: string; url: string; label: string };
type Live = { status: string; progress: number; error: string | null };

const PROVIDER_LABEL: Record<string, string> = {
  'claude-cli': 'Claude (local Claude Code CLI)',
  'anthropic-api': 'Claude API',
  none: 'off (deterministic checks only)',
};

export function RunView({ initial }: { initial: RunDto }) {
  const [live, setLive] = useState<Live>({
    status: initial.status,
    progress: initial.progress,
    error: initial.error,
  });
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [counts, setCounts] = useState(initial.counts);
  const [provider, setProvider] = useState(initial.aiProvider);
  const [pages, setPages] = useState<SitePage[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [cancelling, setCancelling] = useState(false);
  const [offline, setOffline] = useState(false);
  const logEnd = useRef<HTMLDivElement>(null);
  const final = ['completed', 'failed', 'cancelled'].includes(live.status);

  useEffect(() => {
    const es = new EventSource(`/api/runs/${initial.id}/events`);
    es.addEventListener('log', (e) => {
      const line = JSON.parse((e as MessageEvent).data) as LogLine;
      setLogs((l) => (l.some((x) => x.id === line.id) ? l : [...l, line]));
    });
    es.addEventListener('run', (e) => setLive(JSON.parse((e as MessageEvent).data) as Live));
    es.onopen = () => setOffline(false);
    // EventSource reconnects by itself with Last-Event-ID; we only tell the user.
    es.onerror = () => setOffline(true);
    return () => es.close();
  }, [initial.id]);

  async function loadExtras() {
    const [p, a] = await Promise.all([
      fetch(`/api/runs/${initial.id}/pages`),
      fetch(`/api/runs/${initial.id}/artifacts`),
    ]);
    if (p.ok) setPages(((await p.json()) as { pages: SitePage[] }).pages);
    if (a.ok) setShots(((await a.json()) as { artifacts: Shot[] }).artifacts);
  }

  useEffect(() => {
    void loadExtras();
  }, [initial.id, live.status]);

  useEffect(() => {
    if (final) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/runs/${initial.id}`);
      if (r.ok) {
        const { run } = (await r.json()) as { run: RunDto };
        setCounts(run.counts);
        setProvider(run.aiProvider);
      }
      await loadExtras();
    }, 3000);
    return () => clearInterval(t);
  }, [initial.id, final]);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [logs]);

  async function cancel() {
    setCancelling(true);
    await fetch(`/api/runs/${initial.id}`, { method: 'DELETE' });
  }

  const current = stepIndexForProgress(live.progress, live.status);
  const stat = (label: string, value: number) => (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-xs text-slate-600">{label}</div>
    </div>
  );
  const findingTotal = Object.values(counts.findings).reduce((a, b) => a + b, 0);
  const bugTotal = Object.values(counts.bugs).reduce((a, b) => a + b, 0);

  return (
    <main id="main" className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Test run</h1>
          <p className="break-all text-slate-600">{initial.targetUrl}</p>
          <p className="text-xs text-slate-500">
            AI analysis: {PROVIDER_LABEL[provider ?? ''] ?? 'decided when the run starts'}
          </p>
          {initial.signedInAs && (
            <p className="text-xs text-slate-500">Signed-in testing as {initial.signedInAs}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span
            className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium capitalize"
            role="status"
          >
            {live.status}
          </span>
          {!final && (
            <button
              onClick={cancel}
              disabled={cancelling}
              className="rounded-md border border-red-700 px-3 py-1.5 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50"
            >
              {cancelling ? 'Cancelling…' : 'Cancel run'}
            </button>
          )}
          {live.status === 'completed' && (
            <Link
              href={`/runs/${initial.id}/report`}
              className="rounded-md bg-[#4338ca] px-3 py-1.5 text-sm font-medium text-[#ffffff]"
            >
              View Report
            </Link>
          )}
        </div>
      </div>

      <div>
        <div className="mb-1 flex justify-between text-sm">
          <span>Progress</span>
          <span>{live.progress}%</span>
        </div>
        <div
          className="h-2 rounded bg-slate-200"
          role="progressbar"
          aria-valuenow={live.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Run progress"
        >
          <div
            className="h-2 rounded bg-[#4338ca] transition-all"
            style={{ width: `${live.progress}%` }}
          />
        </div>
      </div>

      {live.error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {live.error}
        </p>
      )}

      {offline && !final && (
        <p
          role="status"
          className="rounded border border-amber-700 bg-amber-50 p-2 text-sm text-amber-900"
        >
          Live updates were interrupted. Trying to reconnect…
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {stat('Pages found', counts.pages)}
        {stat('Scenarios passed', counts.passed)}
        {stat('Scenarios failed', counts.failed)}
        {stat('Scenarios blocked', counts.blocked)}
        {stat('Confirmed bugs', bugTotal)}
        {stat('Observations', counts.observations)}
        {stat('Candidate findings', findingTotal)}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section aria-label="Steps">
          <h2 className="mb-2 font-medium">Steps</h2>
          <ol className="space-y-1.5 text-sm">
            {RUN_STEPS.map((s, i) => {
              const failed =
                (live.status === 'failed' || live.status === 'cancelled') && i === current;
              const done = i < current;
              return (
                <li key={s} className="flex items-center gap-2">
                  {failed ? (
                    <XCircle className="h-4 w-4 text-red-700" aria-hidden />
                  ) : done ? (
                    <CheckCircle2 className="h-4 w-4 text-green-700" aria-hidden />
                  ) : i === current && !final ? (
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-700" aria-hidden />
                  ) : (
                    <Circle className="h-4 w-4 text-slate-400" aria-hidden />
                  )}
                  <span>{s}</span>
                  <span className="sr-only">
                    {failed
                      ? 'stopped'
                      : done
                        ? 'done'
                        : i === current && !final
                          ? 'in progress'
                          : 'pending'}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
        <section aria-label="Activity log">
          <h2 className="mb-2 font-medium">Activity</h2>
          <div
            className="h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs"
            role="log"
            aria-live="polite"
            tabIndex={0}
          >
            {logs.length === 0 && <p className="text-slate-500">Waiting for events…</p>}
            {logs.map((l) => (
              <div
                key={l.id}
                className={
                  l.level === 'error' ? 'text-red-800' : l.level === 'warn' ? 'text-amber-800' : ''
                }
              >
                <span className="text-slate-500">
                  {new Date(l.timestamp).toLocaleTimeString()}{' '}
                </span>
                {l.message}
              </div>
            ))}
            <div ref={logEnd} />
          </div>
        </section>
      </div>
      <section aria-label="Screenshots">
        <h2 className="mb-2 font-medium">Latest screenshots</h2>
        {shots.length === 0 ? (
          <p className="text-sm text-slate-500">No screenshots yet.</p>
        ) : (
          <ul className="flex gap-3 overflow-x-auto">
            {shots.map((s) => (
              <li key={s.id}>
                <a href={s.url} target="_blank" rel="noopener">
                  <img
                    src={s.url}
                    alt={`Screenshot: ${s.label}`}
                    className="h-24 w-auto rounded border border-slate-200"
                  />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Site map">
        <h2 className="mb-2 font-medium">Site map ({pages.length} pages)</h2>
        {pages.length === 0 ? (
          <p className="text-sm text-slate-500">Pages appear here as they are discovered.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {pages.map((p) => {
              const bad = p.error !== null || (p.statusCode ?? 0) >= 400;
              return (
                <li
                  key={p.id}
                  style={{ paddingLeft: `${p.depth * 16}px` }}
                  className="flex flex-wrap items-baseline gap-2"
                >
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-medium ${bad ? 'bg-red-100 text-red-900' : 'bg-green-100 text-green-900'}`}
                  >
                    {p.error ? 'Error' : (p.statusCode ?? '—')}
                  </span>
                  <span className="break-all">{new URL(p.url).pathname}</span>
                  {p.title && <span className="text-slate-500">{p.title}</span>}
                  {p.error && <span className="text-red-800">{p.error}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
