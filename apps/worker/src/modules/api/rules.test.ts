import { describe, expect, it } from 'vitest';
import {
  classifyStatus,
  isCorsMessage,
  isIgnorableConsole,
  isMixedContent,
  jsonShape,
  normalizeMessage,
  parseJson,
  responsesConsistent,
  severityForFailure,
  shouldValidateJson,
} from './rules';

describe('status classes', () => {
  it('treats 401/403 as expected, 5xx and network errors as Medium, 4xx as Low', () => {
    expect(classifyStatus(200)).toBe('ok');
    expect(classifyStatus(401)).toBe('auth');
    expect(classifyStatus(404)).toBe('client-error');
    expect(classifyStatus(503)).toBe('server-error');
    expect(severityForFailure('server-error')).toBe('Medium');
    expect(severityForFailure('network')).toBe('Medium');
    expect(severityForFailure('client-error')).toBe('Low');
    expect(severityForFailure('auth')).toBeNull();
  });
});

describe('JSON validation', () => {
  it('validates declared JSON and undeclared bodies that look like JSON', () => {
    expect(shouldValidateJson('application/json', 'oops')).toBe(true);
    expect(shouldValidateJson(undefined, '{"a":1}')).toBe(true);
    expect(shouldValidateJson('text/html', '{"a":1}')).toBe(false);
    expect(shouldValidateJson('image/png', '')).toBe(false);
  });
  it('detects broken JSON', () => {
    expect(parseJson('{"a":').ok).toBe(false);
    expect(parseJson('{"a":1}').ok).toBe(true);
  });
  it('compares structure, not values', () => {
    expect(jsonShape('{"b":1,"a":2}')).toBe('{a,b}');
    expect(jsonShape('[1,2]')).toBe('array');
    expect(
      responsesConsistent({ status: 200, body: '{"t":1}' }, { status: 200, body: '{"t":2}' }),
    ).toBe(true);
    expect(responsesConsistent({ status: 200, body: '{"t":1}' }, { status: 500, body: 'x' })).toBe(
      false,
    );
    expect(
      responsesConsistent({ status: 200, body: '{"t":1}' }, { status: 200, body: '{"u":1}' }),
    ).toBe(false);
  });
});

describe('message helpers', () => {
  it('recognises CORS and mixed content', () => {
    expect(
      isCorsMessage(
        "Access to fetch at 'https://a' from origin 'https://b' has been blocked by CORS policy",
      ),
    ).toBe(true);
    expect(isCorsMessage('TypeError: x is not a function')).toBe(false);
    expect(isMixedContent('https://a.com/', 'http://a.com/x.js')).toBe(true);
    expect(isMixedContent('http://a.com/', 'http://a.com/x.js')).toBe(false);
  });
  it('drops console noise that the network log already covers', () => {
    expect(
      isIgnorableConsole(
        'Failed to load resource: the server responded with a status of 404 (Not Found)',
      ),
    ).toBe(true);
    expect(isIgnorableConsole('Uncaught TypeError: boom')).toBe(false);
  });
  it('normalizes volatile parts', () => {
    expect(normalizeMessage('Error 504 at https://x.com/a?b=1 id 3f9a8c7d6e')).toBe(
      'Error # at <url> id <id>',
    );
  });
});
