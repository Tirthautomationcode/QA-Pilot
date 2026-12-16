import { describe, expect, it } from 'vitest';
import { severityForImpact, wcagCriterion, wcagLevel } from './axe';

describe('axe mapping', () => {
  it('maps tags to WCAG criteria and levels', () => {
    const tags = ['cat.color', 'wcag2aa', 'wcag143'];
    expect(wcagCriterion(tags)).toBe('1.4.3');
    expect(wcagLevel(tags)).toBe('AA');
    expect(wcagCriterion(['wcag1410', 'wcag21aa'])).toBe('1.4.10');
    expect(wcagCriterion(['wcag258', 'wcag22aa'])).toBe('2.5.8');
    expect(wcagLevel(['wcag2a', 'wcag111'])).toBe('A');
    expect(wcagCriterion(['best-practice'])).toBeUndefined();
  });
  it('applies the spec severity rules', () => {
    expect(severityForImpact('critical', true)).toBe('High');
    expect(severityForImpact('critical', false)).toBe('Medium');
    expect(severityForImpact('serious', true)).toBe('Medium');
    expect(severityForImpact('moderate', true)).toBe('Low');
    expect(severityForImpact('minor', false)).toBe('Low');
  });
});
