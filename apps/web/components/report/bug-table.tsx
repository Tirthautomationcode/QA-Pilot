'use client';
import { useMemo, useState } from 'react';
import { BUG_COLUMNS, SEVERITIES, SEVERITY_ORDER } from '@qa-pilot/shared';
import type { ReportBug } from '@qa-pilot/report';
import { BugDrawer } from './bug-drawer';
import { SeverityBadge } from './severity-badge';

type SortKey = 'id' | 'url' | 'category' | 'severity' | 'issueTitle';

const uniq = (xs: string[]) => [...new Set(xs)].sort();
const path = (u: string) => {
  try {
    const p = new URL(u);
    return p.pathname + p.search || '/';
  } catch {
    return u;
  }
};

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <label className="flex flex-col text-xs font-medium text-slate-700">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-sm font-normal"
      >
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Sortable, filterable table with the exact 12 report columns; a row opens the details drawer. */
export function BugTable({
  bugs,
  empty,
  showWhy,
}: {
  bugs: ReportBug[];
  empty: string;
  showWhy?: boolean;
}) {
  const [sev, setSev] = useState('');
  const [cat, setCat] = useState('');
  const [page, setPage] = useState('');
  const [browser, setBrowser] = useState('');
  const [vp, setVp] = useState('');
  const [reg, setReg] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'id', dir: 1 });
  const [open, setOpen] = useState<ReportBug | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = bugs.filter(
      (b) =>
        (!sev || b.severity === sev) &&
        (!cat || b.category === cat) &&
        (!page || b.affectedPages.includes(page) || b.url === page) &&
        (!browser || b.browsers.includes(browser)) &&
        (!vp || b.affectedViewports.includes(vp)) &&
        (!reg || b.regressionStatus === reg) &&
        (!needle ||
          [b.id, b.url, b.issueTitle, b.currentBehavior, b.sectionComponent, b.recommendation].some(
            (t) => t.toLowerCase().includes(needle),
          )),
    );
    return list.sort((a, b) => {
      const k = sort.key;
      const cmp =
        k === 'severity'
          ? SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
          : a[k].localeCompare(b[k]);
      return (cmp || a.id.localeCompare(b.id)) * sort.dir;
    });
  }, [bugs, sev, cat, page, browser, vp, reg, q, sort]);

  if (bugs.length === 0)
    return (
      <p className="rounded border border-dashed border-slate-300 p-6 text-slate-600">{empty}</p>
    );

  const th = (label: string, key?: SortKey) => (
    <th
      scope="col"
      aria-sort={
        key && sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined
      }
      className="whitespace-nowrap border-b border-slate-300 bg-slate-50 px-2 py-2 text-left text-xs font-semibold"
    >
      {key ? (
        <button
          type="button"
          onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}
          className="font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          {label}
          {sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
        </button>
      ) : (
        label
      )}
    </th>
  );
  const sortable: Record<string, SortKey | undefined> = {
    ID: 'id',
    URL: 'url',
    'Issue Title': 'issueTitle',
    Category: 'category',
    Severity: 'severity',
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-xs font-medium text-slate-700">
          Search
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Title, page, text…"
            className="mt-0.5 w-56 rounded border border-slate-300 px-2 py-1 text-sm font-normal"
          />
        </label>
        <Filter label="Severity" value={sev} onChange={setSev} options={[...SEVERITIES]} />
        <Filter
          label="Category"
          value={cat}
          onChange={setCat}
          options={uniq(bugs.map((b) => b.category))}
        />
        <Filter
          label="Page"
          value={page}
          onChange={setPage}
          options={uniq(bugs.flatMap((b) => [b.url, ...b.affectedPages]))}
        />
        <Filter
          label="Browser"
          value={browser}
          onChange={setBrowser}
          options={uniq(bugs.flatMap((b) => b.browsers))}
        />
        <Filter
          label="Viewport"
          value={vp}
          onChange={setVp}
          options={uniq(bugs.flatMap((b) => b.affectedViewports))}
        />
        {bugs.some((b) => b.regressionStatus) && (
          <label className="flex flex-col text-xs font-medium text-slate-700">
            Since last run
            <select
              value={reg}
              onChange={(e) => setReg(e.target.value)}
              className="mt-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-sm font-normal"
            >
              <option value="">All</option>
              <option value="new">New</option>
              <option value="still_open">Still open</option>
            </select>
          </label>
        )}
        <p className="ml-auto text-sm text-slate-600" role="status">
          {rows.length} of {bugs.length}
        </p>
      </div>
      <div className="overflow-x-auto rounded border border-slate-200">
        <table className="min-w-[1400px] text-sm">
          <caption className="sr-only">Bug list. Select a row to open its details.</caption>
          <thead>
            <tr>
              {BUG_COLUMNS.map((c) => (
                <FragmentTh key={c}>{th(c, sortable[c])}</FragmentTh>
              ))}
              {showWhy && th('Why not confirmed')}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr
                key={b.id + b.url}
                className="cursor-pointer border-b border-slate-200 align-top hover:bg-indigo-50/50"
              >
                <td className="px-2 py-2 font-mono text-xs">
                  <button
                    type="button"
                    onClick={() => setOpen(b)}
                    className="font-semibold text-indigo-800 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
                    aria-label={`Open details for ${b.id}: ${b.issueTitle}`}
                  >
                    {b.id}
                  </button>
                  {b.regressionStatus && (
                    <span className="mt-1 block text-[10px] font-semibold uppercase text-slate-600">
                      {b.regressionStatus === 'new' ? 'New' : 'Still open'}
                    </span>
                  )}
                </td>
                <td className="min-w-[200px] max-w-[260px] break-all px-2 py-2 text-xs">
                  {path(b.url)}
                </td>
                <td className="px-2 py-2">{b.pageScreen}</td>
                <td className="max-w-[180px] px-2 py-2">{b.sectionComponent}</td>
                <td className="min-w-[180px] px-2 py-2 font-medium">{b.issueTitle}</td>
                <td className="min-w-[240px] px-2 py-2">{b.currentBehavior}</td>
                <td className="min-w-[200px] px-2 py-2">{b.uxImpact}</td>
                <td className="min-w-[200px] px-2 py-2">{b.recommendation}</td>
                <td className="px-2 py-2">{b.category}</td>
                <td className="px-2 py-2">
                  <SeverityBadge severity={b.severity} />
                </td>
                <td className="min-w-[160px] px-2 py-2 text-xs">{b.deviceScreenSize}</td>
                <td className="px-2 py-2 text-xs">
                  {b.attachments.length === 0
                    ? '—'
                    : b.attachments.map((a, i) => (
                        <a
                          key={a}
                          href={a}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block min-h-6 py-1 text-indigo-800 underline"
                        >
                          Screenshot {i + 1}
                        </a>
                      ))}
                </td>
                {showWhy && <td className="min-w-[200px] px-2 py-2 text-xs">{b.reason}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-slate-600">No rows match these filters.</p>}
      </div>
      {open && <BugDrawer bug={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FragmentTh({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
