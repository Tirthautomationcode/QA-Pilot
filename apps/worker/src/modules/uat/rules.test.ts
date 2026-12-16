import { describe, expect, it } from 'vitest';
import { checkCopyright, findPlaceholders, hasContactInfo } from './rules';

const now = new Date('2026-12-15');

describe('UAT content rules', () => {
  it('finds lorem ipsum and TBD markers but not normal prose', () => {
    expect(findPlaceholders('Lorem ipsum dolor sit amet.')[0]?.quote).toMatch(/Lorem ipsum/);
    expect(findPlaceholders('Pricing: TBD')).toHaveLength(1);
    expect(findPlaceholders('We value details and a todo list app')).toEqual([]);
  });
  it('judges the latest copyright year', () => {
    expect(checkCopyright('© 2019 Test Site', now)).toMatchObject({
      rule: 'stale-copyright',
      kind: 'bug',
    });
    expect(checkCopyright('Copyright 2015-2019 Acme', now)?.quote).toMatch(/2019/);
    expect(checkCopyright('© 2025 Acme', now)).toMatchObject({ kind: 'observation' });
    expect(checkCopyright('© 2026 Acme', now)).toBeNull();
    expect(checkCopyright('© 2031 Acme', now)).toMatchObject({ rule: 'future-copyright' });
    expect(checkCopyright('no year here', now)).toBeNull();
  });
  it('detects contact information', () => {
    expect(hasContactInfo('write to hello@acme.com', [])).toBe(true);
    expect(hasContactInfo('call +1 (555) 123-4567', [])).toBe(true);
    expect(hasContactInfo('nothing', ['/contact'])).toBe(true);
    expect(hasContactInfo('nothing', ['/about'])).toBe(false);
  });
});
