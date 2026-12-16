import { randomBytes } from 'node:crypto';
import type { BrowserContext, Page } from 'playwright';
import { USER_AGENT } from '../../browser/pool';
import type { QaWindow } from '../../evidence/page-helpers';
import { safeFetch } from '../../safety';
import { findSearchForms, pathOf, searchUrlFor, sleep, visit } from '../helpers';
import { collectItems } from '../functional/interactions';
import { searchProblem } from '../functional';
import { isReflectedUnescaped, looksLikeServerErrorLeak } from '../rules';
import type { ModuleContext, PageRef, TestModule } from '../types';

const REFLECT_PARAMS = ['q', 's', 'search', 'query', 'name', 'id', 'page', 'keyword'];
const MALFORMED = [
  { param: 'page', value: '-1' },
  { param: 'id', value: 'abc' },
  { param: 'q', value: 'A'.repeat(2000) },
];
const EXTREME_VIEWPORTS = [
  { width: 280, height: 800, label: '280px width' },
  { width: 640, height: 400, label: '200% zoom (≈640px wide)' },
];

export const negativeModule: TestModule = {
  id: 'negative',
  step: 'Negative',
  name: 'Negative testing',
  async run(ctx) {
    await runNegative(ctx);
    return ctx.result();
  },
};

const withParam = (url: string, param: string, value: string) => {
  const u = new URL(url);
  u.searchParams.set(param, value);
  return u.toString();
};

async function rawGet(
  ctx: ModuleContext,
  url: string,
): Promise<{ status: number; html: string; ctype: string } | null> {
  if (!ctx.robotsAllowed(url)) return null;
  try {
    const res = await safeFetch(url, ctx.guard, {
      method: 'GET',
      userAgent: USER_AGENT,
      timeoutMs: 15_000,
    });
    return {
      status: res.status,
      html: (await res.text()).slice(0, 1_500_000),
      ctype: res.headers.get('content-type') ?? '',
    };
  } catch {
    return null;
  }
}

async function runNegative(ctx: ModuleContext): Promise<void> {
  const usable = ctx.pages.filter(
    (p) => !p.error && (p.statusCode ?? 0) < 400 && (!p.contentType || /html/.test(p.contentType)),
  );
  const samples = usable.slice(0, ctx.limits.negativeSamplePages);
  const context = await ctx.newContext();
  try {
    await notFoundPage(ctx, context);
    for (const ref of usable.slice(0, ctx.limits.malformedParamPages)) {
      await ctx.guard.assertActive();
      await malformedParams(ctx, ref);
    }
    for (const ref of samples) {
      await ctx.guard.assertActive();
      await reflection(ctx, context, ref);
    }
    const searchDone = new Set<string>();
    for (const ref of samples) {
      await searchNegatives(ctx, context, ref, searchDone);
      await rapidClicks(ctx, context, ref);
    }
    for (const ref of samples) await formValidation(ctx, context, ref);
  } finally {
    await context.close().catch(() => undefined);
  }
  for (const ref of samples) await extremeViewports(ctx, ref);
}

async function notFoundPage(ctx: ModuleContext, context: BrowserContext): Promise<void> {
  const url = new URL(
    `/qa-pilot-nonexistent-${randomBytes(4).toString('hex')}`,
    ctx.baseUrl,
  ).toString();
  const page = await context.newPage();
  try {
    const v = await visit(page, url);
    const info = await page
      .evaluate(() => ({
        text: (document.body?.innerText ?? '').trim(),
        links: document.querySelectorAll('a[href]').length,
      }))
      .catch(() => ({ text: '', links: 0 }));
    const base = { testingType: 'negative' as const, pageUrl: undefined, viewport: '1366×768' };
    const steps = [`Open ${url} (a URL that does not exist)`];
    const draft = {
      testingType: 'negative' as const,
      fingerprint: 'not-found-handling',
      url,
      pageScreen: 'Non-existent page',
      section: 'Error page',
      stepsToReproduce: steps,
      recheck: { kind: 'not-found', url },
    };
    if (v.status === 200) {
      await ctx.scenario({
        ...base,
        name: 'Unknown URL returns 404',
        status: 'failed',
        details: { status: v.status },
      });
      await ctx.finding(
        {
          ...draft,
          ruleId: 'negative.soft-404',
          title: 'Unknown URLs return HTTP 200 (soft 404)',
          currentBehavior: `A made-up address (${new URL(url).pathname}) answers HTTP 200 instead of 404.`,
          expectedBehavior: 'Unknown addresses return HTTP 404.',
          uxImpact: 'Search engines index junk pages, and broken links go undetected.',
          recommendation: 'Return a real 404 status from the not-found handler.',
          category: 'Functional',
          severity: 'Medium',
        },
        { page },
      );
    } else if ((v.status ?? 0) >= 500 || v.error) {
      await ctx.scenario({
        ...base,
        name: 'Unknown URL returns 404',
        status: 'failed',
        details: { status: v.status, error: v.error },
      });
      await ctx.finding(
        {
          ...draft,
          ruleId: 'negative.not-found-error',
          title: 'Unknown URLs cause a server error',
          currentBehavior: `A made-up address ${v.error ? `fails (${v.error})` : `answers HTTP ${v.status}`}.`,
          expectedBehavior: 'Unknown addresses return a friendly HTTP 404 page.',
          uxImpact: 'Mistyped links show a raw error, which looks broken and unprofessional.',
          recommendation: 'Add a proper 404 handler.',
          category: 'Functional',
          severity: 'High',
        },
        { page },
      );
    } else {
      await ctx.scenario({
        ...base,
        name: 'Unknown URL returns 404',
        status: v.status === 404 || v.status === 410 ? 'passed' : 'failed',
        details: { status: v.status },
      });
      const helpful = info.text.length >= 30 && info.links > 0;
      await ctx.scenario({
        ...base,
        name: '404 page is helpful',
        status: helpful ? 'passed' : 'failed',
        details: { textLength: info.text.length, links: info.links },
      });
      if (!helpful) {
        await ctx.finding(
          {
            ...draft,
            fingerprint: 'not-found-unhelpful',
            ruleId: 'negative.unhelpful-404',
            title: info.text.length < 10 ? '404 page is blank' : '404 page offers no way forward',
            currentBehavior: `The 404 page shows ${info.text.length} characters of text and ${info.links} link(s).`,
            expectedBehavior:
              'The 404 page explains the problem and links back to the home page or main sections.',
            uxImpact:
              'Visitors who land on a missing page have no obvious next step and are likely to leave.',
            recommendation:
              'Add a clear message, a link to the home page, and the main navigation.',
            category: 'Content',
            severity: info.text.length < 10 ? 'Medium' : 'Low',
          },
          { page },
        );
      }
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function malformedParams(ctx: ModuleContext, ref: PageRef): Promise<void> {
  const baseline = await rawGet(ctx, ref.url);
  if (!baseline || baseline.status >= 500) return;
  for (const m of MALFORMED) {
    await ctx.guard.assertActive();
    const url = withParam(ref.url, m.param, m.value);
    const r = await rawGet(ctx, url);
    if (!r) continue;
    const shown = `${m.param}=${m.value.length > 20 ? `${m.value.slice(0, 10)}… (${m.value.length} chars)` : m.value}`;
    const bad = r.status >= 500 || looksLikeServerErrorLeak(r.html.replace(/<[^>]+>/g, ' '));
    await ctx.scenario({
      testingType: 'negative',
      name: `Malformed parameter ${shown} on ${pathOf(ref.url)}`,
      status: bad ? 'failed' : 'passed',
      pageUrl: ref.url,
      details: { status: r.status },
    });
    if (!bad) continue;
    await ctx.finding({
      testingType: 'negative',
      ruleId: 'negative.malformed-param',
      fingerprint: `bad-param:${new URL(ref.url).pathname}:${m.param}`,
      // The page itself, so a re-check probes it again; the probe address is in the steps below.
      url: ref.url,
      pageScreen: ref.title ?? pathOf(ref.url),
      section: 'Page URL',
      title: `Server error for ${shown}`.slice(0, 80),
      currentBehavior: `Opening ${url.length > 200 ? `${url.slice(0, 200)}…` : url} ${r.status >= 500 ? `returns HTTP ${r.status}` : 'shows a raw server error message'}, while the normal address works.`,
      expectedBehavior: 'Invalid parameters are ignored or answered with a friendly 400/404 page.',
      uxImpact:
        'Anyone can trigger errors with a bad link, and raw errors can leak technical details.',
      recommendation: 'Validate query parameters and handle bad values without crashing.',
      category: 'Functional',
      severity: r.status >= 500 ? 'High' : 'Medium',
      stepsToReproduce: [`Open ${url.length > 200 ? `${url.slice(0, 200)}…` : url}`],
      notes: { status: r.status, baselineStatus: baseline.status },
      recheck: { kind: 'http-status-5xx', url },
    });
  }
}

/** Reflected-output check only: report if the probe appears unescaped. Nothing is exploited. */
async function reflection(
  ctx: ModuleContext,
  context: BrowserContext,
  ref: PageRef,
): Promise<void> {
  const token = randomBytes(4).toString('hex');
  const probe = `<script>qaPilot${token}</script>`;
  for (const param of REFLECT_PARAMS)
    await reflectAt(ctx, context, ref, withParam(ref.url, param, probe), probe, param);
}

async function reflectAt(
  ctx: ModuleContext,
  context: BrowserContext,
  ref: PageRef,
  url: string,
  probe: string,
  param: string,
): Promise<void> {
  await ctx.guard.assertActive();
  const r = await rawGet(ctx, url);
  if (!r || !/html/i.test(r.ctype)) return;
  const hit = isReflectedUnescaped(r.html, probe);
  const where = new URL(url).pathname;
  await ctx.scenario({
    testingType: 'negative',
    name: `Script-like input is escaped (?${param}=) on ${where}`,
    status: hit ? 'failed' : 'passed',
    pageUrl: ref.url,
    details: { status: r.status },
  });
  if (!hit) return;
  const i = r.html.indexOf(probe);
  const page = await context.newPage();
  try {
    await visit(page, url);
    await ctx.finding(
      {
        testingType: 'negative',
        ruleId: 'negative.reflected-input',
        fingerprint: `reflected-input:${where}:${param}`,
        url,
        pageScreen: pathOf(url),
        section: `URL parameter "${param}"`,
        title: `Unescaped input reflected in page (?${param}=)`,
        currentBehavior: `The text sent in ?${param}= comes back in the page HTML exactly as typed, including <script> tags.`,
        expectedBehavior: 'User input is HTML-escaped before being shown.',
        uxImpact:
          "This can allow cross-site scripting (XSS): attackers could run code in a visitor's browser, steal sessions or deface the page.",
        recommendation:
          'Escape all user-supplied values for the context they are printed in (HTML, attribute, JavaScript) or use a templating engine that does so by default.',
        category: 'Security',
        severity: 'Critical',
        confidence: 0.9,
        stepsToReproduce: [
          `Open ${url}`,
          'View the page source and search for the <script> text above',
        ],
        notes: { snippet: r.html.slice(Math.max(0, i - 60), i + probe.length + 60), request: url },
        recheck: { kind: 'reflection', url, probe },
      },
      { page },
    );
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function searchNegatives(
  ctx: ModuleContext,
  context: BrowserContext,
  ref: PageRef,
  done: Set<string>,
): Promise<void> {
  const page = await context.newPage();
  try {
    const v = await visit(page, ref.url);
    if (v.error) return;
    for (const form of await findSearchForms(page)) {
      if (done.has(form.formSelector)) continue;
      done.add(form.formSelector);
      const token = randomBytes(4).toString('hex');
      const probe = `<script>qaPilot${token}</script>`;
      const probeUrl = await searchUrlFor(page, form, probe);
      if (probeUrl) await reflectAt(ctx, context, ref, probeUrl, probe, form.inputName);
      for (const term of [
        { label: 'whitespace-only term', value: '   ' },
        { label: 'very long term', value: 'long '.repeat(100) },
        { label: 'quotes and brackets', value: `'"\\<>&%` },
      ]) {
        const url = await searchUrlFor(page, form, term.value);
        if (!url) continue;
        const sp = await context.newPage();
        try {
          const r = await visit(sp, url);
          const text = r.error
            ? ''
            : await sp.evaluate(() => document.body?.innerText ?? '').catch(() => '');
          const problem = searchProblem(r.status, text, r.error);
          await ctx.scenario({
            testingType: 'negative',
            name: `Search with ${term.label}`,
            status: problem ? 'failed' : 'passed',
            pageUrl: ref.url,
            details: { status: r.status },
          });
          if (problem) {
            await ctx.finding(
              {
                testingType: 'negative',
                ruleId: 'negative.search-error',
                fingerprint: `search-error:${term.label}`,
                url: ref.url,
                section: 'Search',
                selector: form.inputSelector,
                title: `Search fails for ${term.label}`,
                currentBehavior: `Searching for a ${term.label} leads to ${url.slice(0, 200)}, where ${problem}.`,
                expectedBehavior: 'Unusual search input is handled gracefully.',
                uxImpact:
                  'Search breaks for some input, which frustrates visitors and may expose technical details.',
                recommendation:
                  'Sanitise and validate search input; show a friendly message instead of errors.',
                category: 'Functional',
                severity: (r.status ?? 0) >= 500 ? 'High' : 'Medium',
                stepsToReproduce: [`Open ${ref.url}`, `Search for a ${term.label}`],
                recheck: { kind: 'http-status', url },
              },
              { page: sp },
            );
          }
        } finally {
          await sp.close().catch(() => undefined);
        }
      }
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}

const dialogCount = (p: Page) =>
  p
    .evaluate(
      () =>
        Array.from(
          document.querySelectorAll('[role=dialog], dialog[open], .modal.show, .modal.open'),
        ).filter((e) => (window as unknown as QaWindow).__qa.visible(e)).length,
    )
    .catch(() => 0);

/** Repeated rapid clicks on safe buttons: look for duplicate dialogs or script errors. */
async function rapidClicks(
  ctx: ModuleContext,
  context: BrowserContext,
  ref: PageRef,
): Promise<void> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => void d.dismiss().catch(() => undefined));
  page.on('popup', (p) => void p.close().catch(() => undefined));
  try {
    const v = await visit(page, ref.url);
    if (v.error) return;
    const items = (await collectItems(page, 40))
      .filter((i) => i.tag === 'button' || i.tag === 'summary')
      .slice(0, ctx.limits.rapidClickButtons);
    for (const item of items) {
      await ctx.guard.assertActive();
      errors.length = 0;
      const dialogsBefore = await dialogCount(page);
      let clicks = 0;
      for (let i = 0; i < 5; i++) {
        const r = await ctx.guard
          .safeClick(page.locator(item.selector), { timeout: 1500 })
          .catch(() => ({ clicked: false as const, blocked: false, reason: 'failed' }));
        if (!r.clicked) break;
        clicks++;
      }
      if (clicks < 2) {
        await visit(page, ref.url);
        continue;
      }
      await sleep(400);
      const dialogsAfter = await dialogCount(page);
      const dup = dialogsAfter - dialogsBefore > 1;
      const broke = errors.length > 0;
      await ctx.scenario({
        testingType: 'negative',
        name: `Rapid clicks on "${item.label || item.selector}" (${clicks}×)`,
        status: dup || broke ? 'failed' : 'passed',
        pageUrl: ref.url,
        details: { dialogsBefore, dialogsAfter, errors: errors.slice(0, 3) },
      });
      if (dup || broke) {
        await ctx.finding(
          {
            testingType: 'negative',
            ruleId: dup ? 'negative.duplicate-dialogs' : 'negative.rapid-click-errors',
            fingerprint: `rapid-click:${item.selector}`,
            url: ref.url,
            section: 'Page content',
            selector: item.selector,
            title: dup
              ? `Rapid clicks open ${dialogsAfter - dialogsBefore} stacked dialogs`
              : 'Rapid clicks cause script errors',
            currentBehavior: dup
              ? `Clicking "${item.label || item.selector}" ${clicks} times quickly leaves ${dialogsAfter} dialogs open at once.`
              : `Clicking "${item.label || item.selector}" ${clicks} times quickly raises script errors: ${errors[0]}`,
            expectedBehavior: 'Repeated clicks are ignored or toggle the element cleanly.',
            uxImpact:
              'Impatient or double-clicking visitors can end up with a broken, cluttered page state.',
            recommendation:
              'Debounce or disable the control while its action is in progress and guard against opening the same dialog twice.',
            category: 'Functional',
            severity: 'Medium',
            stepsToReproduce: [
              `Open ${ref.url}`,
              `Click "${item.label || item.selector}" ${clicks} times in quick succession`,
            ],
            notes: { errors: errors.slice(0, 3), dialogsBefore, dialogsAfter },
            recheck: { kind: 'rapid-click', url: ref.url, selector: item.selector },
          },
          { page },
        );
      }
      await visit(page, ref.url);
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}

interface FieldState {
  selector: string;
  type: string;
  name: string;
  nativeInvalid: boolean;
  ariaInvalid: boolean;
  messageVisible: boolean;
  described: boolean;
}

const INVALID: Record<string, string> = {
  email: 'not-an-email',
  tel: 'abc-not-a-phone',
  url: 'not a url',
};

/** Types invalid values and blurs; never presses Enter and never submits. */
async function formValidation(
  ctx: ModuleContext,
  context: BrowserContext,
  ref: PageRef,
): Promise<void> {
  const page = await context.newPage();
  try {
    const v = await visit(page, ref.url);
    if (v.error) return;
    const selectors = await page.evaluate(() => {
      const w = window as unknown as QaWindow;
      return Array.from(
        document.querySelectorAll<HTMLInputElement>(
          'form input[type=email], form input[type=tel], form input[type=url]',
        ),
      )
        .filter(
          (i) =>
            w.__qa.visible(i) && !i.disabled && !i.closest('[role=search]') && i.type !== 'search',
        )
        .slice(0, 6)
        .map((i) => ({ selector: w.__qa.selector(i), type: i.type }));
    });
    for (const f of selectors) {
      await ctx.guard.assertActive();
      const loc = page.locator(f.selector).first();
      await loc.fill(INVALID[f.type] ?? 'x', { timeout: 3000 }).catch(() => undefined);
      await loc.evaluate((el) => (el as HTMLElement).blur()).catch(() => undefined);
      await sleep(300);
      const s: FieldState | null = await page.evaluate((sel) => {
        const w = window as unknown as QaWindow;
        const el = document.querySelector<HTMLInputElement>(sel);
        if (!el) return null;
        const form = el.closest('form');
        const msgSel =
          '[role=alert], .error, .invalid, .invalid-feedback, .field-error, [class*=error]';
        const near = Array.from((form ?? document).querySelectorAll<HTMLElement>(msgSel)).some(
          (m) => w.__qa.visible(m) && (m.innerText ?? '').trim().length > 0,
        );
        const describedBy = el.getAttribute('aria-describedby');
        return {
          selector: sel,
          type: el.type,
          name: el.name || el.id,
          nativeInvalid: !el.validity.valid,
          ariaInvalid: el.getAttribute('aria-invalid') === 'true',
          messageVisible: near,
          described: !!describedBy && !!document.getElementById(describedBy.split(' ')[0] ?? ''),
        };
      }, f.selector);
      if (!s) continue;
      const handled = s.nativeInvalid || s.ariaInvalid || s.messageVisible;
      await ctx.scenario({
        testingType: 'negative',
        name: `Invalid ${s.type} value is flagged: ${s.name || s.selector} on ${pathOf(ref.url)}`,
        status: handled ? 'passed' : 'failed',
        pageUrl: ref.url,
        details: { ...s },
      });
      if (!handled) {
        await ctx.finding(
          {
            testingType: 'negative',
            ruleId: 'negative.no-client-validation',
            fingerprint: `no-validation:${pathOf(ref.url)}:${s.name}`,
            url: ref.url,
            section: 'Form',
            selector: s.selector,
            title: `${s.type} field accepts invalid input without a message`.slice(0, 80),
            currentBehavior: `Typing "${INVALID[s.type]}" in the ${s.type} field "${s.name}" and leaving it shows no error message and the field is not marked invalid.`,
            expectedBehavior: 'Invalid input is flagged immediately with a clear message.',
            uxImpact:
              'Visitors only learn about mistakes after submitting (if at all), which causes failed submissions and lost leads.',
            recommendation: `Add validation (for example type="${s.type}" with a pattern, or script-based checks) and show an error message linked with aria-describedby.`,
            category: 'Functional',
            severity: 'Low',
            confidence: 0.85,
            stepsToReproduce: [
              `Open ${ref.url}`,
              `Type "${INVALID[s.type]}" into "${s.name}"`,
              'Move focus out of the field (do not submit)',
            ],
            recheck: { kind: 'form-validation', url: ref.url, selector: s.selector },
          },
          { page },
        );
      } else if (!s.nativeInvalid && !s.ariaInvalid && s.messageVisible && !s.described) {
        await ctx.finding(
          {
            testingType: 'negative',
            ruleId: 'negative.validation-not-accessible',
            fingerprint: `validation-a11y:${pathOf(ref.url)}:${s.name}`,
            url: ref.url,
            section: 'Form',
            selector: s.selector,
            title: 'Validation message is not linked to its field',
            currentBehavior: `An error appears for "${s.name}", but the field has no aria-invalid or aria-describedby connection to it.`,
            expectedBehavior: 'Error messages are programmatically associated with their field.',
            uxImpact: 'Screen-reader users are not told which field is wrong or why.',
            recommendation:
              'Set aria-invalid="true" and point aria-describedby to the error message element.',
            category: 'Accessibility',
            severity: 'Low',
            wcagCriterion: '3.3.1',
            stepsToReproduce: [
              `Open ${ref.url}`,
              `Type an invalid value into "${s.name}" and leave the field`,
            ],
            recheck: { kind: 'form-validation', url: ref.url, selector: s.selector },
          },
          { page },
        );
      }
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function extremeViewports(ctx: ModuleContext, ref: PageRef): Promise<void> {
  for (const vp of EXTREME_VIEWPORTS) {
    await ctx.guard.assertActive();
    const context = await ctx.newContext({ width: vp.width, height: vp.height });
    try {
      const page = await context.newPage();
      const v = await visit(page, ref.url);
      if (v.error) continue;
      const o = await page.evaluate(() => {
        const w = window as unknown as QaWindow;
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        if (overflow <= 1) return { overflow: 0, selector: '', tag: '' };
        let culprit: Element | null = null;
        let max = window.innerWidth + 1;
        for (const el of Array.from(document.body.querySelectorAll('*')).slice(0, 2000)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.right > max && w.__qa.visible(el)) {
            max = r.right;
            culprit = el;
          }
        }
        return {
          overflow,
          selector: culprit ? w.__qa.selector(culprit) : '',
          tag: culprit ? (culprit as Element).tagName.toLowerCase() : '',
        };
      });
      const viewport = `${vp.width}×${vp.height}`;
      await ctx.scenario({
        testingType: 'negative',
        name: `No horizontal scroll at ${vp.label} on ${pathOf(ref.url)}`,
        status: o.overflow > 0 ? 'failed' : 'passed',
        pageUrl: ref.url,
        viewport,
        details: { overflowPx: o.overflow },
      });
      if (o.overflow > 0) {
        await ctx.finding(
          {
            testingType: 'negative',
            ruleId: 'negative.extreme-viewport-overflow',
            fingerprint: `h-overflow:${o.selector || pathOf(ref.url)}`,
            url: ref.url,
            pageScreen: ref.title ?? pathOf(ref.url),
            section: o.tag ? `<${o.tag}> element` : 'Page layout',
            selector: o.selector || undefined,
            viewport,
            title: `Page scrolls sideways at ${vp.label}`,
            currentBehavior: `At ${viewport} the page is ${o.overflow}px wider than the screen${o.selector ? `; the element ${o.selector} extends past the edge` : ''}.`,
            expectedBehavior:
              'Content reflows to fit the width without horizontal scrolling (WCAG 1.4.10).',
            uxImpact:
              'Visitors on very small screens or with 200% zoom must scroll in two directions, which makes reading hard.',
            recommendation:
              'Use fluid widths (max-width: 100%) and allow wide content to wrap or scroll inside its own container.',
            category: 'Responsive',
            severity: 'Low',
            wcagCriterion: '1.4.10',
            stepsToReproduce: [
              `Open ${ref.url} with a ${viewport} window`,
              'Try to scroll horizontally',
            ],
            notes: { overflowPx: o.overflow },
            recheck: { kind: 'h-overflow', url: ref.url, width: vp.width, height: vp.height },
          },
          { page },
        );
      }
    } finally {
      await context.close().catch(() => undefined);
    }
  }
}
