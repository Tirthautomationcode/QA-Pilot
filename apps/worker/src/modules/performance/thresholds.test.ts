import { describe, expect, it } from 'vitest';
import {
  bandText,
  formatMetric,
  isOversizedImage,
  isUncompressed,
  rate,
  verdictFor,
} from './thresholds';

describe('Google bands', () => {
  it('rates LCP at the documented boundaries', () => {
    expect(rate('lcp', 2500)).toBe('good');
    expect(rate('lcp', 2501)).toBe('needs-improvement');
    expect(rate('lcp', 4000)).toBe('needs-improvement');
    expect(rate('lcp', 4001)).toBe('poor');
  });
  it('rates CLS, INP, TTFB and TBT', () => {
    expect(rate('cls', 0.1)).toBe('good');
    expect(rate('cls', 0.26)).toBe('poor');
    expect(rate('inp', 500)).toBe('needs-improvement');
    expect(rate('ttfb', 1801)).toBe('poor');
    expect(rate('tbt', 200)).toBe('good');
  });
  it('rates the Lighthouse score upside down', () => {
    expect(rate('score', 90)).toBe('good');
    expect(rate('score', 89)).toBe('needs-improvement');
    expect(rate('score', 49)).toBe('poor');
  });
});

describe('verdicts', () => {
  it('poor Core Web Vital is Medium, other poor metrics Low, needs-improvement an observation', () => {
    expect(verdictFor('lcp', 'poor')).toEqual({ severity: 'Medium', kind: 'bug' });
    expect(verdictFor('ttfb', 'poor')).toEqual({ severity: 'Low', kind: 'bug' });
    expect(verdictFor('fcp', 'needs-improvement')).toEqual({
      severity: 'Low',
      kind: 'observation',
    });
    expect(verdictFor('lcp', 'good')).toBeNull();
  });
  it('formats measured numbers with their bands', () => {
    expect(formatMetric('lcp', 3120)).toBe('3.12 s');
    expect(formatMetric('cls', 0.1234)).toBe('0.123');
    expect(formatMetric('score', 71.4)).toBe('71/100');
    expect(bandText('lcp')).toBe('good ≤ 2.50 s, poor > 4.00 s');
    expect(bandText('score')).toBe('good ≥ 90/100, poor < 50/100');
  });
});

describe('asset checks', () => {
  it('flags large text assets served without compression only', () => {
    const big = 200 * 1024;
    expect(isUncompressed({ contentType: 'application/javascript', decodedBytes: big })).toBe(true);
    expect(
      isUncompressed({ contentType: 'text/css', contentEncoding: 'br', decodedBytes: big }),
    ).toBe(false);
    expect(isUncompressed({ contentType: 'text/html', decodedBytes: 2000 })).toBe(false);
    expect(isUncompressed({ contentType: 'image/png', decodedBytes: big })).toBe(false);
  });
  it('flags images served much larger than displayed', () => {
    expect(isOversizedImage({ w: 2000, h: 1000 }, 400, 500_000)).toBe(true);
    expect(isOversizedImage({ w: 2000, h: 1000 }, 400, 20_000)).toBe(false);
    expect(isOversizedImage({ w: 500, h: 300 }, 400, 500_000)).toBe(false);
  });
});
