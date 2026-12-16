import { describe, expect, it } from 'vitest';
import { backwardJumps, missingIndicators } from './keyboard';
import { headingIssues } from './structure';

const h = (level: number, text = 't') => ({ level, text, selector: `h${level}` });

describe('headingIssues', () => {
  it('accepts a clean outline', () => {
    expect(headingIssues([h(1), h(2), h(3), h(2)])).toEqual({
      noH1: false,
      multipleH1: false,
      skips: [],
    });
  });
  it('finds skipped levels, a missing h1 and multiple h1s', () => {
    expect(headingIssues([h(1), h(4)]).skips).toHaveLength(1);
    expect(headingIssues([h(2), h(3)]).noH1).toBe(true);
    expect(headingIssues([h(1), h(1)]).multipleH1).toBe(true);
    expect(headingIssues([]).noH1).toBe(false);
  });
  it('allows going back up several levels', () => {
    expect(headingIssues([h(1), h(2), h(3), h(1)]).skips).toEqual([]);
  });
});

describe('keyboard helpers', () => {
  it('counts large backward jumps in focus order', () => {
    expect(backwardJumps([{ top: 0 }, { top: 500 }, { top: 100 }, { top: 700 }, { top: 50 }])).toBe(
      2,
    );
    expect(backwardJumps([{ top: 0 }, { top: 10 }, { top: 5 }])).toBe(0);
  });
  it('lists each element without a focus indicator once', () => {
    const s = (selector: string, indicator: boolean) => ({
      selector,
      label: '',
      top: 0,
      left: 0,
      indicator,
      isBody: false,
    });
    expect(
      missingIndicators([s('a', false), s('b', true), s('a', false), s('c', false)]).map(
        (x) => x.selector,
      ),
    ).toEqual(['a', 'c']);
  });
});
