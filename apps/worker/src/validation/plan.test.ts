import { describe, expect, it } from 'vitest';
import { buildGroups, pickAlternate } from './group';
import { keyOf, planJobs, widthOf, type Target } from './plan';
import type { Member } from './types';

let n = 0;
export const member = (o: Partial<Member>): Member => ({
  id: `f${++n}`,
  testingType: 'ui',
  ruleId: 'ui.x',
  fingerprint: 'fp',
  url: 'http://s/',
  pageScreen: 'Home',
  sectionComponent: 'c',
  title: 't',
  currentBehavior: 'b',
  expectedBehavior: 'e',
  uxImpact: 'u',
  recommendation: 'r',
  category: 'UI/Visual',
  severity: 'Medium',
  selector: null,
  browser: 'chromium',
  viewport: '1366×768',
  deviceScreenSize: 'Chromium 1, 1366×768, Windows',
  stepsToReproduce: [],
  source: 'deterministic',
  confidence: 1,
  wcagCriterion: null,
  recheck: null,
  createdAt: new Date(1000 + n),
  kind: 'bug',
  screenshotIds: ['a1'],
  notes: {},
  ...o,
});

const targets = (ms: Member[]): Target[] =>
  buildGroups(ms).map((g) => ({ group: g, member: g.rep }));

describe('grouping', () => {
  it('merges the same root cause across pages, viewports and browsers into one group', () => {
    const g = buildGroups([
      member({ fingerprint: 'h', url: 'http://s/a', viewport: '375×800' }),
      member({ fingerprint: 'h', url: 'http://s/b', viewport: '1366×768', browser: 'firefox' }),
      member({ fingerprint: 'other' }),
    ]);
    expect(g).toHaveLength(2);
    const h = g.find((x) => x.fingerprint === 'h')!;
    expect(h.pages).toEqual(['http://s/a', 'http://s/b']);
    expect(h.viewports).toEqual(['375×800', '1366×768']);
    expect(h.browsers).toEqual(['chromium', 'firefox']);
  });
  it('takes the highest severity and prefers a member with a screenshot as representative', () => {
    const [g] = buildGroups([
      member({ fingerprint: 'x', severity: 'Low', screenshotIds: [] }),
      member({ fingerprint: 'x', severity: 'High', screenshotIds: ['s'] }),
    ]);
    expect(g!.severity).toBe('High');
    expect(g!.rep.screenshotIds).toEqual(['s']);
  });
  it('is a bug if any member is a bug, an observation only if all are', () => {
    expect(
      buildGroups([
        member({ fingerprint: 'k', kind: 'observation' }),
        member({ fingerprint: 'k' }),
      ])[0]!.kind,
    ).toBe('bug');
    expect(buildGroups([member({ fingerprint: 'k', kind: 'observation' })])[0]!.kind).toBe(
      'observation',
    );
  });
  it('retries on another page when there is one', () => {
    const [g] = buildGroups([
      member({ fingerprint: 'x', url: 'http://s/a' }),
      member({ fingerprint: 'x', url: 'http://s/b' }),
    ]);
    expect(pickAlternate(g!, g!.rep).url).not.toBe(g!.rep.url);
    const [solo] = buildGroups([member({ fingerprint: 'y' })]);
    expect(pickAlternate(solo!, solo!.rep)).toBe(solo!.rep);
  });
});

describe('job planning', () => {
  it('puts findings on the same page and module into one job with the union of viewports and browsers', () => {
    const { jobs } = planJobs(
      targets([
        member({ fingerprint: 'a', viewport: '375×800' }),
        member({ fingerprint: 'b', viewport: '1366×768', browser: 'firefox' }),
        member({ fingerprint: 'c', url: 'http://s/other' }),
      ]),
      10,
    );
    expect(jobs).toHaveLength(2);
    const j = jobs.find((x) => x.url === 'http://s/')!;
    expect([...j.widths].sort((a, b) => a - b)).toEqual([375, 1366]);
    expect(j.browsers.sort()).toEqual(['chromium', 'firefox']);
    expect(j.expect.has(keyOf('a', '375×800', 'chromium'))).toBe(true);
  });
  it('keeps the most severe jobs when over the limit and reports the rest as skipped', () => {
    const t = targets([
      member({ fingerprint: 'low', url: 'http://s/1', severity: 'Low' }),
      member({ fingerprint: 'crit', url: 'http://s/2', severity: 'Critical' }),
      member({ fingerprint: 'mid', url: 'http://s/3', severity: 'Medium' }),
    ]);
    const { jobs, skipped } = planJobs(t, 2);
    expect(jobs.map((j) => j.url).sort()).toEqual(['http://s/2', 'http://s/3']);
    expect(skipped.map((s) => s.member.fingerprint)).toEqual(['low']);
  });
  it('routes Lighthouse findings to direct re-measurement', () => {
    const { jobs, lighthouse } = planJobs(
      targets([member({ fingerprint: 'lh-mobile:lcp:http://s/', testingType: 'performance' })]),
      5,
    );
    expect(jobs).toEqual([]);
    expect(lighthouse).toHaveLength(1);
  });
  it('parses viewport widths', () => {
    expect(widthOf('375×800')).toBe(375);
    expect(widthOf(null)).toBeNull();
  });
});
