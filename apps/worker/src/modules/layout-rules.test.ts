import { describe, expect, it } from 'vitest';
import {
  diffLayout,
  findOutliers,
  isDistorted,
  isHarmfulOverlap,
  menuVerdict,
  overlapRatio,
  sampleEvenly,
  tapTargetTooSmall,
  viewportHeight,
  viewportKind,
} from './layout-rules';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('overlap', () => {
  it('ratio is relative to the smaller box', () => {
    expect(overlapRatio(box(0, 0, 100, 20), box(10, 4, 100, 20))).toBeCloseTo(0.72, 2);
    expect(overlapRatio(box(0, 0, 10, 10), box(20, 0, 10, 10))).toBe(0);
  });
  it('flags crossing elements but not nesting or touching', () => {
    expect(isHarmfulOverlap(box(0, 0, 100, 20), box(10, 4, 100, 20))).toBe(true);
    expect(isHarmfulOverlap(box(0, 0, 100, 100), box(10, 10, 20, 20))).toBe(false);
    expect(isHarmfulOverlap(box(0, 0, 50, 20), box(50, 0, 50, 20))).toBe(false);
  });
});

describe('image distortion', () => {
  it('flags stretched images beyond 5%', () => {
    expect(isDistorted({ w: 100, h: 100 }, { w: 300, h: 100 })).toBe(true);
    expect(isDistorted({ w: 100, h: 100 }, { w: 104, h: 100 })).toBe(false);
  });
  it('ignores tiny images (icons, spacers)', () => {
    expect(isDistorted({ w: 1, h: 1 }, { w: 20, h: 4 })).toBe(false);
  });
});

describe('findOutliers', () => {
  it('finds the odd one out in a consistent group', () => {
    const r = findOutliers(['4px', '4px', '4px', '4px', '20px']);
    expect(r).toEqual({ dominant: '4px', outliers: [4] });
  });
  it('does nothing for small groups, all-equal groups or no clear majority', () => {
    expect(findOutliers(['4px', '8px', '4px'])).toBeNull();
    expect(findOutliers(['4px', '4px', '4px', '4px'])).toBeNull();
    expect(findOutliers(['4px', '4px', '8px', '8px', '12px'])).toBeNull();
  });
});

describe('sampleEvenly', () => {
  it('keeps first and last and spreads the rest', () => {
    expect(sampleEvenly([320, 360, 375, 390, 414, 440, 768, 1440], 3)).toEqual([320, 414, 1440]);
    expect(sampleEvenly([1, 2], 5)).toEqual([1, 2]);
    expect(sampleEvenly([1, 2, 3], 0)).toEqual([]);
  });
});

describe('viewports and tap targets', () => {
  it('classifies widths', () => {
    expect(viewportKind(375)).toBe('mobile');
    expect(viewportKind(820)).toBe('tablet');
    expect(viewportKind(1366)).toBe('desktop');
    expect(viewportHeight(375)).toBe(800);
  });
  it('applies the 24px WCAG 2.5.8 minimum', () => {
    expect(tapTargetTooSmall(16, 16)).toBe(true);
    expect(tapTargetTooSmall(24, 24)).toBe(false);
    expect(tapTargetTooSmall(100, 20)).toBe(true);
  });
});

describe('diffLayout', () => {
  const base = {
    docHeight: 2000,
    docWidth: 1366,
    clientWidth: 1366,
    visibleIds: ['a', 'b'],
    headings: [],
  };
  it('reports elements missing in the other browser', () => {
    const d = diffLayout(base, { ...base, visibleIds: ['a'] });
    expect(d.map((x) => x.kind)).toEqual(['missing-element']);
  });
  it('reports big height differences only', () => {
    expect(diffLayout(base, { ...base, docHeight: 2100 })).toEqual([]);
    expect(diffLayout(base, { ...base, docHeight: 2600 }).map((x) => x.kind)).toEqual(['height']);
  });
  it('reports overflow that only happens in the other browser', () => {
    expect(diffLayout(base, { ...base, docWidth: 1500 }).map((x) => x.kind)).toEqual(['overflow']);
    const both = { ...base, docWidth: 1500 };
    expect(diffLayout(both, both)).toEqual([]);
  });
});

describe('menuVerdict', () => {
  it('covers every outcome', () => {
    expect(menuVerdict({ linksVisibleBefore: 3, hasToggle: false })).toBe('not-needed');
    expect(menuVerdict({ linksVisibleBefore: 0, hasToggle: false })).toBe('no-toggle');
    expect(menuVerdict({ linksVisibleBefore: 0, hasToggle: true, linksVisibleOpen: 0 })).toBe(
      'does-not-open',
    );
    expect(
      menuVerdict({
        linksVisibleBefore: 0,
        hasToggle: true,
        linksVisibleOpen: 4,
        linksVisibleClosed: 4,
      }),
    ).toBe('does-not-close');
    expect(
      menuVerdict({
        linksVisibleBefore: 0,
        hasToggle: true,
        linksVisibleOpen: 4,
        linksVisibleClosed: 0,
      }),
    ).toBe('ok');
  });
});
