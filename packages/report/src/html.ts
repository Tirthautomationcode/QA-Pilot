import { BUG_COLUMNS, SEVERITIES } from '@qa-pilot/shared';
import { absoluteLink, bugColumns } from './cells';
import type { ReportBug, ReportData } from './types';

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nl = (s: string) => esc(s).replace(/\n/g, '<br>');

const SEV_COLOR: Record<string, string> = {
  Critical: '#b91c1c',
  High: '#c2410c',
  Medium: '#a16207',
  Low: '#1d4ed8',
};
const sev = (s: string) =>
  `<span class="sev" style="--c:${SEV_COLOR[s] ?? '#334155'}">${esc(s)}</span>`;

const CSS = `
@page { margin: 14mm 12mm 16mm; }
* { box-sizing: border-box; }
body { font: 9.5pt/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; margin: 0; }
h1 { font-size: 26pt; margin: 0 0 4pt; } h2 { font-size: 15pt; margin: 22pt 0 8pt; border-bottom: 2px solid #1e293b; padding-bottom: 3pt; break-after: avoid; }
h3 { font-size: 11pt; margin: 12pt 0 4pt; }
.cover { min-height: 170mm; display: flex; flex-direction: column; justify-content: center; }
.brand { color: #4f46e5; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; font-size: 10pt; }
.muted { color: #475569; } .small { font-size: 8pt; }
.score { display: inline-block; margin: 16pt 0; padding: 14pt 26pt; border-radius: 10pt; background: #0f172a; color: #fff; }
.score b { font-size: 40pt; } .score span { font-size: 18pt; margin-left: 8pt; }
.cards { display: flex; flex-wrap: wrap; gap: 6pt; margin: 8pt 0; }
.card { border: 1px solid #cbd5e1; border-radius: 6pt; padding: 6pt 10pt; min-width: 88pt; }
.card b { display: block; font-size: 16pt; }
table { width: 100%; border-collapse: collapse; margin: 6pt 0; }
th { background: #1e293b; color: #fff; text-align: left; font-size: 8pt; padding: 4pt; }
td { border: 1px solid #cbd5e1; padding: 4pt; vertical-align: top; font-size: 8pt; word-break: break-word; }
tr { break-inside: avoid; }
.sev { display: inline-block; border: 1.5px solid var(--c); color: var(--c); border-radius: 4pt; padding: 0 4pt; font-weight: 700; font-size: 8pt; }
.shot { max-width: 100%; max-height: 150pt; border: 1px solid #94a3b8; margin-top: 3pt; display: block; }
.bugs td.nw { white-space: nowrap; }
.bugs td.shots { background: #f8fafc; }
ul { margin: 3pt 0 3pt 14pt; padding: 0; }
.pagebreak { break-before: page; }
`;

const table = (heads: string[], rows: string[][], cls = '') =>
  `<table class="${cls}"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.join('')}</tr>`)
    .join('')}</tbody></table>`;
const td = (s: unknown) => `<td>${nl(String(s ?? ''))}</td>`;
const raw = (html: string) => `<td>${html}</td>`;

function bugTable(bugs: ReportBug[], images: Map<string, string>, baseUrl: string): string {
  if (!bugs.length) return '<p class="muted">None.</p>';
  const rows: string[][] = [];
  for (const b of bugs) {
    const cols = bugColumns(b, baseUrl);
    const cells = cols.map((c, i) =>
      i === 9
        ? `<td class="nw">${sev(b.severity)}</td>`
        : i === 0 || i === 8
          ? `<td class="nw">${esc(c)}</td>`
          : i === 11
            ? raw(
                b.attachments.length
                  ? b.attachments
                      .map((a) => `<a href="${esc(absoluteLink(a, baseUrl))}">screenshot</a>`)
                      .join('<br>')
                  : '—',
              )
            : td(c),
    );
    rows.push(cells);
    const imgs = b.attachments
      .map((a) => images.get(a.split('/').pop() ?? ''))
      .filter((x): x is string => !!x);
    if (imgs.length)
      rows.push([
        `<td class="shots" colspan="12">${imgs.map((d) => `<img class="shot" alt="Screenshot for ${esc(b.id)}" src="${d}">`).join('')}</td>`,
      ]);
  }
  return table([...BUG_COLUMNS], rows, 'bugs');
}

function regressionHtml(r: ReportData): string {
  const g = r.regression;
  if (!g)
    return '<h3>Compared with the previous run</h3><p class="muted">No earlier run of this site to compare with.</p>';
  const date = g.baselineAt ? new Date(g.baselineAt).toLocaleDateString('en-GB') : 'earlier';
  const list = (title: string, bugs: ReportBug[]) =>
    bugs.length
      ? `<p><b>${esc(title)}</b></p><ul>${bugs.map((b) => `<li>${sev(b.severity)} ${esc(b.issueTitle)} <span class="muted small">(${esc(b.url)})</span></li>`).join('')}</ul>`
      : '';
  return `<h3>Compared with the previous run (${esc(date)})</h3><div class="cards">${[
    ['New', g.newCount],
    ['Still open', g.stillOpenCount],
    ['Fixed', g.fixed.length],
  ]
    .map(([l, v]) => `<div class="card"><b>${v}</b>${l}</div>`)
    .join(
      '',
    )}</div>${list('Fixed since the previous run', g.fixed)}${list('Not re-checked in this run (other mode, testing type or page)', g.notRechecked)}`;
}

/** A self-contained, print-ready HTML report. All dynamic text is escaped. */
export function reportToHtml(r: ReportData, images: Map<string, string>, baseUrl: string): string {
  const s = r.stats;
  const date = new Date(r.run.finishedAt ?? r.run.createdAt).toLocaleString('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
  });
  const ai =
    !r.run.aiProvider || r.run.aiProvider === 'none'
      ? 'AI analysis was off for this run.'
      : `AI analysis: ${r.run.aiProvider}, prompt version ${r.run.promptVersion ?? 'n/a'}.`;
  const access = r.run.signedInAs ? ` Tested while signed in as ${r.run.signedInAs}.` : '';
  const body = `
<section class="cover">
  <div class="brand">QA Pilot · Website QA report</div>
  <h1>${esc(r.run.targetUrl)}</h1>
  <p class="muted">Tested ${esc(date)} · ${esc(r.run.mode)} mode · ${esc(r.run.browsers.join(', '))} · ${r.run.viewports.length} viewport(s), ${Math.min(...r.run.viewports)}–${Math.max(...r.run.viewports)}px</p>
  <div><div class="score"><b>${r.quality.score}</b> / 100 <span>Grade ${esc(r.quality.grade)}</span></div></div>
  <p>${esc(r.summary.text.summary)}</p><p>${esc(r.summary.text.assessment)}</p>
</section>
<section class="pagebreak"><h2>1. Executive Summary</h2>
  <div class="cards">${[
    ['Pages inspected', s.pages],
    ['Scenarios', s.scenarios],
    ['Passed', s.passed],
    ['Failed', s.failed],
    ['Blocked', s.blocked],
    ['Confirmed bugs', s.confirmedBugs],
    ['Observations', s.observations],
  ]
    .map(([l, v]) => `<div class="card"><b>${v}</b>${l}</div>`)
    .join('')}</div>
  <h3>Confirmed bugs by severity</h3>
  <div class="cards">${SEVERITIES.map((k) => `<div class="card">${sev(k)}<b>${s.bugsBySeverity[k]}</b></div>`).join('')}</div>
  ${regressionHtml(r)}
  <h3>Quality by area</h3>
  ${table(
    ['Area', 'Score', 'Grade', 'Confirmed bugs'],
    r.quality.areas.map((a) => [td(a.area), td(a.score), td(a.grade), td(a.bugs)]),
  )}
</section>
<section class="pagebreak"><h2>2. Bug Report</h2>${bugTable(r.bugs, images, baseUrl)}</section>
<section class="pagebreak"><h2>3. Observations &amp; Suggestions</h2>
  <p class="muted small">Not confirmed defects: intermittent issues, low-confidence AI findings and improvement ideas.</p>
  ${
    r.observations.length
      ? table(
          ['ID', 'Page', 'Title', 'Severity', 'Why it is not a confirmed bug'],
          r.observations.map((o) => [
            td(o.id),
            td(o.url),
            td(o.issueTitle),
            raw(sev(o.severity)),
            td(o.reason),
          ]),
        )
      : '<p class="muted">None.</p>'
  }
</section>
<section><h2>4. Testing Coverage</h2>
  ${table(
    ['Testing type', 'Scenarios', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Notes'],
    r.coverage.map((c) => [
      td(c.name),
      td(c.scenarios),
      td(c.passed),
      td(c.failed),
      td(c.blocked),
      td(c.skipped),
      td(c.notes),
    ]),
  )}
</section>
<section><h2>5. Critical Findings</h2>
  ${
    r.critical.length
      ? table(
          ['#', 'ID', 'Severity', 'Issue', 'Page', 'Why it matters'],
          r.critical.map((c, i) => [
            td(i + 1),
            td(c.id),
            raw(sev(c.severity)),
            td(c.title),
            td(c.url),
            td(c.why),
          ]),
        )
      : '<p class="muted">No confirmed bugs.</p>'
  }
</section>
<section><h2>6. Recommendations</h2>
  ${
    r.recommendations
      .filter((g) => g.items.length)
      .map(
        (g) =>
          `<h3>${esc(g.area)}</h3><ul>${g.items.map((i) => `<li>${sev(i.severity)} ${esc(i.text)} <span class="muted small">(${esc(i.bugIds.join(', '))})</span></li>`).join('')}</ul>`,
      )
      .join('') || '<p class="muted">Nothing to recommend.</p>'
  }
</section>
<section><h2>7. Pending / Blocked Scenarios</h2>
  ${
    r.blocked.length
      ? table(
          ['Testing type', 'Scenario', 'Reason', 'Page'],
          r.blocked.map((b) => [td(b.type), td(b.name), td(b.reason), td(b.url ?? '')]),
        )
      : '<p class="muted">No scenario was blocked.</p>'
  }
</section>
<section><h2>8. Site Map</h2>
  ${table(
    ['Page', 'Title', 'Status'],
    r.siteMap.map((p) => [
      raw(`<span style="padding-left:${p.depth * 10}pt">${esc(p.url)}</span>`),
      td(p.title ?? ''),
      td(p.error ? `Error: ${p.error}` : (p.statusCode ?? '')),
    ]),
  )}
</section>
<section><h2>About this report</h2>
  <p class="small">${esc(r.quality.formula)}</p>
  <p class="small">${esc(ai + access)} Generated ${esc(new Date(r.generatedAt).toISOString())} by QA Pilot. Only confirmed bugs count towards the score; observations are listed separately.</p>
</section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>QA report – ${esc(r.run.targetUrl)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}
