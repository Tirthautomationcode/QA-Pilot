import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
process.env.DATABASE_URL = `file:${path.join(root, 'data/qa-pilot.db')}`;
const storage = path.join(os.tmpdir(), `qa-pilot-report-test-${Date.now()}`);
process.env.STORAGE_DIR = storage;

// 1×1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let prisma: typeof import('@qa-pilot/db').prisma;
let runId = '';

const bugData = (displayId: string, o: Record<string, unknown>) => ({
  runId,
  displayId,
  url: 'http://site.test/',
  pageScreen: 'Home',
  sectionComponent: 'Header',
  issueTitle: `Issue ${displayId}`,
  currentBehavior: 'It is broken.',
  uxImpact: 'Users are stuck.',
  recommendation: 'Fix it.',
  category: 'Functional',
  severity: 'Low',
  deviceScreenSize: 'Chromium 160, 1366×768, Windows',
  attachments: '[]',
  stepsToReproduce: '["Open the page"]',
  expectedBehavior: 'Works.',
  evidence: JSON.stringify({
    screenshots: [],
    environments: ['chromium · 1366×768'],
    validation: { reason: 'Reproduced' },
  }),
  source: 'deterministic',
  confidence: 1,
  reproducedCount: 1,
  affectedPages: '["http://site.test/"]',
  affectedViewports: '["1366×768"]',
  status: 'confirmed',
  testingType: 'functional',
  fingerprint: displayId,
  ...o,
});

beforeAll(async () => {
  ({ prisma } = await import('@qa-pilot/db'));
  const run = await prisma.run.create({
    data: {
      targetUrl: 'http://site.test/',
      normalizedDomain: 'site.test',
      config: JSON.stringify({
        testingTypes: ['smoke', 'functional'],
        browsers: ['chromium'],
        viewports: [1366],
      }),
      status: 'completed',
      authorizationConfirmed: true,
      startedAt: new Date('2026-01-01T10:00:00Z'),
      finishedAt: new Date('2026-01-01T10:03:00Z'),
    },
  });
  runId = run.id;
  const home = await prisma.page.create({
    data: { runId, url: 'http://site.test/', title: 'Home', statusCode: 200 },
  });
  await prisma.page.createMany({
    data: [
      {
        runId,
        url: 'http://site.test/a',
        depth: 1,
        parentUrl: 'http://site.test/',
        statusCode: 404,
      },
      {
        runId,
        url: 'http://site.test/b',
        depth: 1,
        parentUrl: 'http://site.test/',
        statusCode: 200,
      },
    ],
  });
  await prisma.scenario.createMany({
    data: [
      { runId, testingType: 'smoke', name: 's1', status: 'passed' },
      { runId, testingType: 'smoke', name: 's2', status: 'failed' },
      {
        runId,
        testingType: 'functional',
        name: 'f1',
        status: 'blocked',
        blockedReason: 'Blocked – Production Safety Restriction',
        pageId: home.id,
      },
    ],
  });
  const shot = path.join('run', 'shot.png');
  await mkdir(path.join(storage, 'run'), { recursive: true });
  await writeFile(path.join(storage, shot), PNG);
  const art = await prisma.artifact.create({
    data: { runId, type: 'screenshot', storageKey: shot },
  });
  await prisma.bug.createMany({
    data: [
      bugData('BUG-001', {
        severity: 'Critical',
        attachments: JSON.stringify([`/api/runs/${runId}/artifacts/${art.id}`]),
      }),
      bugData('BUG-002', { severity: 'Low', category: 'Content' }),
      bugData('OBS-001', { status: 'intermittent', severity: 'Medium' }),
    ],
  });
});

afterAll(async () => {
  if (runId) await prisma.run.delete({ where: { id: runId } }).catch(() => undefined);
  await rm(storage, { recursive: true, force: true });
});

describe('report from the database', () => {
  it('separates confirmed bugs from observations and scores only the confirmed ones', async () => {
    const { buildReport } = await import('./build');
    const r = (await buildReport(runId))!;
    expect(r.bugs.map((b) => b.id)).toEqual(['BUG-001', 'BUG-002']);
    expect(r.observations.map((b) => b.id)).toEqual(['OBS-001']);
    expect(r.stats).toMatchObject({
      pages: 3,
      scenarios: 3,
      passed: 1,
      failed: 1,
      blocked: 1,
      confirmedBugs: 2,
      observations: 1,
    });
    expect(r.stats.bugsBySeverity).toEqual({ Critical: 1, High: 0, Medium: 0, Low: 1 });
    expect(r.quality.score).toBe(84); // 100 − (15 + 1), 3 pages (< 10, so no scaling)
    expect(r.quality.grade).toBe('B');
    expect(r.quality.areas.find((a) => a.area === 'Content')).toMatchObject({ bugs: 1, score: 99 });
    expect(r.run.durationSeconds).toBe(180);
    expect(r.bugs[0]!.browsers).toEqual(['chromium']);
  });
  it('lists coverage for all 11 types, blocked scenarios and the site map', async () => {
    const { buildReport } = await import('./build');
    const r = (await buildReport(runId))!;
    expect(r.coverage).toHaveLength(11);
    expect(r.coverage.find((c) => c.type === 'smoke')).toMatchObject({
      scenarios: 2,
      passed: 1,
      failed: 1,
    });
    expect(r.coverage.find((c) => c.type === 'e2e')!.notes).toBe('Not selected for this run.');
    expect(r.blocked).toEqual([
      {
        type: 'functional',
        name: 'f1',
        reason: 'Blocked – Production Safety Restriction',
        url: 'http://site.test/',
      },
    ]);
    expect(r.siteMap).toHaveLength(3);
    expect(r.summary.source).toBe('template');
    expect(await buildReport('does-not-exist')).toBeNull();
  });
  it('renders a real PDF with the embedded screenshot', async () => {
    const { buildReport } = await import('./build');
    const { reportToPdf } = await import('./pdf');
    const pdf = await reportToPdf((await buildReport(runId))!, 'http://localhost:3000');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5000);
  }, 90_000);
});
