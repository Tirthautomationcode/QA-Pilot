import ExcelJS from 'exceljs';
import { BUG_COLUMNS } from '@qa-pilot/shared';
import { absoluteLink, bugColumns, safeCell } from './cells';
import type { ReportBug, ReportData } from './types';

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } } as const;
const SEV_FILL: Record<string, string> = {
  Critical: 'FFFECACA',
  High: 'FFFED7AA',
  Medium: 'FFFDE68A',
  Low: 'FFBFDBFE',
};

function sheet(wb: ExcelJS.Workbook, name: string, headers: string[], widths: number[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = headers.map((h, i) => ({ header: h, width: widths[i] ?? 20 }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = HEADER_FILL;
  head.alignment = { vertical: 'middle', wrapText: true };
  return ws;
}

const addRows = (ws: ExcelJS.Worksheet, rows: (string | number)[][]) => {
  for (const r of rows) ws.addRow(r.map((c) => (typeof c === 'string' ? safeCell(c) : c)));
  ws.eachRow((row) => row.eachCell((c) => (c.alignment = { vertical: 'top', wrapText: true })));
};

function bugSheet(
  wb: ExcelJS.Workbook,
  name: string,
  bugs: ReportBug[],
  baseUrl: string,
  exact: boolean,
) {
  const headers = exact
    ? [...BUG_COLUMNS]
    : [...BUG_COLUMNS, 'Status', 'Why', 'Confidence', 'Source'];
  const ws = sheet(
    wb,
    name,
    headers,
    [10, 34, 22, 28, 34, 48, 40, 40, 14, 11, 30, 44, 14, 40, 11, 14],
  );
  for (const b of bugs) {
    const extra = exact ? [] : [b.status, b.reason, b.confidence, b.source];
    const row = ws.addRow([...bugColumns(b, baseUrl).map(safeCell), ...extra]);
    row.alignment = { vertical: 'top', wrapText: true };
    const sev = row.getCell(10);
    sev.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: SEV_FILL[b.severity] ?? 'FFFFFFFF' },
    };
    const first = b.attachments[0];
    if (first) {
      // Cell 12 keeps every link as text; the first one is also clickable.
      const link = absoluteLink(first, baseUrl);
      row.getCell(12).value = { text: bugColumns(b, baseUrl)[11] ?? link, hyperlink: link };
    }
  }
  if (bugs.length) ws.autoFilter = { from: 'A1', to: { row: 1, column: headers.length } };
  return ws;
}

/** One sheet per deliverable; "Bug Report" has exactly the 12 columns (spec §4.3). */
export async function reportToXlsx(r: ReportData, baseUrl: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'QA Pilot';
  wb.created = new Date(r.generatedAt);

  const sum = sheet(wb, 'Executive Summary', ['Item', 'Value'], [32, 100]);
  addRows(sum, [
    ['Site', r.run.targetUrl],
    ['Tested', r.run.finishedAt ?? r.run.createdAt],
    ['Quality score', `${r.quality.score} / 100 (grade ${r.quality.grade})`],
    ...r.quality.areas.map((a): string[] => [
      `  ${a.area}`,
      `${a.score} (${a.grade}), ${a.bugs} bug(s)`,
    ]),
    ['Pages inspected', r.stats.pages],
    ['Scenarios executed', r.stats.scenarios],
    ['Passed / Failed / Blocked', `${r.stats.passed} / ${r.stats.failed} / ${r.stats.blocked}`],
    [
      'Confirmed bugs',
      `${r.stats.confirmedBugs} (Critical ${r.stats.bugsBySeverity.Critical}, High ${r.stats.bugsBySeverity.High}, Medium ${r.stats.bugsBySeverity.Medium}, Low ${r.stats.bugsBySeverity.Low})`,
    ],
    ['Observations', r.stats.observations],
    ['Summary', r.summary.text.summary],
    ['Assessment', r.summary.text.assessment],
    [
      'AI analysis',
      r.run.aiProvider === 'none' || !r.run.aiProvider
        ? 'Off'
        : `${r.run.aiProvider} (prompts ${r.run.promptVersion})`,
    ],
    ['How the score is calculated', r.quality.formula],
  ]);

  bugSheet(wb, 'Bug Report', r.bugs, baseUrl, true);
  bugSheet(wb, 'Observations', r.observations, baseUrl, false);
  if (r.regression) {
    const reg = r.regression;
    addRows(
      sheet(wb, 'Regression', ['Status', 'ID', 'Issue', 'Page', 'Severity'], [16, 20, 56, 44, 11]),
      [
        ...r.bugs
          .filter((b) => b.regressionStatus)
          .map((b) => [
            b.regressionStatus === 'new' ? 'New' : 'Still open',
            b.id,
            b.issueTitle,
            b.url,
            b.severity,
          ]),
        ...reg.fixed.map((b) => [
          'Fixed',
          `${b.id} (earlier run)`,
          b.issueTitle,
          b.url,
          b.severity,
        ]),
        ...reg.notRechecked.map((b) => [
          'Not re-checked',
          `${b.id} (earlier run)`,
          b.issueTitle,
          b.url,
          b.severity,
        ]),
      ],
    );
  }

  addRows(
    sheet(
      wb,
      'Testing Coverage',
      ['Testing type', 'Scenarios', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Notes'],
      [30, 11, 9, 9, 9, 9, 90],
    ),
    r.coverage.map((c) => [c.name, c.scenarios, c.passed, c.failed, c.blocked, c.skipped, c.notes]),
  );
  addRows(
    sheet(
      wb,
      'Critical Findings',
      ['Rank', 'ID', 'Severity', 'Issue', 'Page', 'Pages affected', 'Why it matters'],
      [7, 10, 11, 44, 40, 14, 60],
    ),
    r.critical.map((c, i) => [i + 1, c.id, c.severity, c.title, c.url, c.affectedPages, c.why]),
  );
  addRows(
    sheet(wb, 'Recommendations', ['Area', 'Recommendation', 'Severity', 'Bugs'], [16, 80, 11, 30]),
    r.recommendations.flatMap((g) =>
      g.items.map((i) => [g.area, i.text, i.severity, i.bugIds.join(', ')]),
    ),
  );
  addRows(
    sheet(
      wb,
      'Blocked Scenarios',
      ['Testing type', 'Scenario', 'Reason', 'Page'],
      [22, 60, 44, 40],
    ),
    r.blocked.map((b) => [b.type, b.name, b.reason, b.url ?? '']),
  );
  addRows(
    sheet(wb, 'Site Map', ['Page', 'Title', 'Depth', 'Status', 'Linked from'], [60, 36, 8, 14, 50]),
    r.siteMap.map((p) => [
      `${'  '.repeat(p.depth)}${p.url}`,
      p.title ?? '',
      p.depth,
      p.error ? `Error: ${p.error}` : String(p.statusCode ?? ''),
      p.parentUrl ?? '',
    ]),
  );

  return Buffer.from(await wb.xlsx.writeBuffer());
}
