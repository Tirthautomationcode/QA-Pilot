import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import type { ModuleContext, PageRef, TestModule } from '../types';
import { scanLayout, settle } from '../ui/scan';
import { runAxe } from './axe';
import { backwardJumps, missingIndicators, tabThrough } from './keyboard';
import { a11yFinding, reportAxe, scenarioFor, type A11yTarget } from './report';
import {
  collectHeadings,
  enlargeText,
  headingIssues,
  runningAnimationsUnderReducedMotion,
} from './structure';

export const accessibilityModule: TestModule = {
  id: 'accessibility',
  step: 'Accessibility',
  name: 'Accessibility testing (WCAG 2.2 AA)',
  async run(ctx) {
    await runA11y(ctx);
    return ctx.result();
  },
};

const DESKTOP = { width: 1366, height: 768 };
const MOBILE = { width: 375, height: 800 };

async function runA11y(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.a11yPages);
  for (const [viewport, subset] of [
    [DESKTOP, pages],
    [MOBILE, pages.slice(0, ctx.limits.a11yMobilePages)],
  ] as const) {
    const context = await ctx.newContext(viewport);
    try {
      await mapPool(
        subset,
        2,
        async (ref) => {
          await ctx.guard.assertActive();
          const page = await context.newPage();
          try {
            const v = await visit(page, ref.url);
            if (v.error || (v.status !== null && v.status >= 400)) return;
            await settle(page);
            const t: A11yTarget = { ctx, page, ref, viewport, isKey: ref.depth <= 1 };
            await reportAxe(t, await runAxe(page));
            if (viewport === DESKTOP) {
              await checkHeadings(t);
              await checkKeyboard(t);
              await checkReducedMotion(t);
              await checkTextResize(t); // last: it changes the page
            }
          } finally {
            await page.close().catch(() => undefined);
          }
        },
        (ref: PageRef, err) => {
          void ctx.scenario({
            testingType: 'accessibility',
            name: `Accessibility checks: ${pathOf(ref.url)}`,
            status: 'skipped',
            pageUrl: ref.url,
            details: { error: err instanceof Error ? err.message : String(err) },
          });
        },
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }
}

async function checkHeadings(t: A11yTarget): Promise<void> {
  const issues = headingIssues(await collectHeadings(t.page));
  await scenarioFor(
    t,
    'Heading hierarchy is logical',
    issues.noH1 || issues.skips.length > 0 || issues.multipleH1,
  );
  for (const s of issues.skips.slice(0, 3))
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.heading-skip',
        fingerprint: `a11y:heading-skip:${s.to.selector}`,
        section: `Heading "${s.to.text}"`,
        title: `Heading level skipped: h${s.from.level} → h${s.to.level} "${s.to.text}"`.slice(
          0,
          80,
        ),
        currentBehavior: `"${s.to.text}" is an h${s.to.level} directly after the h${s.from.level} "${s.from.text}", skipping ${s.to.level - s.from.level - 1} level(s).`,
        expectedBehavior: 'Headings go down one level at a time (h1 → h2 → h3).',
        uxImpact:
          'Screen-reader users navigate by headings; skipped levels make the page structure confusing.',
        recommendation: `Use h${s.from.level + 1} here and style it with CSS if it should look smaller.`,
        severity: 'Low',
        wcagCriterion: '1.3.1',
        selector: s.to.selector,
        confidence: 0.9,
      }),
      { page: t.page },
    );
  if (issues.noH1)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.no-h1',
        fingerprint: `a11y:no-h1:${t.ref.url}`,
        section: 'Page headings',
        title: 'Page has no h1 heading',
        currentBehavior: 'The page has headings but none of them is an h1.',
        expectedBehavior: 'Each page has one h1 that names the page.',
        uxImpact:
          'Screen-reader users cannot jump to the main title, and search engines get a weaker signal.',
        recommendation: 'Add an h1 that describes the page.',
        severity: 'Low',
        wcagCriterion: '1.3.1',
        confidence: 0.9,
      }),
      { page: t.page },
    );
  if (issues.multipleH1)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.multiple-h1',
        fingerprint: `a11y:multiple-h1:${t.ref.url}`,
        section: 'Page headings',
        title: 'Page has more than one h1 heading',
        currentBehavior: 'More than one h1 is visible on the page.',
        expectedBehavior: 'One h1 names the page; sections use h2 and below.',
        uxImpact: 'The page outline is less clear for screen-reader users.',
        recommendation: 'Keep one h1 and turn the others into h2.',
        severity: 'Low',
        kind: 'observation',
        confidence: 0.6,
        wcagCriterion: '1.3.1',
      }),
      { page: t.page },
    );
}

async function checkKeyboard(t: A11yTarget): Promise<void> {
  const k = await tabThrough(t.page, 60);
  await scenarioFor(t, 'Keyboard: focus never gets stuck', k.stuckAt !== null, {
    stops: k.stops.length,
    focusable: k.focusableCount,
  });
  if (k.stuckAt)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.keyboard-trap',
        fingerprint: `a11y:keyboard-trap:${k.stuckAt.selector}`,
        section: `Element ${k.stuckAt.selector}`,
        title: `Keyboard focus is stuck on ${k.stuckAt.label || k.stuckAt.selector}`.slice(0, 80),
        currentBehavior: `Pressing Tab repeatedly keeps focus on ${k.stuckAt.selector}; the rest of the page cannot be reached with the keyboard.`,
        expectedBehavior: 'Tab always moves focus on, and focus can leave every component.',
        uxImpact:
          'Keyboard and screen-reader users are trapped and cannot use the rest of the page.',
        recommendation:
          'Do not cancel the Tab key in key handlers; if a dialog traps focus, provide Escape and a close button.',
        severity: 'High',
        wcagCriterion: '2.1.2',
        selector: k.stuckAt.selector,
        confidence: 0.85,
        notes: { sequence: k.stops.map((s) => s.selector) },
      }),
      { page: t.page },
    );

  const noRing = missingIndicators(k.stops);
  await scenarioFor(t, 'Keyboard: focus is visible', noRing.length > 0, {
    checked: k.stops.length,
  });
  if (noRing.length)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.no-focus-indicator',
        fingerprint: `a11y:focus-indicator:${noRing[0]!.selector}`,
        section: `Element ${noRing[0]!.selector}`,
        title:
          `No visible focus indicator on ${noRing.length} element(s), e.g. ${noRing[0]!.label || noRing[0]!.selector}`.slice(
            0,
            80,
          ),
        currentBehavior: `When tabbed to, ${noRing.length} element(s) look exactly the same as unfocused (no outline, shadow or colour change): ${noRing
          .slice(0, 5)
          .map((s) => s.selector)
          .join(', ')}.`,
        expectedBehavior: 'The element with keyboard focus is clearly visible.',
        uxImpact: 'Keyboard users cannot tell where they are on the page.',
        recommendation:
          'Remove outline: none, or replace it with a clearly visible :focus-visible style.',
        severity: 'Medium',
        wcagCriterion: '2.4.7',
        selector: noRing[0]!.selector,
        confidence: 0.8,
        notes: { elements: noRing.slice(0, 10).map((s) => s.selector) },
      }),
      { page: t.page },
    );

  const jumps = backwardJumps(k.stops);
  await scenarioFor(t, 'Keyboard: focus order follows the layout', jumps >= 3, {
    backwardJumps: jumps,
  });
  if (jumps >= 3)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.focus-order',
        fingerprint: `a11y:focus-order:${t.ref.url}`,
        section: 'Tab order',
        title: `Tab order jumps back up the page ${jumps} times`,
        currentBehavior: `While tabbing, focus moved far upward ${jumps} times, which suggests the tab order does not follow the visual order.`,
        expectedBehavior: 'Focus moves through the page in a logical, visual order.',
        uxImpact: 'Keyboard users lose their place.',
        recommendation:
          'Remove positive tabindex values and make the DOM order match the visual order.',
        severity: 'Low',
        kind: 'observation',
        confidence: 0.6,
        wcagCriterion: '2.4.3',
      }),
      { page: t.page },
    );

  const needsSkip = !k.firstIsSkipLink && (k.beforeMain ?? 0) >= 5;
  await scenarioFor(t, 'Keyboard: a skip link bypasses repeated navigation', needsSkip, {
    beforeMain: k.beforeMain,
  });
  if (needsSkip)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.no-skip-link',
        fingerprint: 'a11y:no-skip-link',
        section: 'Header',
        title: `No skip link before ${k.beforeMain} navigation controls`,
        currentBehavior: `${k.beforeMain} focusable controls come before the main content and the first Tab stop is not a "skip to content" link.`,
        expectedBehavior:
          'A skip link (or equivalent landmarks) lets keyboard users jump past repeated navigation.',
        uxImpact: 'Keyboard users must tab through the whole menu on every page.',
        recommendation:
          'Add a visually-hidden-until-focused "Skip to main content" link as the first element.',
        severity: 'Low',
        kind: 'observation', // landmarks also satisfy 2.4.1, so this is a recommendation
        confidence: 0.6,
        wcagCriterion: '2.4.1',
        notes: { beforeMain: k.beforeMain },
      }),
      { page: t.page },
    );
}

async function checkReducedMotion(t: A11yTarget): Promise<void> {
  const moving = await runningAnimationsUnderReducedMotion(t.page);
  await scenarioFor(t, 'Respects prefers-reduced-motion', moving.length > 0, {
    animations: moving,
  });
  if (moving.length)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.ignores-reduced-motion',
        fingerprint: `a11y:reduced-motion:${moving[0]}`,
        section: `Element ${moving[0]}`,
        title: `Animation keeps running with reduced motion on (${moving.length})`,
        currentBehavior: `With prefers-reduced-motion: reduce, ${moving.length} infinite animation(s) still run: ${moving.join(', ')}.`,
        expectedBehavior: 'Non-essential animation stops when the visitor asks for reduced motion.',
        uxImpact:
          'Constant motion can cause dizziness or distraction for people with vestibular disorders.',
        recommendation:
          'Wrap animations in @media (prefers-reduced-motion: no-preference) or disable them under reduce.',
        severity: 'Low',
        kind: 'observation', // 2.3.3 is level AAA
        confidence: 0.7,
        wcagCriterion: '2.3.3',
        selector: moving[0],
      }),
      { page: t.page },
    );
}

async function checkTextResize(t: A11yTarget): Promise<void> {
  const before = await scanLayout(t.page);
  const effect = await enlargeText(t.page);
  if (effect.after < effect.before * 1.5) {
    await t.ctx.scenario({
      testingType: 'accessibility',
      name: `Text can be resized to 200%: ${pathOf(t.ref.url)}`,
      status: 'skipped',
      pageUrl: t.ref.url,
      details: {
        reason: 'Font sizes are fixed in pixels, so root font-size scaling had no effect.',
        ...effect,
      },
    });
    return;
  }
  const after = await scanLayout(t.page);
  const known = new Set(before.clipped.map((c) => c.selector));
  const newlyClipped = after.clipped.filter((c) => c.axis === 'x' && !known.has(c.selector));
  const newOverflow =
    after.metrics.docWidth > after.metrics.clientWidth + 1 &&
    before.metrics.docWidth <= before.metrics.clientWidth + 1;
  await scenarioFor(
    t,
    'Text can be resized to 200% without loss',
    newlyClipped.length > 0 || newOverflow,
    {
      newlyClipped: newlyClipped.map((c) => c.selector),
      newOverflow,
    },
  );
  for (const c of newlyClipped.slice(0, 3))
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.text-resize-clipped',
        fingerprint: `a11y:text-resize:${c.selector}`,
        section: `Element ${c.selector}`,
        title: `Text is cut off when enlarged to 200%: ${c.label || c.selector}`.slice(0, 80),
        currentBehavior: `At 200% text size the element shows ${c.visible}px of ${c.total}px and hides the rest (overflow: hidden).`,
        expectedBehavior: 'Text can be enlarged to 200% without losing content or functionality.',
        uxImpact: 'People who enlarge text lose part of the content.',
        recommendation:
          'Use min-height/auto height or allow wrapping instead of fixed sizes with overflow: hidden.',
        severity: 'Medium',
        wcagCriterion: '1.4.4',
        selector: c.selector,
        confidence: 0.8,
      }),
      { page: t.page },
    );
  if (newOverflow)
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: 'a11y.text-resize-overflow',
        fingerprint: `a11y:text-resize-overflow:${after.offscreen[0]?.selector ?? 'page'}`,
        section: after.offscreen[0] ? `Element ${after.offscreen[0].selector}` : 'Page layout',
        title: 'Page scrolls sideways when text is enlarged to 200%',
        currentBehavior: `At 200% text size the page is ${after.metrics.docWidth}px wide in a ${after.metrics.clientWidth}px viewport.`,
        expectedBehavior: 'Enlarged text reflows without horizontal scrolling.',
        uxImpact: 'People who enlarge text must scroll sideways to read each line.',
        recommendation: 'Use relative units and allow content to wrap.',
        severity: 'Medium',
        wcagCriterion: '1.4.4',
        selector: after.offscreen[0]?.selector,
        confidence: 0.75,
      }),
      { page: t.page },
    );
}
