import type { Page } from 'playwright';
import { qaConfig } from '../../config';
import { pathOf } from '../rules';
import type { FindingDraft, ModuleContext, PageRef } from '../types';
import type { Entry, Recording } from './collect';
import {
  classifyStatus,
  isCorsMessage,
  isIgnorableConsole,
  isMixedContent,
  isMixedContentMessage,
  normalizeMessage,
  parseJson,
  pathKey,
  severityForFailure,
  shouldValidateJson,
} from './rules';

const isFetch = (e: Entry) => e.resourceType === 'xhr' || e.resourceType === 'fetch';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const kb = (n: number) => `${Math.round(n / 1024)} KB`;

const base = (ctx: ModuleContext, ref: PageRef) => ({
  testingType: 'api' as const,
  url: ref.url,
  pageScreen: ref.title ?? pathOf(ref.url),
  confidence: 1,
  stepsToReproduce: [
    `Open ${ref.url} in ${ctx.device()}`,
    'Open DevTools › Network (and Console) and reload the page',
  ],
});

const snippet = (e: Entry) => ({
  method: e.method,
  url: e.url,
  status: e.status,
  durationMs: e.durationMs,
  sizeBytes: e.sizeBytes,
  contentType: e.contentType,
  failed: e.failed,
  responseStart: e.body?.slice(0, 200),
});

/** One scenario per check; findings only for what was actually observed. */
export async function reportRecording(
  ctx: ModuleContext,
  page: Page,
  ref: PageRef,
  rec: Recording,
  hasPassword: boolean,
): Promise<void> {
  const path = pathOf(ref.url);
  const p = qaConfig.performance;
  // Requests we aborted on purpose (mutating methods) are Blocked scenarios, not API failures.
  const seen = rec.entries.filter((e) => SAFE.has(e.method));
  const calls = seen.filter(isFetch);
  const check = (name: string, bad: number, details: Record<string, unknown> = {}) =>
    ctx.scenario({
      testingType: 'api',
      name: `${name}: ${path}`,
      status: bad ? 'failed' : 'passed',
      pageUrl: ref.url,
      details: { observed: calls.length, ...details },
    });

  // 1. Failed requests (XHR/fetch) and failed scripts/stylesheets
  const failures = seen.filter(
    (e) =>
      (isFetch(e) || e.resourceType === 'script' || e.resourceType === 'stylesheet') &&
      (e.failed
        ? !/ERR_ABORTED/.test(e.failed)
        : classifyStatus(e.status ?? 200) !== 'ok' && classifyStatus(e.status ?? 200) !== 'auth'),
  );
  await check('XHR/fetch requests succeed', failures.length, { failures: failures.map(snippet) });
  for (const e of failures.slice(0, 5)) {
    const cls = e.failed ? 'network' : classifyStatus(e.status ?? 0);
    const sev = severityForFailure(cls);
    if (!sev) continue;
    const what = e.failed ? `fails (${e.failed})` : `returns HTTP ${e.status}`;
    const asset = !isFetch(e);
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: asset ? 'api.failed-resource' : 'api.failed-request',
        fingerprint: `api-failed:${e.method}:${pathKey(e.url)}:${e.failed ?? e.status}`,
        section: `${asset ? e.resourceType : 'API'} ${pathOf(e.url)}`,
        title:
          `${asset ? 'Resource' : 'API request'} ${e.failed ? 'fails' : `returns ${e.status}`}: ${pathOf(e.url)}`.slice(
            0,
            80,
          ),
        currentBehavior: `${e.method} ${e.url} ${what}.`,
        expectedBehavior: `${asset ? 'Scripts and stylesheets load' : 'API calls succeed'} (HTTP 2xx).`,
        uxImpact: asset
          ? 'Part of the page may be unstyled or non-functional.'
          : 'Content or features that depend on this call do not work or show errors.',
        recommendation:
          'Check the server logs for this endpoint and fix the failing request or its caller.',
        category: asset ? 'Functional' : 'API',
        severity: sev,
        notes: { request: snippet(e) },
        recheck: { kind: 'http-status', url: e.url },
      },
      { page },
    );
  }

  // 2. Slow requests
  const slow = calls.filter((e) => (e.durationMs ?? 0) >= p.slowRequestMs);
  await check(`API calls answer within ${p.slowRequestMs / 1000}s`, slow.length, {
    slow: slow.map(snippet),
  });
  for (const e of slow.slice(0, 3))
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'api.slow-request',
        fingerprint: `api-slow:${pathKey(e.url)}`,
        section: `API ${pathOf(e.url)}`,
        title:
          `Slow API call (${((e.durationMs ?? 0) / 1000).toFixed(1)} s): ${pathOf(e.url)}`.slice(
            0,
            80,
          ),
        currentBehavior: `${e.method} ${e.url} took ${e.durationMs} ms (limit ${p.slowRequestMs} ms).`,
        expectedBehavior: `API calls answer within ${p.slowRequestMs / 1000} seconds.`,
        uxImpact: 'The page shows spinners or stale content while it waits.',
        recommendation:
          'Profile the endpoint (database queries, upstream calls) and add caching or pagination.',
        category: 'API',
        severity: (e.durationMs ?? 0) >= p.veryslowRequestMs ? 'Medium' : 'Low',
        notes: { request: snippet(e), limitMs: p.slowRequestMs },
        recheck: { kind: 'api-timing', url: e.url },
      },
      { page },
    );

  // 3. Invalid JSON
  const badJson = calls.filter(
    (e) =>
      e.body !== undefined &&
      (e.status ?? 0) < 400 &&
      shouldValidateJson(e.contentType, e.body) &&
      !parseJson(e.body).ok,
  );
  await check('API responses are valid JSON', badJson.length);
  for (const e of badJson.slice(0, 3)) {
    const err = parseJson(e.body ?? '');
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'api.invalid-json',
        fingerprint: `api-json:${pathKey(e.url)}`,
        section: `API ${pathOf(e.url)}`,
        title: `API returns invalid JSON: ${pathOf(e.url)}`.slice(0, 80),
        currentBehavior: `${e.method} ${e.url} answered HTTP ${e.status} (${e.contentType ?? 'no content type'}) with a body that is not valid JSON${err.ok ? '' : `: ${err.error}`}.`,
        expectedBehavior: 'JSON endpoints return well-formed JSON.',
        uxImpact: 'The page cannot read the response, so the feature that needs it breaks.',
        recommendation:
          'Fix the serializer or error handling so the endpoint always returns valid JSON.',
        category: 'API',
        severity: 'Medium',
        notes: { request: snippet(e) },
        recheck: { kind: 'api-json', url: e.url },
      },
      { page },
    );
  }

  // 4. Very large payloads
  const big = calls.filter((e) => (e.sizeBytes ?? 0) > p.largePayloadBytes);
  await check(`API payloads are under ${kb(p.largePayloadBytes)}`, big.length);
  for (const e of big.slice(0, 3))
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'api.large-payload',
        fingerprint: `api-large:${pathKey(e.url)}`,
        section: `API ${pathOf(e.url)}`,
        title: `Very large API response (${kb(e.sizeBytes ?? 0)}): ${pathOf(e.url)}`.slice(0, 80),
        currentBehavior: `${e.method} ${e.url} returned ${kb(e.sizeBytes ?? 0)} (limit ${kb(p.largePayloadBytes)}).`,
        expectedBehavior: 'API responses are paginated or trimmed to what the page needs.',
        uxImpact: 'Large responses slow the page and use up mobile data.',
        recommendation: 'Paginate, filter fields, or compress the response.',
        category: 'API',
        severity: 'Low',
        notes: { request: snippet(e), limitBytes: p.largePayloadBytes },
      },
      { page },
    );

  // 5. Mixed content (any sub-request, plus the browser's own console message)
  const mixed = [
    ...new Set([
      ...seen.filter((e) => isMixedContent(ref.url, e.url)).map((e) => e.url),
      ...rec.console.filter((c) => isMixedContentMessage(c.text)).map((c) => c.text),
    ]),
  ];
  await check('No mixed content', mixed.length);
  if (mixed.length)
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'api.mixed-content',
        fingerprint: `mixed-content:${pathOf(ref.url)}`,
        section: 'Page resources',
        title: `Insecure http:// resources on an https:// page (${mixed.length})`,
        currentBehavior: `The secure page requests ${mixed.length} resource(s) over plain http: ${mixed.slice(0, 3).join('; ')}.`,
        expectedBehavior: 'Every resource on an https page is loaded over https.',
        uxImpact:
          'Browsers block or warn about the content, and it can be tampered with in transit.',
        recommendation: 'Change the resource URLs to https:// (or protocol-relative).',
        category: 'Security',
        severity: hasPassword ? 'Critical' : 'Medium',
        notes: { urls: mixed.slice(0, 10), hasPasswordField: hasPassword },
      },
      { page },
    );

  // 6. CORS
  const cors = rec.console.filter((c) => isCorsMessage(c.text));
  await check('No CORS errors', cors.length);
  if (cors.length)
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: 'api.cors-error',
        fingerprint: `cors:${normalizeMessage(cors[0]!.text)}`,
        section: 'Cross-origin requests',
        title: 'Cross-origin request blocked by CORS policy',
        currentBehavior: cors[0]!.text,
        expectedBehavior: 'Cross-origin calls the page makes are allowed by the server.',
        uxImpact: 'The feature that needs this data silently fails for visitors.',
        recommendation:
          'Send the correct Access-Control-Allow-Origin header for this origin, or call the API from the same origin.',
        category: 'API',
        severity: 'Medium',
        notes: { console: cors.slice(0, 5) },
      },
      { page },
    );

  // 7. Console: uncaught exceptions, errors, warnings
  const errors = rec.console.filter(
    (c) =>
      c.type === 'error' &&
      !isIgnorableConsole(c.text) &&
      !isCorsMessage(c.text) &&
      !isMixedContentMessage(c.text),
  );
  const warnings = rec.console.filter(
    (c) => c.type === 'warning' && !isIgnorableConsole(c.text) && !isMixedContentMessage(c.text),
  );
  const groups: {
    rule: string;
    title: string;
    lines: string[];
    sev: FindingDraft['severity'];
    kind: 'bug' | 'observation';
    scenario: string;
    bad: number;
  }[] = [
    {
      rule: 'api.uncaught-exception',
      title: 'JavaScript exception on the page',
      lines: rec.pageErrors,
      sev: 'Medium',
      kind: 'bug',
      scenario: 'No uncaught exceptions or unhandled rejections',
      bad: rec.pageErrors.length,
    },
    {
      rule: 'api.console-error',
      title: 'Console errors on the page',
      lines: errors.map((c) => c.text),
      sev: 'Low',
      kind: 'bug',
      scenario: 'No console errors',
      bad: errors.length,
    },
    {
      rule: 'api.console-warning',
      title: 'Console warnings on the page',
      lines: warnings.map((c) => c.text),
      sev: 'Low',
      kind: 'observation',
      scenario: 'No console warnings',
      bad: warnings.length,
    },
  ];
  for (const g of groups) {
    await check(g.scenario, g.bad);
    if (!g.lines.length) continue;
    const uniq = [...new Set(g.lines)];
    await ctx.finding(
      {
        ...base(ctx, ref),
        ruleId: g.rule,
        fingerprint: `console:${g.rule}:${normalizeMessage(uniq[0]!)}`,
        section: 'Browser console',
        title: `${g.title}: ${uniq[0]!}`.slice(0, 80),
        currentBehavior: `${uniq.length} distinct message(s) while loading ${path}: ${uniq
          .slice(0, 5)
          .map((m) => `"${m.slice(0, 120)}"`)
          .join('; ')}.`,
        expectedBehavior: 'The page loads without JavaScript errors.',
        uxImpact: 'Script errors usually mean something on the page does not work as intended.',
        recommendation:
          'Open the browser console on this page, fix the failing script and handle rejected promises.',
        category: 'API',
        severity: g.sev,
        kind: g.kind,
        confidence: g.kind === 'observation' ? 0.6 : 0.9,
        notes: {
          messages: uniq.slice(0, 10),
          sources: rec.console.slice(0, 5).map((c) => c.source),
        },
        recheck: { kind: 'console', url: ref.url, rule: g.rule },
      },
      { page },
    );
  }
}
