import type { Page } from 'playwright';
import { qaConfig } from '../../config';
import { pathOf } from '../rules';
import type { ModuleContext, PageRef } from '../types';
import { blockingTime, type PageMeasure } from './measure';
import { isOversizedImage, isUncompressed } from './thresholds';

export interface Header {
  contentType?: string;
  contentEncoding?: string;
}

const kb = (n: number) => `${Math.round(n / 1024)} KB`;
const base = (ctx: ModuleContext, ref: PageRef) => ({
  testingType: 'performance' as const,
  url: ref.url,
  pageScreen: ref.title ?? pathOf(ref.url),
  category: 'Performance' as const,
  confidence: 1,
  stepsToReproduce: [
    `Open ${ref.url} in ${ctx.device()}`,
    'Open DevTools › Network and look at the asset',
  ],
});

/** Asset-level checks from measured numbers only: size, compression, blocking, request count, long tasks. */
export async function reportAssets(
  ctx: ModuleContext,
  page: Page,
  ref: PageRef,
  m: PageMeasure,
  headers: Map<string, Header>,
): Promise<void> {
  const p = qaConfig.performance;
  const path = pathOf(ref.url);
  const bytesOf = (r: { decodedBytes: number; transferBytes: number }) =>
    r.decodedBytes || r.transferBytes;
  const rows: { name: string; ok: boolean; details: Record<string, unknown> }[] = [];
  const add = (name: string, ok: boolean, details: Record<string, unknown>) =>
    rows.push({ name, ok, details });

  const imgs = m.resources.filter((r) => /^image\//.test(headers.get(r.url)?.contentType ?? ''));
  const large = imgs.filter((r) => bytesOf(r) > p.largeImageBytes);
  add('Images are under 300 KB', large.length === 0, {
    largest: large.map((r) => [r.url, bytesOf(r)]),
  });
  for (const r of large.slice(0, 5)) {
    const size = bytesOf(r);
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'perf.large-image',
        fingerprint: `perf:large-image:${r.url}`,
        section: `Image ${pathOf(r.url)}`,
        title: `Image is ${kb(size)}: ${pathOf(r.url)}`.slice(0, 80),
        currentBehavior: `${r.url} is ${kb(size)} (limit ${kb(p.largeImageBytes)}).`,
        expectedBehavior: `Images are under ${kb(p.largeImageBytes)}, resized and compressed for the web.`,
        uxImpact: 'Large images slow the page down, especially on mobile connections.',
        recommendation:
          'Resize the image to the size it is displayed at and use a modern format (WebP/AVIF) with compression.',
        severity: size > p.veryLargeImageBytes ? 'Medium' : 'Low',
        notes: { bytes: size, url: r.url },
        recheck: { kind: 'resource-size', url: ref.url, asset: r.url },
      },
      { page },
    );
  }

  const oversized = m.images.filter((i) => {
    const res = m.resources.find((r) => r.url === i.src);
    return res && isOversizedImage(i.natural, i.displayedW, bytesOf(res));
  });
  add('Images are not served much larger than displayed', oversized.length === 0, {
    images: oversized,
  });
  for (const i of oversized.slice(0, 5)) {
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'perf.oversized-image',
        fingerprint: `perf:oversized-image:${i.src}`,
        section: `Image ${pathOf(i.src)}`,
        title: `Image is much larger than shown: ${pathOf(i.src)}`.slice(0, 80),
        currentBehavior: `${i.src} is ${i.natural.w}px wide but displayed at ${i.displayedW}px.`,
        expectedBehavior:
          'Images are served at roughly the size they are displayed (use srcset for different screens).',
        uxImpact: 'Visitors download pixels they never see.',
        recommendation:
          'Provide appropriately sized versions (srcset/sizes) instead of one very large image.',
        severity: 'Low',
        notes: { natural: i.natural, displayedW: i.displayedW },
      },
      { page },
    );
  }

  const unc = m.resources.filter((r) =>
    isUncompressed({ ...headers.get(r.url), decodedBytes: r.decodedBytes }),
  );
  add('Text assets are compressed', unc.length === 0, {
    assets: unc.map((r) => [r.url, r.decodedBytes]),
  });
  for (const r of unc.slice(0, 5)) {
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'perf.uncompressed-asset',
        fingerprint: `perf:uncompressed:${r.url}`,
        section: `Asset ${pathOf(r.url)}`,
        title: `Asset is sent uncompressed (${kb(r.decodedBytes)}): ${pathOf(r.url)}`.slice(0, 80),
        currentBehavior: `${r.url} (${headers.get(r.url)?.contentType}) is ${kb(r.decodedBytes)} with no Content-Encoding header.`,
        expectedBehavior: 'Text assets are served with gzip or brotli compression.',
        uxImpact: 'The file takes several times longer to download than necessary.',
        recommendation:
          'Enable gzip/brotli compression on the server or CDN for text-based assets.',
        severity: 'Low',
        notes: { bytes: r.decodedBytes, type: headers.get(r.url)?.contentType },
        recheck: { kind: 'resource-size', url: ref.url, asset: r.url },
      },
      { page },
    );
  }

  const blocking = m.resources.filter((r) => r.blocking);
  add('Few render-blocking resources', blocking.length <= 3, {
    blocking: blocking.map((r) => r.url),
  });
  if (blocking.length > 3)
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'perf.render-blocking',
        fingerprint: `perf:render-blocking:${ref.url}`,
        section: 'Page <head>',
        title: `${blocking.length} render-blocking resources`,
        currentBehavior: `${blocking.length} scripts/stylesheets block the first paint: ${blocking
          .slice(0, 5)
          .map((r) => pathOf(r.url))
          .join(', ')}.`,
        expectedBehavior: 'Only critical CSS blocks rendering; scripts use defer/async.',
        uxImpact: 'Visitors see a blank page until all of these files have loaded.',
        recommendation:
          'Add defer/async to scripts, inline critical CSS and load the rest asynchronously.',
        severity: 'Low',
        kind: 'observation',
        confidence: 0.7,
        notes: { urls: blocking.map((r) => r.url) },
      },
      { page },
    );

  const requests = m.resources.length + 1;
  add(`At most ${p.maxRequests} requests`, requests <= p.maxRequests, { requests });
  if (requests > p.maxRequests)
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'perf.too-many-requests',
        fingerprint: `perf:requests:${ref.url}`,
        section: 'Page load',
        title: `Page makes ${requests} requests`,
        currentBehavior: `Loading ${path} made ${requests} network requests (limit ${p.maxRequests}).`,
        expectedBehavior: `A page needs at most about ${p.maxRequests} requests.`,
        uxImpact: 'Many requests slow the load, especially on high-latency mobile networks.',
        recommendation:
          'Bundle or lazy-load scripts, styles and images, and remove unused third-party tags.',
        severity: 'Low',
        notes: { requests },
      },
      { page },
    );

  const tbt = blockingTime(m.longTasksMs);
  add(`Main thread blocked under ${p.longTaskBlockingMs} ms`, tbt <= p.longTaskBlockingMs, {
    blockingMs: tbt,
    longTasks: m.longTasksMs.length,
  });
  if (tbt > p.longTaskBlockingMs)
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'perf.long-tasks',
        fingerprint: `perf:long-tasks:${ref.url}`,
        section: 'JavaScript',
        title: `Main thread blocked for ${tbt} ms by long tasks`,
        currentBehavior: `${m.longTasksMs.length} long task(s) (over 50 ms) blocked the main thread for ${tbt} ms beyond the 50 ms budget (limit ${p.longTaskBlockingMs} ms).`,
        expectedBehavior: 'JavaScript work is split into short tasks so the page stays responsive.',
        uxImpact: 'Taps and clicks feel laggy while the page is busy.',
        recommendation:
          'Split long tasks, defer non-critical scripts and remove unused JavaScript.',
        severity: 'Low',
        notes: { blockingMs: tbt, tasks: m.longTasksMs.slice(0, 20) },
      },
      { page },
    );

  for (const r of rows)
    await ctx.scenario({
      testingType: 'performance',
      name: `${r.name}: ${path}`,
      status: r.ok ? 'passed' : 'failed',
      pageUrl: ref.url,
      details: r.details,
    });
}
