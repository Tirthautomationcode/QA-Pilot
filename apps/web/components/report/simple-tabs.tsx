import type { ReactNode } from 'react';
import { SEVERITIES } from '@qa-pilot/shared';
import type { ReportData } from '@qa-pilot/report';
import { SeverityBadge } from './severity-badge';

const Table = ({
  caption,
  heads,
  children,
}: {
  caption: string;
  heads: string[];
  children: ReactNode;
}) => (
  <div className="overflow-x-auto rounded border border-slate-200">
    <table className="w-full text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead className="bg-slate-50">
        <tr>
          {heads.map((h) => (
            <th
              key={h}
              scope="col"
              className="border-b border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);
const Td = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <td className={`border-b border-slate-200 px-3 py-2 align-top ${className}`}>{children}</td>
);
const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded border border-dashed border-slate-300 p-6 text-slate-600">{children}</p>
);

const Card = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="rounded-lg border border-slate-200 p-3">
    <div className="text-2xl font-semibold">{value}</div>
    <div className="text-xs text-slate-600">{label}</div>
  </div>
);

export function SummaryTab({ r }: { r: ReportData }) {
  const s = r.stats;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-6 rounded-xl bg-[#0f172a] p-5 text-[#ffffff]">
        <div>
          <div className="text-5xl font-bold">
            {r.quality.score}
            <span className="text-xl font-normal text-[#cbd5e1]"> / 100</span>
          </div>
          <div className="text-sm text-[#cbd5e1]">Quality score</div>
        </div>
        <div className="rounded-lg bg-[#f8fafc] px-4 py-2 text-center text-[#0f172a]">
          <div className="text-3xl font-bold">{r.quality.grade}</div>
          <div className="text-xs">Grade</div>
        </div>
        <div className="min-w-[16rem] flex-1 space-y-2">
          <p>{r.summary.text.summary}</p>
          <p className="text-[#e2e8f0]">{r.summary.text.assessment}</p>
          <p className="text-xs text-[#a8b3c4]">
            {r.summary.source === 'ai'
              ? 'Assessment written by Claude from the run results.'
              : 'Assessment generated from the run numbers (AI was off or unavailable).'}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <Card label="Pages inspected" value={s.pages} />
        <Card label="Scenarios executed" value={s.scenarios} />
        <Card label="Passed" value={s.passed} />
        <Card label="Failed" value={s.failed} />
        <Card label="Blocked" value={s.blocked} />
        <Card label="Confirmed bugs" value={s.confirmedBugs} />
        <Card label="Observations" value={s.observations} />
      </div>
      <section aria-labelledby="sev-h">
        <h3 id="sev-h" className="mb-2 font-medium">
          Confirmed bugs by severity
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SEVERITIES.map((k) => (
            <div key={k} className="rounded-lg border border-slate-200 p-3">
              <SeverityBadge severity={k} />
              <div className="mt-1 text-2xl font-semibold">{s.bugsBySeverity[k]}</div>
            </div>
          ))}
        </div>
      </section>
      <RegressionSection r={r} />
      <section aria-labelledby="area-h">
        <h3 id="area-h" className="mb-2 font-medium">
          Quality by area
        </h3>
        <Table
          caption="Quality score per area"
          heads={['Area', 'Score', 'Grade', 'Confirmed bugs']}
        >
          {r.quality.areas.map((a) => (
            <tr key={a.area}>
              <Td>{a.area}</Td>
              <Td>{a.score}</Td>
              <Td>{a.grade}</Td>
              <Td>{a.bugs}</Td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}

function RegressionSection({ r }: { r: ReportData }) {
  const g = r.regression;
  return (
    <section aria-labelledby="reg-h">
      <h3 id="reg-h" className="mb-2 font-medium">
        Compared with the previous run
        {g?.baselineAt ? ` (${new Date(g.baselineAt).toLocaleDateString()})` : ''}
      </h3>
      {!g ? (
        <p className="text-sm text-slate-600">
          No earlier run of this site to compare with. Run the test again later to see what is new,
          still open or fixed.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3 sm:max-w-md">
            <Card label="New" value={g.newCount} />
            <Card label="Still open" value={g.stillOpenCount} />
            <Card label="Fixed" value={g.fixed.length} />
          </div>
          {g.fixed.length > 0 && (
            <div>
              <p className="text-sm font-medium">Fixed since the previous run</p>
              <ul className="mt-1 space-y-1 text-sm">
                {g.fixed.map((b) => (
                  <li key={b.id + b.url}>
                    <SeverityBadge severity={b.severity} /> {b.issueTitle}{' '}
                    <span className="text-xs text-slate-600">({b.url})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {g.notRechecked.length > 0 && (
            <p className="text-sm text-slate-600">
              {g.notRechecked.length} earlier bug(s) could not be re-checked in this run (a
              different mode, testing type or page), so they are not counted as fixed.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function CoverageTab({ r }: { r: ReportData }) {
  return (
    <Table
      caption="Testing coverage per testing type"
      heads={['Testing type', 'Scenarios', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Notes']}
    >
      {r.coverage.map((c) => (
        <tr key={c.type}>
          <Td className="font-medium">{c.name}</Td>
          <Td>{c.scenarios}</Td>
          <Td>{c.passed}</Td>
          <Td>{c.failed}</Td>
          <Td>{c.blocked}</Td>
          <Td>{c.skipped}</Td>
          <Td className="text-slate-700">{c.notes}</Td>
        </tr>
      ))}
    </Table>
  );
}

export function CriticalTab({ r }: { r: ReportData }) {
  if (!r.critical.length)
    return <Empty>No confirmed bugs, so there is nothing to fix first.</Empty>;
  return (
    <Table
      caption="Top issues to fix first"
      heads={['#', 'ID', 'Severity', 'Issue', 'Page', 'Pages affected', 'Why it matters']}
    >
      {r.critical.map((c, i) => (
        <tr key={c.id}>
          <Td>{i + 1}</Td>
          <Td className="font-mono text-xs">{c.id}</Td>
          <Td>
            <SeverityBadge severity={c.severity} />
          </Td>
          <Td className="font-medium">{c.title}</Td>
          <Td className="break-all text-xs">{c.url}</Td>
          <Td>{c.affectedPages}</Td>
          <Td>{c.why}</Td>
        </tr>
      ))}
    </Table>
  );
}

export function RecommendationsTab({ r }: { r: ReportData }) {
  const groups = r.recommendations.filter((g) => g.items.length);
  if (!groups.length) return <Empty>Nothing to recommend: no confirmed bugs were found.</Empty>;
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.area} aria-labelledby={`rec-${g.area}`}>
          <h3 id={`rec-${g.area}`} className="mb-1 font-medium">
            {g.area}
          </h3>
          <ul className="space-y-1.5">
            {g.items.map((i) => (
              <li key={i.text} className="flex flex-wrap items-baseline gap-2 text-sm">
                <SeverityBadge severity={i.severity} />
                <span>{i.text}</span>
                <span className="text-xs text-slate-600">({i.bugIds.join(', ')})</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function BlockedTab({ r }: { r: ReportData }) {
  if (!r.blocked.length) return <Empty>No scenario was blocked in this run.</Empty>;
  return (
    <Table caption="Blocked scenarios" heads={['Testing type', 'Scenario', 'Reason', 'Page']}>
      {r.blocked.map((b, i) => (
        <tr key={i}>
          <Td>{b.type}</Td>
          <Td>{b.name}</Td>
          <Td className="font-medium">{b.reason}</Td>
          <Td className="break-all text-xs">{b.url ?? '—'}</Td>
        </tr>
      ))}
    </Table>
  );
}

export function SiteMapTab({ r }: { r: ReportData }) {
  if (!r.siteMap.length) return <Empty>No pages were discovered.</Empty>;
  return (
    <Table caption="Discovered pages" heads={['Page', 'Title', 'Status']}>
      {r.siteMap.map((p) => {
        const bad = !!p.error || (p.statusCode ?? 200) >= 400;
        return (
          <tr key={p.url}>
            <Td className="break-all text-xs">
              <span style={{ paddingLeft: `${p.depth * 14}px` }}>{p.url}</span>
            </Td>
            <Td>{p.title ?? '—'}</Td>
            <Td className={bad ? 'font-semibold text-red-800' : ''}>
              {p.error ? `Error: ${p.error}` : (p.statusCode ?? '—')}
              {bad ? ' (problem)' : ''}
            </Td>
          </tr>
        );
      })}
    </Table>
  );
}
