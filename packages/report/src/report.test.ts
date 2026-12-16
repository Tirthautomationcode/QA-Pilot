import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { BUG_COLUMNS } from '@qa-pilot/shared';
import { bugsToCsv } from './csv';
import { reportToHtml } from './html';
import { groupRecommendations, criticalFindings } from './recommendations';
import { bug, report } from './testing';
import { reportToXlsx } from './xlsx';
import { buildCoverage } from './coverage';

const BASE = 'http://localhost:3000';

describe('CSV export', () => {
  it('has exactly the 12 columns in spec order and only confirmed bugs', () => {
    const csv = bugsToCsv(report([bug()], [bug({ id: 'OBS-001', status: 'observation' })]), BASE);
    const [head, ...rows] = csv.replace('\uFEFF', '').trim().split('\r\n');
    expect(head!.split(',').map((h) => h.replace(/"/g, ''))).toEqual([...BUG_COLUMNS]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('"BUG-001"');
    expect(csv).not.toContain('OBS-001');
  });
  it('makes attachment links absolute and escapes quotes', () => {
    const csv = bugsToCsv(report([bug({ currentBehavior: 'Says "hello", then fails' })]), BASE);
    expect(csv).toContain('http://localhost:3000/api/runs/r1/artifacts/a1');
    expect(csv).toContain('"Says ""hello"", then fails"');
  });
  it('neutralises spreadsheet formulas coming from the tested site', () => {
    const csv = bugsToCsv(
      report([bug({ issueTitle: '=HYPERLINK("http://evil","x")', pageScreen: '+1+1' })]),
      BASE,
    );
    expect(csv).toContain(`"'=HYPERLINK(`);
    expect(csv).toContain(`"'+1+1"`);
  });
});

describe('Excel export', () => {
  it('has one sheet per deliverable and a Bug Report sheet with the exact 12 columns', async () => {
    const buf = await reportToXlsx(
      report([bug()], [bug({ id: 'OBS-001', status: 'intermittent' })]),
      BASE,
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Executive Summary',
      'Bug Report',
      'Observations',
      'Testing Coverage',
      'Critical Findings',
      'Recommendations',
      'Blocked Scenarios',
      'Site Map',
    ]);
    const ws = wb.getWorksheet('Bug Report')!;
    expect((ws.getRow(1).values as string[]).slice(1)).toEqual([...BUG_COLUMNS]);
    expect(ws.rowCount).toBe(2);
    expect(String(ws.getRow(2).getCell(1).value)).toBe('BUG-001');
    const attach = ws.getRow(2).getCell(12).value as { hyperlink: string };
    expect(attach.hyperlink).toBe('http://localhost:3000/api/runs/r1/artifacts/a1');
    expect(wb.getWorksheet('Observations')!.rowCount).toBe(2);
  });
  it('neutralises formulas', async () => {
    const buf = await reportToXlsx(report([bug({ issueTitle: '=1+1' })]), BASE);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    expect(String(wb.getWorksheet('Bug Report')!.getRow(2).getCell(5).value)).toBe("'=1+1");
  });
});

describe('HTML (PDF source)', () => {
  it('escapes text from the tested site', () => {
    const html = reportToHtml(
      report([
        bug({
          issueTitle: '<script>alert(1)</script>',
          currentBehavior: '<img src=x onerror=alert(1)>',
        }),
      ]),
      new Map(),
      BASE,
    );
    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&#60;script&#62;');
  });
  it('contains every section, the 12 headings and the score formula', () => {
    const html = reportToHtml(report(), new Map(), BASE);
    for (const h of [
      'Executive Summary',
      'Bug Report',
      'Observations',
      'Testing Coverage',
      'Critical Findings',
      'Recommendations',
      'Blocked Scenarios',
      'Site Map',
    ])
      expect(html).toContain(h);
    for (const c of BUG_COLUMNS) expect(html).toContain(`<th>${c.replace(/'/g, '&#39;')}</th>`);
    expect(html).toContain('Quality score = 100');
  });
  it('embeds screenshots by artifact id and labels severity with text', () => {
    const html = reportToHtml(report(), new Map([['a1', 'data:image/png;base64,AAAA']]), BASE);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('>High</span>');
  });
});

describe('derived tabs', () => {
  it('ranks critical findings by severity, then pages affected', () => {
    const bugs = [
      bug({ id: 'BUG-001', severity: 'Low', affectedPages: ['a', 'b', 'c'] }),
      bug({ id: 'BUG-002', severity: 'High', affectedPages: ['a'] }),
      bug({ id: 'BUG-003', severity: 'High', affectedPages: ['a', 'b'] }),
    ];
    expect(criticalFindings(bugs).map((c) => c.id)).toEqual(['BUG-003', 'BUG-002', 'BUG-001']);
  });
  it('groups recommendations by area and merges identical advice', () => {
    const g = groupRecommendations([
      bug({ id: 'BUG-001', category: 'Accessibility', recommendation: 'Add alt text.' }),
      bug({
        id: 'BUG-002',
        category: 'Accessibility',
        recommendation: 'add alt text.',
        severity: 'Critical',
      }),
      bug({ id: 'BUG-003', category: 'UI/Visual', recommendation: 'Fix spacing.' }),
    ]);
    const a11y = g.find((x) => x.area === 'Accessibility')!;
    expect(a11y.items).toEqual([
      { text: 'Add alt text.', bugIds: ['BUG-001', 'BUG-002'], severity: 'Critical' },
    ]);
    expect(g.find((x) => x.area === 'UI')!.items).toHaveLength(1);
    expect(g.find((x) => x.area === 'Performance')!.items).toEqual([]);
  });
  it('shows a coverage row for every testing type, including unselected ones', () => {
    const rows = buildCoverage(
      ['smoke'],
      new Map([['smoke', { scenarios: 4, passed: 3, failed: 1, blocked: 0, skipped: 0 }]]),
      ['chromium'],
    );
    expect(rows).toHaveLength(11);
    expect(rows.find((r) => r.type === 'smoke')).toMatchObject({ scenarios: 4, failed: 1 });
    expect(rows.find((r) => r.type === 'uat')!.notes).toBe('Not selected for this run.');
  });
});
