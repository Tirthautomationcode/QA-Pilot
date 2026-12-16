import { describe, expect, it } from 'vitest';
import {
  classifyLinkStatus,
  isExpectedNoOpLabel,
  isReflectedUnescaped,
  looksLikeServerErrorLeak,
  looksLikeSoft404,
  severityForPageStatus,
} from './rules';
import { searchProblem } from './functional';

describe('severityForPageStatus (spec §7.3)', () => {
  it('homepage failures are Critical', () => {
    expect(severityForPageStatus({ status: 500, error: null, isHome: true, isKey: true })).toBe(
      'Critical',
    );
    expect(
      severityForPageStatus({ status: null, error: 'timeout', isHome: true, isKey: true }),
    ).toBe('Critical');
    expect(severityForPageStatus({ status: 404, error: null, isHome: true, isKey: true })).toBe(
      'Critical',
    );
  });
  it('5xx on key pages is Critical, elsewhere High', () => {
    expect(severityForPageStatus({ status: 503, error: null, isHome: false, isKey: true })).toBe(
      'Critical',
    );
    expect(severityForPageStatus({ status: 503, error: null, isHome: false, isKey: false })).toBe(
      'High',
    );
  });
  it('404 is High on key pages and Medium elsewhere', () => {
    expect(severityForPageStatus({ status: 404, error: null, isHome: false, isKey: true })).toBe(
      'High',
    );
    expect(severityForPageStatus({ status: 404, error: null, isHome: false, isKey: false })).toBe(
      'Medium',
    );
  });
});

describe('soft 404 detection', () => {
  it.each([
    ['Page not found', null],
    ['Oops', '404 - Error'],
    [null, "This page doesn't exist"],
    ['Sorry', 'Nothing was found'],
  ])('flags %s / %s', (t, h) => expect(looksLikeSoft404(t, h)).toBe(true));
  it.each([
    ['Home - Acme', 'Welcome'],
    ['Our 2024 results', 'Results'],
    [null, null],
    ['Contact', 'Get in touch'],
  ])('does not flag %s / %s', (t, h) => expect(looksLikeSoft404(t, h)).toBe(false));
});

describe('link classification', () => {
  it('separates broken from unverifiable', () => {
    expect(classifyLinkStatus(200)).toBe('ok');
    expect(classifyLinkStatus(301)).toBe('ok');
    expect(classifyLinkStatus(404)).toBe('broken');
    expect(classifyLinkStatus(410)).toBe('broken');
    expect(classifyLinkStatus(500)).toBe('broken');
    for (const s of [401, 403, 429, 999]) expect(classifyLinkStatus(s)).toBe('unverifiable');
  });
});

describe('reflection and error-leak detection', () => {
  const probe = '<script>qaPilotabcd</script>';
  it('detects unescaped reflection only', () => {
    expect(isReflectedUnescaped(`<p>You searched ${probe}</p>`, probe)).toBe(true);
    expect(
      isReflectedUnescaped('<p>You searched &lt;script&gt;qaPilotabcd&lt;/script&gt;</p>', probe),
    ).toBe(false);
  });
  it('detects raw server errors', () => {
    expect(looksLikeServerErrorLeak('Traceback (most recent call last):\n File "app.py"')).toBe(
      true,
    );
    expect(looksLikeServerErrorLeak('You have an error in your SQL syntax near')).toBe(true);
    expect(looksLikeServerErrorLeak('Welcome to our blog about errors and exceptions')).toBe(false);
  });
});

describe('expected no-op filter', () => {
  it.each(['Copy link', 'Print', 'Share', 'Accept cookies', 'Close'])('ignores "%s"', (l) =>
    expect(isExpectedNoOpLabel(l)).toBe(true),
  );
  it.each(['Learn more', 'Menu', 'Get started', ''])('does not ignore "%s"', (l) =>
    expect(isExpectedNoOpLabel(l)).toBe(false),
  );
});

describe('searchProblem', () => {
  it('flags failures, 5xx, leaks and blank pages', () => {
    expect(searchProblem(null, '', 'net::ERR')).toMatch(/failed/);
    expect(searchProblem(500, 'Internal Server Error page text', null)).toMatch(/500/);
    expect(searchProblem(200, 'Fatal error: Uncaught Exception in foo', null)).toMatch(
      /server error/,
    );
    expect(searchProblem(200, '', null)).toMatch(/blank/);
    expect(searchProblem(200, 'No results found for your query', null)).toBeNull();
  });
});
