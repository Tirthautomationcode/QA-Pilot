import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { classifyBugs, parseEnvironments, type BugLite } from './classify';
import { findDrift, type ComponentPrint, type PagePrints } from './drift';
import { diffImages } from './visual';

const c = (hash: string, height = 80): ComponentPrint => ({ hash, width: 1366, height });
const page = (
  url: string,
  header: ComponentPrint | null,
  footer: ComponentPrint | null = c('f'),
): PagePrints => ({
  url,
  components: { header, nav: c('n'), footer },
});

describe('shared component drift', () => {
  it('flags a page whose header differs or is missing, against the usual one', () => {
    const d = findDrift([
      page('/a', c('h')),
      page('/b', c('h')),
      page('/c', c('h')),
      page('/d', c('other')),
      page('/e', null),
    ]);
    expect(d.map((x) => `${x.url}:${x.component}:${x.kind}`)).toEqual([
      '/d:header:differs',
      '/e:header:missing',
    ]);
    expect(d[0]!.detail).toContain('3 of 5');
  });
  it('flags a clearly different height but ignores 4px of noise', () => {
    const pages = [
      page('/a', c('h', 80)),
      page('/b', c('h', 82)),
      page('/c', c('h', 80)),
      page('/d', c('h', 140)),
    ];
    expect(findDrift(pages).map((x) => x.url)).toEqual(['/d']);
  });
  it('flags nothing with fewer than 3 pages or without a clear majority', () => {
    expect(findDrift([page('/a', c('h')), page('/b', c('x'))])).toEqual([]);
    expect(
      findDrift([page('/a', c('1')), page('/b', c('2')), page('/c', c('3')), page('/d', c('4'))]),
    ).toEqual([]);
  });
});

const png = (w: number, h: number, fill: [number, number, number], dot?: [number, number]) => {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    p.data[i * 4] = fill[0];
    p.data[i * 4 + 1] = fill[1];
    p.data[i * 4 + 2] = fill[2];
    p.data[i * 4 + 3] = 255;
  }
  if (dot)
    for (let y = dot[1]; y < dot[1] + 10; y++)
      for (let x = dot[0]; x < dot[0] + 10; x++) {
        const k = (y * w + x) * 4;
        p.data[k] = 255;
        p.data[k + 1] = 0;
        p.data[k + 2] = 0;
      }
  return PNG.sync.write(p);
};

describe('visual diff (pixelmatch)', () => {
  it('reports no difference for identical images', () => {
    expect(
      diffImages(png(50, 50, [255, 255, 255]), png(50, 50, [255, 255, 255])).changedPixels,
    ).toBe(0);
  });
  it('measures a changed area', () => {
    const d = diffImages(png(100, 100, [255, 255, 255]), png(100, 100, [255, 255, 255], [10, 10]));
    expect(d.changedPixels).toBe(100);
    expect(d.ratio).toBeCloseTo(0.01);
    expect(PNG.sync.read(d.png).width).toBe(100);
  });
  it('counts extra height as changed and says the size changed', () => {
    const d = diffImages(png(50, 50, [255, 255, 255]), png(50, 80, [255, 255, 255]));
    expect(d.sizeChanged).toBe(true);
    expect(d.changedPixels).toBeGreaterThan(0);
  });
});

const bug = (fingerprint: string, o: Partial<BugLite> = {}): BugLite => ({
  fingerprint,
  testingType: 'smoke',
  url: 'http://s/a',
  affectedPages: [],
  ...o,
});
const ctx = {
  ranTypes: new Set(['smoke', 'ui']),
  pagesNow: new Set(['http://s/a', 'http://s/b']),
  previousMode: 'standard',
  currentMode: 'standard',
};

describe('baseline classification', () => {
  it('sorts bugs into new, still open and fixed', () => {
    const r = classifyBugs([bug('x'), bug('y')], [bug('y'), bug('z')], ctx);
    expect([...r.newOnes]).toEqual(['x']);
    expect([...r.stillOpen]).toEqual(['y']);
    expect(r.fixed.map((b) => b.fingerprint)).toEqual(['z']);
  });
  it('does not claim a bug is fixed when this run could not have found it again', () => {
    const r = classifyBugs(
      [],
      [bug('a', { testingType: 'uat' }), bug('b', { url: 'http://s/gone' }), bug('c')],
      ctx,
    );
    expect(r.fixed.map((b) => b.fingerprint)).toEqual(['c']);
    expect(r.notRechecked.map((b) => b.fingerprint)).toEqual(['a', 'b']);
    const shallow = classifyBugs([], [bug('c')], { ...ctx, currentMode: 'quick' });
    expect(shallow.fixed).toEqual([]);
    expect(shallow.notRechecked).toHaveLength(1);
  });
});

describe('environment coverage', () => {
  const ctx = {
    ranTypes: new Set(['ui']),
    pagesNow: new Set(['https://x.test/']),
    previousMode: 'standard',
    currentMode: 'standard',
    widthsNow: new Set([1366, 390]),
    browsersNow: new Set(['chromium']),
  };
  const bug = (widths: number[], browsers: string[]) => ({
    fingerprint: 'fp',
    testingType: 'ui',
    url: 'https://x.test/',
    affectedPages: [],
    widths,
    browsers,
  });
  it('is fixed when every environment of the bug was tested again', () => {
    expect(classifyBugs([], [bug([1366, 390], ['chromium'])], ctx).fixed).toHaveLength(1);
  });
  it('is not re-checked when the bug was seen at a viewport that was not tested now', () => {
    const c = classifyBugs([], [bug([768], ['chromium'])], ctx);
    expect(c.fixed).toHaveLength(0);
    expect(c.notRechecked).toHaveLength(1);
  });
  it('is not re-checked when the bug was seen in a browser that was not tested now', () => {
    expect(classifyBugs([], [bug([1366], ['firefox'])], ctx).notRechecked).toHaveLength(1);
  });
  it('always-probed widths and unknown environments do not block', () => {
    expect(classifyBugs([], [bug([280, 640], [])], ctx).fixed).toHaveLength(1);
    expect(classifyBugs([], [bug([], [])], ctx).fixed).toHaveLength(1);
  });
  it('parses labels', () => {
    expect(parseEnvironments(['1366×768', '390×800'], ['chromium · 1366×768'])).toEqual({
      widths: [1366, 390],
      browsers: ['chromium'],
    });
  });
});
