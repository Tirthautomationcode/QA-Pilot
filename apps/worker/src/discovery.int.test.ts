import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { startFixture, hits } from '../../../fixtures/test-site/server.mjs';
import { BrowserPool } from './browser/pool';
import { crawl, type DiscoveredPage } from './crawler/crawler';
import { SafetyGuard, type BlockedEvent } from './safety';

let fixture: { server: import('node:http').Server; url: string };
beforeAll(async () => {
  fixture = (await startFixture(0)) as typeof fixture;
});
afterAll(() => {
  fixture.server.close();
});

describe('discovery against the fixture site', () => {
  it('crawls safely: finds pages, honours robots, never submits or POSTs', async () => {
    const blocked: BlockedEvent[] = [];
    const robotsBlocked: string[] = [];
    const guard = new SafetyGuard({ allowPrivateTargets: true, onBlocked: (e) => blocked.push(e) });
    const pool = new BrowserPool(guard);
    const pages: DiscoveredPage[] = [];
    try {
      const result = await crawl(
        {
          startUrl: fixture.url,
          maxPages: 30,
          maxDepth: 3,
          respectRobots: true,
          concurrency: 2,
          delayMs: 10,
          pageTimeoutMs: 15000,
        },
        {
          guard,
          newContext: () => pool.newContext('chromium'),
          onPage: async (p) => {
            pages.push(p);
          },
          onEvent: () => undefined,
          onBlocked: async (name) => {
            robotsBlocked.push(name);
          },
        },
      );
      const paths = result.pages.map((p) => new URL(p.url).pathname).sort();
      expect(paths).toEqual(
        expect.arrayContaining([
          '/',
          '/about',
          '/services',
          '/services/audit',
          '/services/consulting',
          '/contact',
          '/team/lead',
          '/hidden-from-nav',
          '/broken-link',
          '/soft-404-page',
        ]),
      );
      expect(result.sitemapUrls).toBe(2);
      expect(result.robotsFound).toBe(true);
      expect(result.pages.find((p) => p.url.endsWith('/broken-link'))?.statusCode).toBe(404);
      expect(result.pages.find((p) => p.url.endsWith('/soft-404-page'))?.statusCode).toBe(200);
      expect(
        result.pages.find((p) => p.url === fixture.url + '/' || new URL(p.url).pathname === '/')
          ?.title,
      ).toBe('Home - Test Site');
      // payment URLs are never visited
      expect(paths).not.toContain('/checkout');
      expect(robotsBlocked.some((n) => n.includes('/checkout'))).toBe(true);
      // robots.txt respected
      expect(hits.robotsDisallowedVisited).toBe(0);
      expect(robotsBlocked.some((n) => n.includes('/private/secret'))).toBe(true);
      // production safety: nothing was submitted or posted
      expect(hits.postContact).toBe(0);
      expect(hits.posts).toEqual([]);
    } finally {
      await pool.close();
    }
  });

  it('blocks a real form submission attempt at the network layer and via the click guard', async () => {
    const blocked: BlockedEvent[] = [];
    const guard = new SafetyGuard({ allowPrivateTargets: true, onBlocked: (e) => blocked.push(e) });
    const pool = new BrowserPool(guard);
    try {
      const ctx = await pool.newContext('chromium');
      const page = await ctx.newPage();
      await page.goto(`${fixture.url}/contact`);
      // Click guard refuses the submit button.
      const r = await guard.safeClick(page.locator('button[type=submit]'));
      expect(r.clicked).toBe(false);
      // Even a raw, unguarded submit (simulating a bug elsewhere) is stopped by network interception.
      await page
        .evaluate(() => (document.getElementById('contact-form') as HTMLFormElement).submit())
        .catch(() => undefined);
      await page.waitForTimeout(500);
      expect(hits.postContact).toBe(0);
      expect(blocked.map((b) => b.kind)).toEqual(expect.arrayContaining(['click', 'request']));
      expect(
        blocked.every((b) => b.blockedReason === 'Blocked – Production Safety Restriction'),
      ).toBe(true);
    } finally {
      await pool.close();
    }
  });

  it('rejects the fixture when private targets are not allowed (SSRF)', async () => {
    const guard = new SafetyGuard({ allowPrivateTargets: false });
    await expect(guard.assertPublicUrl(fixture.url)).rejects.toThrow(/private|reserved/i);
    expect((fixture.server.address() as AddressInfo).port).toBeGreaterThan(0);
  });
});
