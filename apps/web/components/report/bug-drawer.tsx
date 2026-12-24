'use client';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReportBug } from '@qa-pilot/report';
import { SeverityBadge } from './severity-badge';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm">{children}</dd>
    </div>
  );
}

const json = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v, null, 2));

/** Side drawer with the full details of one bug, plus a screenshot lightbox. */
export function BugDrawer({ bug, onClose }: { bug: ReportBug; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (zoom) setZoom(null);
      else onClose();
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      opener?.focus();
    };
  }, [onClose, zoom]);

  const extra = [
    ['Console messages', json(bug.consoleLogs)],
    ['Network entry', json(bug.networkEntries)],
    ['Metrics', json(bug.metrics)],
  ] as const;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        className="glass-strong h-full w-full max-w-xl overflow-y-auto rounded-l-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-slate-600">
              {bug.id} · {bug.category} · {bug.testingType}
            </p>
            <h2 id="drawer-title" className="text-lg font-semibold">
              {bug.issueTitle}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <SeverityBadge severity={bug.severity} />
              <span className="text-xs text-slate-600">
                {bug.status === 'confirmed'
                  ? 'Confirmed'
                  : bug.status === 'intermittent'
                    ? 'Intermittent'
                    : 'Observation'}
              </span>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="rounded p-1 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {bug.attachments.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {bug.attachments.map((a, i) => (
              <button
                key={a}
                type="button"
                onClick={() => setZoom(a)}
                className="rounded border border-slate-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                <img
                  src={a}
                  alt={`Screenshot ${i + 1} for ${bug.id}, problem area outlined in red. Click to enlarge.`}
                  className="h-28 w-auto rounded"
                />
              </button>
            ))}
          </div>
        )}

        <dl className="space-y-3">
          <Field label="Page">{bug.url}</Field>
          <Field label="Section / component">
            {bug.sectionComponent}
            {bug.selector ? `\nSelector: ${bug.selector}` : ''}
          </Field>
          <Field label="Current behavior">{bug.currentBehavior}</Field>
          <Field label="Expected behavior">{bug.expectedBehavior}</Field>
          <Field label="UX impact">{bug.uxImpact}</Field>
          <Field label="Recommendation">{bug.recommendation}</Field>
          <Field label="Steps to reproduce">
            <ol className="list-decimal pl-5">
              {bug.stepsToReproduce.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </Field>
          <Field label="Device / screen size">{bug.deviceScreenSize}</Field>
          <Field label="Affected">
            {bug.affectedPages.length} page(s)
            {bug.affectedViewports.length ? `, viewports ${bug.affectedViewports.join(', ')}` : ''}
            {bug.affectedPages.length > 1 && (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {bug.affectedPages.slice(0, 20).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </Field>
          <Field label="How it was verified">
            {bug.reason || '—'}
            {`\nSource: ${bug.source}${bug.source !== 'deterministic' ? `, confidence ${bug.confidence.toFixed(2)}` : ''} · re-run ${bug.reproducedCount}×`}
            {bug.wcagCriterion ? `\nWCAG: ${bug.wcagCriterion}` : ''}
          </Field>
          {extra.map(([label, v]) =>
            v ? (
              <Field key={label} label={label}>
                <pre className="max-h-48 overflow-auto rounded bg-slate-100 p-2 text-xs">{v}</pre>
              </Field>
            ) : null,
          )}
        </dl>
      </aside>

      {zoom && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Screenshot"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setZoom(null);
          }}
        >
          <img
            src={zoom}
            alt={`Full screenshot for ${bug.id}`}
            className="max-h-full max-w-full rounded bg-white"
          />
          <button
            type="button"
            className="absolute right-4 top-4 rounded bg-white px-3 py-1 text-sm font-medium"
            onClick={() => setZoom(null)}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}
