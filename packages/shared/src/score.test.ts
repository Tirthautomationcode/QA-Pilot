import { describe, expect, it } from 'vitest';
import { areaOf, gradeFor, qualityScore, scoreFormulaText } from './score';

const W = { Critical: 15, High: 7, Medium: 3, Low: 1 };

describe('quality score (spec §10)', () => {
  it('is 100 with no bugs and subtracts the weights', () => {
    expect(qualityScore({}, 5, W)).toBe(100);
    expect(qualityScore({ Critical: 1, High: 1, Medium: 1, Low: 1 }, 10, W)).toBe(74);
  });
  it('scales the penalty down for sites with more than 10 pages, never up for small ones', () => {
    expect(qualityScore({ High: 10 }, 5, W)).toBe(30);
    expect(qualityScore({ High: 10 }, 10, W)).toBe(30);
    expect(qualityScore({ High: 10 }, 20, W)).toBe(65);
  });
  it('is clamped to 0–100', () => {
    expect(qualityScore({ Critical: 50 }, 3, W)).toBe(0);
  });
  it('maps scores to grades at the documented boundaries', () => {
    expect(['A', 'B', 'C', 'D', 'F']).toEqual([90, 75, 60, 40, 39].map(gradeFor));
    expect(gradeFor(89)).toBe('B');
    expect(gradeFor(100)).toBe('A');
  });
  it('groups categories into the six areas and prints the formula', () => {
    expect(areaOf('Navigation')).toBe('Functionality');
    expect(areaOf('UI/Visual')).toBe('UI');
    expect(areaOf('SEO')).toBe('Content');
    expect(scoreFormulaText(W)).toContain('Critical×15');
  });
});
