'use client';
import { Download } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import type { ReportData } from '@qa-pilot/report';
import { BugTable } from './bug-table';
import {
  BlockedTab,
  CoverageTab,
  CriticalTab,
  RecommendationsTab,
  SiteMapTab,
  SummaryTab,
} from './simple-tabs';

const TABS = [
  ['summary', 'Executive Summary'],
  ['bugs', 'Bug Report'],
  ['observations', 'Observations & Suggestions'],
  ['coverage', 'Testing Coverage'],
  ['critical', 'Critical Findings'],
  ['recommendations', 'Recommendations'],
  ['blocked', 'Pending / Blocked'],
  ['sitemap', 'Site Map'],
] as const;
type TabId = (typeof TABS)[number][0];

export function ReportView({ report: r }: { report: ReportData }) {
  const [tab, setTab] = useState<TabId>('summary');
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const counts: Partial<Record<TabId, number>> = {
    bugs: r.bugs.length,
    observations: r.observations.length,
    blocked: r.blocked.length,
  };

  function onKey(e: KeyboardEvent, i: number) {
    const next =
      e.key === 'ArrowRight'
        ? i + 1
        : e.key === 'ArrowLeft'
          ? i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    const id = TABS[(next + TABS.length) % TABS.length]![0];
    setTab(id);
    refs.current[id]?.focus();
  }

  const exportLink = (fmt: string, label: string) => (
    <a
      href={`/api/runs/${r.run.id}/export/${fmt}`}
      download
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      {label}
    </a>
  );

  return (
    <main id="main" className="mx-auto max-w-[1500px] space-y-5 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">QA report</h1>
          <p className="break-all text-slate-600">{r.run.targetUrl}</p>
          <p className="text-xs text-slate-500">
            {new Date(r.run.finishedAt ?? r.run.createdAt).toLocaleString()} · {r.run.mode} mode
            {r.run.durationSeconds !== null
              ? ` · ${Math.floor(r.run.durationSeconds / 60)}m ${r.run.durationSeconds % 60}s`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Export">
          {exportLink('pdf', 'PDF')}
          {exportLink('xlsx', 'Excel')}
          {exportLink('csv', 'CSV (bugs)')}
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Report sections"
        className="flex flex-wrap gap-1 border-b border-slate-300"
      >
        {TABS.map(([id, label], i) => (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el;
            }}
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`-mb-px rounded-t border border-b-0 px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${tab === id ? 'border-slate-300 bg-white text-indigo-800' : 'border-transparent text-slate-700 hover:bg-slate-50'}`}
          >
            {label}
            {counts[id] !== undefined && (
              <span className="ml-1.5 rounded-full bg-slate-200 px-1.5 text-xs">{counts[id]}</span>
            )}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} tabIndex={0}>
        {tab === 'summary' && <SummaryTab r={r} />}
        {tab === 'bugs' && <BugTable bugs={r.bugs} empty="No confirmed bugs were found." />}
        {tab === 'observations' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              These are not confirmed defects: intermittent issues, low-confidence AI findings, and
              improvement ideas.
            </p>
            <BugTable bugs={r.observations} empty="No observations or suggestions." showWhy />
          </div>
        )}
        {tab === 'coverage' && <CoverageTab r={r} />}
        {tab === 'critical' && <CriticalTab r={r} />}
        {tab === 'recommendations' && <RecommendationsTab r={r} />}
        {tab === 'blocked' && <BlockedTab r={r} />}
        {tab === 'sitemap' && <SiteMapTab r={r} />}
      </div>

      <footer className="border-t border-slate-200 pt-4 text-xs text-slate-600">
        <p>{r.quality.formula}</p>
        <p className="mt-1">
          AI analysis:{' '}
          {!r.run.aiProvider || r.run.aiProvider === 'none'
            ? 'off'
            : `${r.run.aiProvider} (prompt version ${r.run.promptVersion ?? 'n/a'})`}
          . {r.run.signedInAs ? `Tested while signed in as ${r.run.signedInAs}. ` : ''}Only
          confirmed bugs count towards the score.
        </p>
      </footer>
    </main>
  );
}
