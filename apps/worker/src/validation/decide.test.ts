import { describe, expect, it } from 'vitest';
import { assignIds, decide, hasEvidence, rank } from './decide';
import { expectedBehavior } from './expected';
import { buildGroups } from './group';
import { member } from './plan.test';

const group = (o: Parameters<typeof member>[0] = {}) =>
  buildGroups([member({ fingerprint: 'g', ...o })])[0]!;

describe('decide (spec §7.4)', () => {
  it('confirms a reproduced deterministic finding with evidence', () => {
    const d = decide(group(), 'reproduced', 1);
    expect(d).toMatchObject({ status: 'confirmed', reproducedCount: 1 });
  });
  it('makes a finding that did not reproduce intermittent', () => {
    expect(decide(group(), 'not-reproduced', 2).status).toBe('intermittent');
  });
  it('keeps unverified findings out of confirmed bugs, with an honest reason', () => {
    const d = decide(group(), 'not-checked', 0);
    expect(d.status).toBe('observation');
    expect(d.reason).toMatch(/Not re-verified/);
  });
  it('sends observation-kind and evidence-less findings to observations even if reproduced', () => {
    expect(decide(group({ kind: 'observation' }), 'reproduced', 1).status).toBe('observation');
    expect(decide(group({ screenshotIds: [], notes: {} }), 'reproduced', 1).status).toBe(
      'observation',
    );
  });
  it('accepts measured evidence without a screenshot', () => {
    expect(hasEvidence(member({ screenshotIds: [], notes: { value: 4200 } }))).toBe(true);
    expect(
      decide(group({ screenshotIds: [], notes: { request: { url: 'x' } } }), 'reproduced', 1)
        .status,
    ).toBe('confirmed');
  });
  it('applies the confidence gate to AI-only findings only', () => {
    expect(decide(group({ source: 'ai', confidence: 0.7 }), 'reproduced', 1).status).toBe(
      'observation',
    );
    expect(decide(group({ source: 'ai', confidence: 0.8 }), 'reproduced', 1).status).toBe(
      'confirmed',
    );
    expect(
      decide(group({ source: 'deterministic', confidence: 0.6 }), 'reproduced', 1).status,
    ).toBe('confirmed');
  });
});

describe('ranking and ids', () => {
  it('sorts by severity then page and numbers bugs and observations separately', () => {
    const mk = (
      fp: string,
      severity: 'Low' | 'High' | 'Critical',
      url: string,
      status: 'confirmed' | 'intermittent',
    ) => ({
      group: group({ fingerprint: fp, severity, url, title: fp }),
      decision: { status, reason: '', reproducedCount: 1, attempts: 1 },
    });
    const out = assignIds(
      rank([
        mk('a', 'Low', 'http://s/b', 'confirmed'),
        mk('b', 'Critical', 'http://s/z', 'confirmed'),
        mk('c', 'High', 'http://s/a', 'intermittent'),
        mk('d', 'High', 'http://s/a', 'confirmed'),
      ]),
    );
    expect(out.map((o) => `${o.displayId}:${o.group.fingerprint}`)).toEqual([
      'BUG-001:b',
      'OBS-001:c',
      'BUG-002:d',
      'BUG-003:a',
    ]);
  });
});

describe('expected-behavior filter', () => {
  it("drops third-party console noise but keeps the site's own errors", () => {
    expect(
      expectedBehavior(
        member({
          ruleId: 'api.console-error',
          notes: { sources: ['https://www.googletagmanager.com/gtm.js:1'] },
        }),
      )?.action,
    ).toBe('drop');
    expect(
      expectedBehavior(
        member({
          ruleId: 'api.console-error',
          notes: { sources: ['https://www.googletagmanager.com/gtm.js:1', 'http://s/app.js:4'] },
        }),
      ),
    ).toBeNull();
    expect(
      expectedBehavior(member({ ruleId: 'api.console-error', notes: { sources: [] } })),
    ).toBeNull();
  });
  it('drops failing third-party trackers only', () => {
    const r = (url: string) =>
      member({ ruleId: 'api.failed-request', url: 'http://s/', notes: { request: { url } } });
    expect(expectedBehavior(r('https://stats.g.doubleclick.net/x'))?.action).toBe('drop');
    expect(expectedBehavior(r('http://s/api/fail'))).toBeNull();
  });
  it('drops overlaps that involve a cookie banner', () => {
    expect(
      expectedBehavior(
        member({ ruleId: 'ui.overlapping-controls', selector: '#cookie-banner > button' }),
      )?.action,
    ).toBe('drop');
    expect(
      expectedBehavior(member({ ruleId: 'ui.overlapping-controls', selector: 'header a' })),
    ).toBeNull();
  });
  it('downgrades a missing rel=noopener to a recommendation', () => {
    expect(expectedBehavior(member({ ruleId: 'functional.blank-without-noopener' }))?.action).toBe(
      'observation',
    );
  });
});

describe('AI findings (spec §7.4 step 6)', () => {
  it('confirms a confident AI finding without re-running it, and says why', () => {
    const d = decide(group({ source: 'ai', confidence: 0.9 }), 'not-checked', 0);
    expect(d.status).toBe('confirmed');
    expect(d.reason).toMatch(/AI finding/);
    expect(d.reproducedCount).toBe(0);
  });
  it('keeps a low-confidence AI finding as an observation', () => {
    expect(decide(group({ source: 'ai', confidence: 0.6 }), 'not-checked', 0).status).toBe(
      'observation',
    );
  });
});
