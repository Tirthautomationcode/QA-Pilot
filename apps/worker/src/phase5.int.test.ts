import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunConfigSchema } from '@qa-pilot/shared';

// Private targets must be enabled BEFORE env.ts is evaluated (fixture runs on loopback).
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

type Fixture = { server: import('node:http').Server; url: string };
let fixture: Fixture;
let runId = '';
let prisma: typeof import('@qa-pilot/db').prisma;
let hits: { postContact: number; posts: string[] };

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  const fx = await import('../../../fixtures/test-site/server.mjs');
  hits = fx.hits;
  fixture = (await fx.startFixture(0)) as Fixture;
  const config = RunConfigSchema.parse({
    mode: 'standard',
    browsers: ['chromium'],
    viewports: [375, 1366],
    testingTypes: ['accessibility', 'api', 'performance'],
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
}, 900_000);

afterAll(async () => {
  fixture?.server.close();
  if (runId && !process.env.KEEP_RUN) await prisma.run.delete({ where: { id: runId } });
});

interface Row {
  url: string;
  ruleId: string;
  selector: string | null;
  viewport: string | null;
  severity: string;
  wcagCriterion: string | null;
  fingerprint: string;
  evidence: string;
}
const rows = (ruleId: string): Promise<Row[]> =>
  prisma.finding.findMany({ where: { runId, ruleId } }) as Promise<Row[]>;
const at = (r: Row, p: string) => new URL(r.url).pathname === p;
const kind = (r: Row) => JSON.parse(r.evidence).kind as string;

describe('Phase 5 modules against the fixture site', () => {
  it('completes', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe('completed');
  });

  it('accessibility: axe rules are mapped to WCAG and grouped per rule and page', async () => {
    const alt = await rows('a11y.axe.image-alt');
    expect(alt.filter((r) => at(r, '/') && r.viewport?.startsWith('1366×'))).toHaveLength(1);
    expect(alt.find((r) => at(r, '/'))?.severity).toBe('High'); // critical on a key page
    expect(alt.find((r) => at(r, '/'))?.wcagCriterion).toBe('1.1.1');
    const contrast = await rows('a11y.axe.color-contrast');
    expect(
      contrast.some((r) => at(r, '/') && r.severity === 'Medium' && r.wcagCriterion === '1.4.3'),
    ).toBe(true);
    const label = await rows('a11y.axe.label');
    expect(label.some((r) => at(r, '/contact') && r.selector === '#nickname')).toBe(true);
  });

  it('accessibility: heading skip, focus indicator, keyboard trap, reduced motion, text resize', async () => {
    expect((await rows('a11y.heading-skip')).some((r) => at(r, '/services/audit'))).toBe(true);
    expect((await rows('a11y.no-focus-indicator')).some((r) => at(r, '/about'))).toBe(true);
    const trap = await rows('a11y.keyboard-trap');
    expect(trap.some((r) => at(r, '/trap') && r.severity === 'High')).toBe(true);
    const motion = await rows('a11y.ignores-reduced-motion');
    expect(motion.some((r) => at(r, '/') && kind(r) === 'observation')).toBe(true);
    expect(
      (await rows('a11y.text-resize-clipped')).some(
        (r) => at(r, '/contact') && r.selector === '#hours',
      ),
    ).toBe(true);
  });

  it('accessibility: things that work are NOT reported', async () => {
    expect((await rows('a11y.keyboard-trap')).filter((r) => !at(r, '/trap'))).toEqual([]);
    expect((await rows('a11y.no-focus-indicator')).filter((r) => !at(r, '/about'))).toEqual([]);
    expect((await rows('a11y.heading-skip')).filter((r) => !at(r, '/services/audit'))).toEqual([]);
    expect((await rows('a11y.no-h1')).length).toBe(0);
  });

  it('api: failed, slow, invalid JSON, large, uncaught, console, inconsistent', async () => {
    expect(
      (await rows('api.failed-request')).some((r) => r.fingerprint.includes('/api/fail')),
    ).toBe(true);
    expect((await rows('api.slow-request')).some((r) => r.fingerprint.includes('/api/slow'))).toBe(
      true,
    );
    expect(
      (await rows('api.invalid-json')).some((r) => r.fingerprint.includes('/api/bad-json')),
    ).toBe(true);
    expect((await rows('api.large-payload')).some((r) => r.fingerprint.includes('/api/big'))).toBe(
      true,
    );
    expect((await rows('api.uncaught-exception')).some((r) => at(r, '/team/lead'))).toBe(true);
    expect((await rows('api.console-error')).some((r) => at(r, '/'))).toBe(true);
    const flaky = await rows('api.inconsistent-response');
    expect(
      flaky.some((r) => r.fingerprint.includes('/api/flaky') && kind(r) === 'observation'),
    ).toBe(true);
  });

  it('api: healthy calls are NOT reported', async () => {
    const failed = await rows('api.failed-request');
    expect(
      failed.filter(
        (r) =>
          !r.fingerprint.includes('/api/fail') &&
          !r.fingerprint.includes('/api/flaky') &&
          !r.fingerprint.includes('/api/once'),
      ),
    ).toEqual([]);
    expect(
      (await rows('api.invalid-json')).filter((r) => !r.fingerprint.includes('/api/bad-json')),
    ).toEqual([]);
  });

  it('performance: numbers are measured and recorded with their rating', async () => {
    const metrics = await prisma.scenario.findMany({
      where: { runId, testingType: 'performance', name: { contains: ' = ' } },
    });
    expect(metrics.some((m) => m.name.startsWith('Largest Contentful Paint'))).toBe(true);
    expect(metrics.some((m) => m.name.startsWith('Time to First Byte'))).toBe(true);
    for (const m of metrics) expect(m.name).toMatch(/\[(good|needs-improvement|poor)\]$/);
  });

  it('performance: large, oversized and uncompressed assets; Lighthouse ran', async () => {
    expect((await rows('perf.large-image')).some((r) => r.fingerprint.includes('huge.svg'))).toBe(
      true,
    );
    expect(
      (await rows('perf.oversized-image')).some((r) => r.fingerprint.includes('huge.svg')),
    ).toBe(true);
    expect(
      (await rows('perf.uncompressed-asset')).some((r) => r.fingerprint.includes('huge.svg')),
    ).toBe(true);
    const lh = await prisma.scenario.findMany({
      where: { runId, name: { startsWith: 'Lighthouse performance score' } },
    });
    expect(lh.length).toBeGreaterThanOrEqual(2); // mobile + desktop
  });

  it('the guard still holds: nothing was submitted or mutated', async () => {
    expect(hits.postContact).toBe(0);
    expect(hits.posts).toEqual([]);
  });

  it('severities follow the spec and observations are tagged', async () => {
    const high = await prisma.finding.findMany({
      where: { runId, severity: { in: ['Critical', 'High'] } },
    });
    const allowed = new Set(['a11y.axe.image-alt', 'a11y.axe.label', 'a11y.keyboard-trap']);
    expect(
      high.filter((r) => !allowed.has(r.ruleId)).map((r) => `${r.severity} ${r.ruleId} ${r.url}`),
    ).toEqual([]);
    for (const f of await prisma.finding.findMany({ where: { runId } }))
      expect(['bug', 'observation']).toContain(JSON.parse(f.evidence).kind);
  });
});
