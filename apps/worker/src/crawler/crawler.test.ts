import { describe, expect, it } from 'vitest';
import { normalizeCrawlUrl, parseSitemap } from './urls';

describe('normalizeCrawlUrl', () => {
  it('resolves, strips hash and trailing slash, lowercases host', () => {
    expect(normalizeCrawlUrl('/a/b/#x', 'https://Example.com/start')).toBe(
      'https://example.com/a/b',
    );
    expect(normalizeCrawlUrl('https://example.com/')).toBe('https://example.com/');
  });
  it('rejects non-http schemes and binary assets', () => {
    for (const u of [
      'mailto:a@b.c',
      'tel:123',
      'javascript:void(0)',
      'https://x.test/a.pdf',
      'https://x.test/i.PNG',
    ])
      expect(normalizeCrawlUrl(u)).toBeNull();
  });
});

describe('parseSitemap', () => {
  it('reads urlset and sitemapindex', () => {
    expect(
      parseSitemap(
        '<urlset><url><loc>https://a.test/x</loc></url><url><loc> https://a.test/y </loc></url></urlset>',
      ).urls,
    ).toEqual(['https://a.test/x', 'https://a.test/y']);
    expect(
      parseSitemap(
        '<sitemapindex><sitemap><loc>https://a.test/s1.xml</loc></sitemap></sitemapindex>',
      ).sitemaps,
    ).toEqual(['https://a.test/s1.xml']);
  });
});
