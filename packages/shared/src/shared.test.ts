import { describe, expect, it } from 'vitest';
import { BUG_COLUMNS, CreateRunInputSchema, RunConfigSchema, normalizeUrl, loadEnv } from './index';

describe('normalizeUrl', () => {
  it('lowercases host and strips bare trailing slash and hash', () => {
    expect(normalizeUrl('HTTPS://Example.COM/#x')).toMatchObject({
      ok: true,
      url: 'https://example.com',
    });
  });
  it('keeps paths', () => {
    expect(normalizeUrl('https://example.com/a/')).toMatchObject({
      ok: true,
      url: 'https://example.com/a/',
    });
  });
  it.each([
    '',
    'ftp://example.com',
    'not a url',
    'https://user:pw@example.com',
    'https://bad_host',
  ])('rejects %j', (v) => expect(normalizeUrl(v).ok).toBe(false));
});

describe('schemas', () => {
  it('has exactly 12 ordered bug columns', () => {
    expect(BUG_COLUMNS).toHaveLength(12);
    expect(BUG_COLUMNS[0]).toBe('ID');
    expect(BUG_COLUMNS[11]).toBe('Attachments');
  });
  it('applies run config defaults', () => {
    const c = RunConfigSchema.parse({});
    expect(c.maxPages).toBe(30);
    expect(c.viewports).toHaveLength(13);
    expect(c.testingTypes).toHaveLength(11);
  });
  it('requires authorization', () => {
    expect(CreateRunInputSchema.safeParse({ url: 'https://example.com' }).success).toBe(false);
    expect(
      CreateRunInputSchema.safeParse({ url: 'https://example.com', authorized: true }).success,
    ).toBe(true);
  });
  it('loads env defaults', () => {
    expect(loadEnv({}).AI_PROVIDER).toBe('claude-cli');
  });
});
