import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';

// Private targets must be enabled BEFORE env.ts is evaluated (fixture runs on loopback).
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

type Fixture = { server: import('node:http').Server; url: string };
let fixture: Fixture;
let runId = '';
let prisma: typeof import('@qa-pilot/db').prisma;
let hits: { postContact: number; posts: string[]; robotsDisallowedVisited: number };

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  const fx = await import('../../../fixtures/test-site/server.mjs');
  hits = fx.hits;
  fixture = (await fx.startFixture(0)) as Fixture;
  const config = RunConfigSchema.parse({
    mode: 'deep',
    testingTypes: ['smoke', 'functional', 'negative'],
    browsers: ['chromium'],
    viewports: [1366],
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
}, 240_000);

afterAll(async () => {
  fixture?.server.close();
  if (runId && !process.env.KEEP_RUN) await prisma.run.delete({ where: { id: runId } });
});

const has = async (
  ruleId: string,
  match?: (f: { url: string; fingerprint: string; selector: string | null }) => boolean,
) => {
  const rows = await prisma.finding.findMany({ where: { runId, ruleId } });
  return match ? rows.some(match) : rows.length > 0;
};

describe('Phase 3 modules against the fixture site', () => {
  it('completes and records scenarios and candidate findings', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe('completed');
    expect(await prisma.scenario.count({ where: { runId } })).toBeGreaterThan(30);
    expect(await prisma.finding.count({ where: { runId } })).toBeGreaterThan(8);
  });

  it('smoke: broken page, soft 404, broken nav link', async () => {
    expect(await has('smoke.page-status', (f) => f.url.endsWith('/broken-link'))).toBe(true);
    expect(await has('smoke.soft-404', (f) => f.url.endsWith('/soft-404-page'))).toBe(true);
    expect(await has('smoke.nav-link-broken', (f) => f.fingerprint.endsWith('/broken-link'))).toBe(
      true,
    );
  });

  it('functional: dead button, broken links, noopener, missing anchor', async () => {
    expect(await has('functional.dead-click', (f) => f.selector === '#dead-button')).toBe(true);
    expect(
      await has('functional.broken-internal-link', (f) => f.fingerprint.endsWith('/broken-link')),
    ).toBe(true);
    expect(await has('functional.broken-external-link')).toBe(true);
    expect(await has('functional.blank-without-noopener')).toBe(true);
    expect(
      await has('functional.anchor-target-missing', (f) =>
        f.fingerprint.endsWith('#missing-section'),
      ),
    ).toBe(true);
  });

  it('functional: working controls are NOT reported', async () => {
    expect(await has('functional.dead-click', (f) => f.selector === '#toggle')).toBe(false);
    expect(
      await has('functional.anchor-target-missing', (f) => f.fingerprint.endsWith('#team-info')),
    ).toBe(false);
  });

  it('negative: reflected input, bad parameter, rapid clicks, validation, 280px overflow', async () => {
    expect(
      await has(
        'negative.reflected-input',
        (f) => new URL(f.url).pathname === '/' || f.url.includes('/search'),
      ),
    ).toBe(true);
    expect(await has('negative.malformed-param', (f) => f.url.includes('/services'))).toBe(true);
    expect(await has('negative.duplicate-dialogs')).toBe(true);
    expect(await has('negative.no-client-validation', (f) => f.selector === '#phone')).toBe(true);
    expect(await has('negative.extreme-viewport-overflow', (f) => f.url.includes('/about'))).toBe(
      true,
    );
  });

  it('negative: native email validation and a proper 404 page are not reported', async () => {
    expect(await has('negative.no-client-validation', (f) => f.selector === '#email')).toBe(false);
    expect(await has('negative.soft-404')).toBe(false);
    expect(await has('negative.unhelpful-404')).toBe(false);
  });

  it('no false Critical/High findings', async () => {
    const allowed = new Set([
      'smoke.page-status',
      'smoke.nav-link-broken',
      'functional.broken-internal-link',
      'negative.reflected-input',
      'negative.malformed-param',
    ]);
    const rows = await prisma.finding.findMany({
      where: { runId, severity: { in: ['Critical', 'High'] } },
    });
    expect(
      rows.filter((r) => !allowed.has(r.ruleId)).map((r) => `${r.severity} ${r.ruleId} ${r.url}`),
    ).toEqual([]);
  });

  it('findings carry evidence and the 12-column fields', async () => {
    const rows = await prisma.finding.findMany({ where: { runId } });
    for (const r of rows) {
      expect(r.title.length).toBeLessThanOrEqual(80);
      expect(
        r.currentBehavior && r.uxImpact && r.recommendation && r.deviceScreenSize,
      ).toBeTruthy();
    }
    const withShot = rows.filter(
      (r) => (JSON.parse(r.evidence).screenshotArtifactIds ?? []).length > 0,
    ).length;
    expect(withShot / rows.length).toBeGreaterThan(0.8);
  });

  it('SafetyGuard: nothing was submitted; restricted clicks are recorded as blocked', async () => {
    expect(hits.postContact).toBe(0);
    expect(hits.posts, 'POSTs that reached the server').toEqual([]);
    expect(hits.robotsDisallowedVisited).toBe(0);
    const blocked = await prisma.scenario.findMany({ where: { runId, status: 'blocked' } });
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.every((b) => b.blockedReason?.startsWith('Blocked – '))).toBe(true);
    expect(blocked.some((b) => b.name.includes('Send message'))).toBe(true);
  });
});
