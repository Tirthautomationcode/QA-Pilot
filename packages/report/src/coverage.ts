import { TESTING_TYPES, type TestingType } from '@qa-pilot/shared';
import type { CoverageRow } from './types';

export const TYPE_NAMES: Record<TestingType, string> = {
  smoke: 'Smoke testing',
  functional: 'Functional testing',
  e2e: 'End-to-end testing',
  ui: 'UI / Visual testing',
  'cross-browser': 'Cross-browser & responsive',
  api: 'API testing (passive)',
  regression: 'Regression testing',
  performance: 'Performance testing',
  uat: 'User acceptance testing',
  negative: 'Negative testing',
  accessibility: 'Accessibility testing',
};

const NOTES: Record<TestingType, string> = {
  smoke: 'Page availability, status codes, titles, console errors and key assets.',
  functional:
    'Links, buttons, menus, search and read-only interactions. Forms are never submitted.',
  e2e: 'Key user journeys built from the navigation; each stops before any submit.',
  ui: 'Layout, alignment, images, fonts and style consistency, plus AI visual review when on.',
  'cross-browser':
    'Layout checks across the selected browsers and viewports, menu and tap targets.',
  api: 'Network and console traffic of normal page use; only safe requests are made.',
  regression: 'Compares with the previous run of the same site.',
  performance: 'Core Web Vitals, request weights and Lighthouse on sampled pages.',
  uat: 'Content, clarity and trust review as a first-time visitor.',
  negative: 'Invalid URLs and inputs, typed but never submitted.',
  accessibility: 'axe-core (WCAG 2.2 AA), keyboard use and page structure.',
};

interface Counts {
  scenarios: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
}

/** One row per testing type, including types that were not selected or produced nothing (so gaps are visible). */
export function buildCoverage(
  selected: string[],
  byType: Map<string, Counts>,
  browsers: string[],
): CoverageRow[] {
  return TESTING_TYPES.map((type) => {
    const c = byType.get(type) ?? { scenarios: 0, passed: 0, failed: 0, blocked: 0, skipped: 0 };
    let notes = NOTES[type];
    if (!selected.includes(type)) notes = 'Not selected for this run.';
    else if (type === 'regression' && c.scenarios === 0)
      notes = 'No earlier run of this site to compare with.';
    else if (c.scenarios === 0)
      notes = `${NOTES[type]} No scenarios were produced (nothing applicable on this site).`;
    else if (type === 'cross-browser') notes += ` Browsers: ${browsers.join(', ')}.`;
    if (c.skipped > 0 && selected.includes(type))
      notes += ` ${c.skipped} scenario(s) were skipped because of errors or limits.`;
    return { type, name: TYPE_NAMES[type], ...c, notes };
  });
}
