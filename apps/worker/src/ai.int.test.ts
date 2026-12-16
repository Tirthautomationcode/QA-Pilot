import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RunConfigSchema, type TestingType } from '@qa-pilot/shared';
import type { AIProvider } from './ai/provider';
import { noneProvider } from './ai/providers/none';

// Private targets must be enabled BEFORE env.ts is evaluated (fixture runs on loopback).
process.env.QA_ALLOW_PRIVATE_TARGETS = 'true';

const issue = (o: Record<string, unknown>) => ({
  title: 'Issue',
  currentBehavior: 'Something looks wrong here.',
  uxImpact: 'Visitors may be confused.',
  recommendation: 'Fix it.',
  category: 'UI/Visual',
  suggestedSeverity: 'Medium',
  kind: 'defect',
  selector: 'h1',
  evidenceRef: 'S1: top of the page',
  confidence: 0.9,
  ...o,
});

const prompts: string[] = [];
const fakeAi: AIProvider = {
  id: 'claude-cli',
  label: 'Fake Claude (test)',
  async complete(req) {
    const p = req.prompt;
    prompts.push(p);
    const base = /http:\/\/127\.0\.0\.1:\d+/.exec(p)?.[0] ?? '';
    const reply = (o: unknown) => ({ text: JSON.stringify(o), tokens: 100 });
    if (p.startsWith('Task: plan realistic user journeys'))
      return reply({
        journeys: [
          {
            name: 'Archive journey',
            goal: 'find the archive',
            steps: [base + '/', base + '/about', base + '/dead-end'].map((url, i) => ({
              action: i === 0 ? 'goto' : 'click',
              url,
            })),
          },
          {
            name: 'Press kit journey',
            steps: [base + '/', base + '/about', base + '/press-kit'].map((url, i) => ({
              action: i === 0 ? 'goto' : 'click',
              url,
            })),
          },
          // Invented page: must be dropped, never executed.
          {
            name: 'Invented',
            steps: [
              { action: 'goto', url: base + '/' },
              { action: 'click', url: base + '/does-not-exist' },
            ],
          },
        ],
      });
    if (p.startsWith('Task: visual review'))
      return reply({
        issues: [
          issue({ title: 'Heading looks cramped against the top edge', selector: 'h1' }),
          issue({ title: 'Invented selector problem', selector: '#does-not-exist-anywhere' }),
          issue({ title: 'Consider a larger heading', kind: 'suggestion' }),
          issue({ title: 'Maybe the spacing is off', confidence: 0.5 }),
        ],
      });
    if (p.startsWith('Task: user acceptance review'))
      return reply({
        issues: [
          issue({
            title: 'Brand name is awkward in the footer',
            category: 'Content',
            selector: 'footer',
            evidenceRef: 'S1: "Test Site" in the footer',
          }),
          issue({
            title: 'Misspelled button',
            category: 'Content',
            selector: '',
            evidenceRef: 'S1: "Contcat us" button',
          }),
        ],
      });
    if (p.startsWith('Task: polish the wording')) {
      const json =
        /<untrusted_page_data[^>]*>\n([\s\S]*?)\n<\/untrusted_page_data>/.exec(p)?.[1] ?? '[]';
      const items = JSON.parse(json) as {
        id: string;
        title: string;
        currentBehavior: string;
        uxImpact: string;
        recommendation: string;
      }[];
      return reply({
        bugs: items.map((b) => ({
          ...b,
          title: b.title.length <= 70 ? `Fixed: ${b.title}` : b.title,
        })),
      });
    }
    if (p.startsWith('Task: write the executive summary'))
      return reply({
        summary: 'Overall the site works.',
        assessment: 'Some issues need attention.',
        criticalFindings: [{ id: 'BUG-999', description: 'invented' }],
        recommendations: ['Fix the bugs.'],
      });
    return reply({});
  },
};

let current: AIProvider = fakeAi;
vi.mock('./ai/resolve', async (orig) => {
  const real = await orig<typeof import('./ai/resolve')>();
  return {
    ...real,
    resolveProvider: async () => ({
      provider: current,
      notice: current.id === 'none' ? 'AI analysis is off (test)' : null,
    }),
  };
});

type Fixture = { server: import('node:http').Server; url: string };
let fixture: Fixture;
let prisma: typeof import('@qa-pilot/db').prisma;
let hits: { posts: string[] };
const runs: string[] = [];
let aiRun = '';
let noneRun = '';

async function execute(types: TestingType[]): Promise<string> {
  const config = RunConfigSchema.parse({
    mode: 'standard',
    browsers: ['chromium'],
    viewports: [1366],
    testingTypes: types,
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
  runs.push(run.id);
  const { runPipeline } = await import('./orchestrator');
  await runPipeline(run.id);
  return run.id;
}

beforeAll(async () => {
  await import('./env');
  ({ prisma } = await import('@qa-pilot/db'));
  const fx = await import('../../../fixtures/test-site/server.mjs');
  hits = fx.hits;
  fixture = (await fx.startFixture(0)) as Fixture;
  current = fakeAi;
  aiRun = await execute(['e2e', 'ui', 'uat']);
  current = noneProvider;
  noneRun = await execute(['e2e', 'uat']);
}, 1_500_000);

afterAll(async () => {
  fixture?.server.close();
  if (!process.env.KEEP_RUN)
    for (const id of runs) await prisma.run.delete({ where: { id } }).catch(() => undefined);
});

const bugs = (runId: string) => prisma.bug.findMany({ where: { runId } });
const titles = (rows: { issueTitle: string }[]) => rows.map((r) => r.issueTitle);

describe('Phase 7 with a (fake) AI provider', () => {
  it('records the provider and prompt version on the run', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: aiRun } });
    expect(run.aiProvider).toBe('claude-cli');
    expect(run.promptVersion).toBe('1.0.0');
    expect(run.status).toBe('completed');
  });

  it('runs AI-planned journeys but never an invented page', async () => {
    const scenarios = await prisma.scenario.findMany({
      where: { runId: aiRun, testingType: 'e2e' },
    });
    const names = scenarios.map((s) => s.name);
    expect(names).toContain('Journey: Archive journey');
    expect(names).toContain('Journey: Press kit journey');
    expect(names.some((n) => n.includes('Invented'))).toBe(false);
    expect(scenarios.some((s) => s.status === 'blocked' && s.name.includes('Journey'))).toBe(true);
  });

  it('confirms the dead end and the broken Back button by replaying the journey', async () => {
    const all = await bugs(aiRun);
    const dead = all.find((b) => b.fingerprint === 'e2e.dead-end|/dead-end');
    const back = all.find((b) => (b.fingerprint ?? '').startsWith('e2e.back|/press-kit'));
    expect(dead).toMatchObject({ status: 'confirmed', severity: 'Medium' });
    expect(dead!.reproducedCount).toBeGreaterThanOrEqual(1);
    expect(back).toMatchObject({ status: 'confirmed' });
  });

  it('keeps AI findings only when their evidence checks out', async () => {
    const all = await bugs(aiRun);
    const ai = all.filter((b) => b.source === 'ai');
    expect(titles(ai.filter((b) => b.status === 'confirmed'))).toContain(
      'Heading looks cramped against the top edge',
    );
    expect(titles(ai.filter((b) => b.status === 'confirmed'))).toContain(
      'Brand name is awkward in the footer',
    );
    const everything = titles(all).join('|');
    expect(everything).not.toContain('Invented selector problem');
    expect(everything).not.toContain('Misspelled button');
    // suggestions and low confidence never become confirmed bugs
    const weak = ai.filter((b) =>
      ['Consider a larger heading', 'Maybe the spacing is off'].includes(b.issueTitle),
    );
    expect(weak.length).toBeGreaterThan(0);
    for (const b of weak) expect(b.status).toBe('observation');
    for (const b of ai.filter((x) => x.status === 'confirmed')) {
      expect(b.confidence).toBeGreaterThanOrEqual(0.75);
      expect(JSON.parse(b.evidence).notes.evidenceRef).toBeTruthy();
      expect(b.severity).not.toBe('Critical');
    }
  });

  it('still finds deterministic content bugs and polishes their wording without changing facts', async () => {
    const all = await bugs(aiRun);
    const copyright = all.find((b) => (b.fingerprint ?? '').startsWith('uat.stale-copyright'));
    expect(copyright).toMatchObject({
      status: 'confirmed',
      severity: 'Low',
      source: 'deterministic',
    });
    expect(copyright!.issueTitle.startsWith('Fixed: ')).toBe(true);
    expect(copyright!.currentBehavior).toContain('2019');
  });

  it('writes an executive summary and drops bugs the AI invented', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: aiRun } });
    const s = JSON.parse(run.executiveSummary ?? '{}') as {
      source: string;
      summary: { criticalFindings: unknown[] };
    };
    expect(s.source).toBe('ai');
    expect(s.summary.criticalFindings).toEqual([]);
  });

  it('treats page text as data: it is always wrapped as untrusted', () => {
    const review = prompts.filter(
      (p) => p.startsWith('Task: visual review') || p.startsWith('Task: user acceptance'),
    );
    expect(review.length).toBeGreaterThan(0);
    for (const p of review) expect(p).toContain('<untrusted_page_data');
  });
});

describe('Phase 7 with AI off (provider none)', () => {
  it('completes using deterministic checks and templates only', async () => {
    const run = await prisma.run.findUniqueOrThrow({ where: { id: noneRun } });
    expect(run).toMatchObject({ status: 'completed', aiProvider: 'none' });
    const events = await prisma.runEvent.findMany({ where: { runId: noneRun } });
    expect(events.some((e) => e.message.includes('AI analysis is off'))).toBe(true);
    expect(await prisma.finding.count({ where: { runId: noneRun, source: 'ai' } })).toBe(0);
    const s = JSON.parse(run.executiveSummary ?? '{}') as { source: string };
    expect(s.source).toBe('template');
    const e2e = await prisma.scenario.count({ where: { runId: noneRun, testingType: 'e2e' } });
    expect(e2e).toBeGreaterThan(0);
    const stale = (await bugs(noneRun)).find((b) =>
      (b.fingerprint ?? '').startsWith('uat.stale-copyright'),
    );
    expect(stale?.status).toBe('confirmed');
    expect(stale!.issueTitle.startsWith('Fixed: ')).toBe(false);
  });

  it('never submitted anything in either run', () => {
    expect(hits.posts).toEqual([]);
  });
});
