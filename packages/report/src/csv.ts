import { BUG_COLUMNS } from '@qa-pilot/shared';
import { bugColumns, safeCell } from './cells';
import type { ReportData } from './types';

const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;

/** Confirmed bugs only, exact 12 columns. UTF-8 with a BOM so Excel reads accents correctly. */
export function bugsToCsv(report: ReportData, baseUrl: string): string {
  const lines = [BUG_COLUMNS.map(quote).join(',')];
  for (const b of report.bugs)
    lines.push(
      bugColumns(b, baseUrl)
        .map((c) => quote(safeCell(c)))
        .join(','),
    );
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
