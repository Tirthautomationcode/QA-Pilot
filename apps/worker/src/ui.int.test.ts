import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';

// Private targets must be enabled BEFORE env.ts is evaluated (fixture runs on loopback).
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

type Fixture = { server: import('node:http').Server; url: string };
let fixture: Fixture;
let runId = '';
let prisma: typeof import('@qa-pilot/db').prisma;
let hits: { postContact: number; posts: string[] };
let firefoxAvailable = false;

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  const fx = await import('../../../fixtures/test-site/server.mjs');
  hits = fx.hits;
  fixture = (await fx.startFixture(0)) as Fixture;
  const config = RunConfigSchema.parse({
    mode: 'standard',
    browsers: ['chromium', 'firefox', 'webkit'],
    viewports: [375, 1366],
    testingTypes: ['ui', 'cross-browser'],
    maxPages: 30,
  });
  const run = await prisma.run.create({
    data: {
      targetUrl: fixture.url,
      normalizedDomain: '127.0.0.1',
      config: JSON.stringify(config),
      authorizationConfirmed: true,
    },
  });
  runId = run.id;
  const { runPipeline } = await import('./orchestrator');
  await runPipeline(runId);
  const blocked = await prisma.scenario.findMany({
    where: { runId, status: 'blocked', name: { startsWith: 'Browser available: Firefox' } },
  });
  firefoxAvailable = blocked.length === 0;
}, 480_000);

afterAll(async () => {
  fixture?.server.close();
  if (runId && !process.env.KEEP_RUN) await prisma.run.delete({ where: { id: runId } });
});

type Row = {
  url: string;
  selector: string | null;
  viewport: string | null;
  browser: string | null;
  category: string;
  severity: string;
  fingerprint: string;
  evidence: string;
};
const rows = (ruleId: string): Promise<Row[]> =>
  prisma.finding.findMany({ where: { runId, ruleId } }) as Promise<Row[]>;
const path = (r: Row) => new URL(r.url).pathname;

describe('Phase 4 modules against the fixture site', () => {
  it('completes', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe('completed');
  });

  it('ui: broken image, distorted image, clipped text, failed font, odd button, overlap', async () => {
    expect((await rows('ui.broken-image')).some((r) => path(r) === '/')).toBe(true);
    expect((await rows('ui.distorted-image')).some((r) => path(r) === '/about')).toBe(true);
    expect((await rows('ui.clipped-text')).some((r) => r.selector === '#clipped-title')).toBe(true);
    expect((await rows('ui.font-failed')).some((r) => r.fingerprint.includes('BrandSans'))).toBe(
      true,
    );
    expect((await rows('ui.inconsistent-style')).some((r) => r.selector === '#odd-btn')).toBe(true);
    expect((await rows('ui.overlapping-controls')).some((r) => path(r) === '/')).toBe(true);
  });

  it('responsive: overflow at 375px, tiny tap target, broken mobile menu', async () => {
    const overflow = await rows('ui.horizontal-overflow');
    expect(overflow.some((r) => path(r) === '/about' && r.viewport?.startsWith('375×'))).toBe(true);
    expect(
      overflow
        .filter((r) => r.viewport?.startsWith('375×'))
        .every((r) => r.category === 'Responsive'),
    ).toBe(true);
    expect(
      (await rows('responsive.small-tap-target')).some((r) => r.selector === '#info-icon'),
    ).toBe(true);
    const menu = await rows('responsive.menu-does-not-open');
    expect(menu.some((r) => path(r) === '/broken-menu' && r.severity === 'High')).toBe(true);
  });

  it('responsive: the working menu is NOT reported', async () => {
    const all = [
      ...(await rows('responsive.menu-does-not-open')),
      ...(await rows('responsive.menu-missing')),
      ...(await rows('responsive.menu-does-not-close')),
    ];
    expect(all.filter((r) => path(r) !== '/broken-menu')).toEqual([]);
    const passed = await prisma.scenario.findMany({
      where: { runId, status: 'passed', name: { startsWith: 'Mobile menu works: /' } },
    });
    expect(passed.length).toBeGreaterThan(0);
  });

  it('cross-browser: Firefox-only hidden element is found, or Firefox is reported unavailable', async () => {
    if (firefoxAvailable) {
      const missing = await rows('xbrowser.element-missing');
      expect(missing.some((r) => r.browser === 'firefox' && r.fingerprint.includes('promo'))).toBe(
        true,
      );
    } else {
      const blocked = await prisma.scenario.findMany({
        where: { runId, status: 'blocked', browser: 'firefox' },
      });
      expect(blocked[0]?.blockedReason).toMatch(/^Blocked – Environment unavailable/);
    }
  });

  it('cross-browser: no differences are invented between identical engines', async () => {
    const diffs = [
      ...(await rows('xbrowser.element-missing')),
      ...(await rows('xbrowser.overflow')),
    ];
    // Only the planted Firefox-only difference may appear.
    expect(
      diffs
        .filter((r) => !r.fingerprint.includes('promo'))
        .map((r) => `${r.browser} ${r.fingerprint}`),
    ).toEqual([]);
  });

  it('the guard still holds: nothing submitted, severities stay sane', async () => {
    expect(hits.postContact).toBe(0);
    expect(hits.posts).toEqual([]);
    const high = await prisma.finding.findMany({
      where: { runId, severity: { in: ['Critical', 'High'] } },
    });
    expect(
      high.filter((r) => r.ruleId !== 'responsive.menu-does-not-open').map((r) => r.ruleId),
    ).toEqual([]);
  });

  it('observations are tagged so Phase 6 keeps them out of confirmed bugs', async () => {
    const all = await prisma.finding.findMany({ where: { runId } });
    for (const f of all) expect(['bug', 'observation']).toContain(JSON.parse(f.evidence).kind);
    const vertical = await rows('ui.clipped-text-vertical');
    for (const f of vertical) expect(JSON.parse(f.evidence).kind).toBe('observation');
  });
});
