import type { BrowserContext, Page } from 'playwright';
import type { QaWindow } from '../../evidence/page-helpers';
import { pathOf, sleep, visit } from '../helpers';
import { isExpectedNoOpLabel } from '../rules';
import type { ModuleContext, PageRef } from '../types';

export interface Item {
  selector: string;
  label: string;
  tag: string;
  inNav: boolean;
}

const CLICKABLE =
  'button, [role=button], [role=tab], [role=menuitem], [role=switch], summary, input[type=button], [aria-expanded], [aria-haspopup], [onclick], a[href="#"], a[href=""], a[href^="javascript:"]';

export function collectItems(page: Page, max: number): Promise<Item[]> {
  return page.evaluate(
    ({ sel, max }) => {
      const w = window as unknown as QaWindow;
      const seen = new Set<string>();
      const out: { selector: string; label: string; tag: string; inNav: boolean }[] = [];
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
        if (
          !w.__qa.visible(el) ||
          (el as HTMLButtonElement).disabled ||
          el.getAttribute('aria-disabled') === 'true'
        )
          continue;
        const selector = w.__qa.selector(el);
        if (seen.has(selector)) continue;
        seen.add(selector);
        out.push({
          selector,
          label: w.__qa.label(el),
          tag: el.tagName.toLowerCase(),
          inNav: !!el.closest('header, nav, [role=navigation]'),
        });
        if (out.length >= max) break;
      }
      return out;
    },
    { sel: CLICKABLE, max },
  );
}

const snapshot = (p: Page) =>
  p.evaluate(() => (window as unknown as QaWindow).__qa.signature()).catch(() => 'navigated');

export function collectAnchors(
  page: Page,
): Promise<{ hash: string; text: string; selector: string; exists: boolean }[]> {
  return page.evaluate(() => {
    const w = window as unknown as QaWindow;
    return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
      .filter((a) => a.getAttribute('href')!.length > 1 && !/^#[!/]/.test(a.getAttribute('href')!))
      .slice(0, 100)
      .map((a) => {
        const id = decodeURIComponent(a.getAttribute('href')!.slice(1));
        const exists = !!document.getElementById(id) || !!document.getElementsByName(id).length;
        return {
          hash: a.getAttribute('href')!,
          text: w.__qa.label(a),
          selector: w.__qa.selector(a),
          exists,
        };
      });
  });
}

/** Clicks each safe interactive element (through the SafetyGuard) and checks that something happened. */
export async function testInteractions(
  ctx: ModuleContext,
  context: BrowserContext,
  ref: PageRef,
): Promise<void> {
  const path = pathOf(ref.url);
  const page = await context.newPage();
  let popup = false;
  let dialog = false;
  page.on('popup', (p) => {
    popup = true;
    void p.close().catch(() => undefined);
  });
  page.on('dialog', (d) => {
    dialog = true;
    void d.dismiss().catch(() => undefined);
  });
  try {
    const v = await visit(page, ref.url);
    if (v.error || (v.status ?? 0) >= 400) return;
    const items = await collectItems(page, ctx.limits.interactivePerPage);
    let sinceReload = 0;
    for (const item of items) {
      await ctx.guard.assertActive();
      popup = dialog = false;
      const urlBefore = page.url();
      const before = await snapshot(page);
      const scenarioBase = {
        testingType: 'functional' as const,
        pageUrl: ref.url,
        viewport: '1366×768',
      };
      const name = `Click "${item.label || item.selector}" on ${path}`.slice(0, 240);
      const t0 = Date.now();
      let res: Awaited<ReturnType<typeof ctx.guard.safeClick>>;
      try {
        res = await ctx.guard.safeClick(page.locator(item.selector), { timeout: 4000 });
      } catch (err) {
        if (err instanceof Error && err.name === 'RunStoppedError') throw err;
        await ctx.scenario({
          ...scenarioBase,
          name,
          status: 'skipped',
          details: {
            reason: err instanceof Error ? err.message.split('\n')[0] : 'click failed',
            selector: item.selector,
          },
        });
        continue;
      }
      if (!res.clicked) {
        // Guard-blocked clicks are already recorded as "blocked" scenarios by the orchestrator callback.
        if (!res.blocked)
          await ctx.scenario({
            ...scenarioBase,
            name,
            status: 'skipped',
            details: { reason: res.reason, selector: item.selector },
          });
        continue;
      }
      await sleep(350);
      await page.waitForLoadState('domcontentloaded', { timeout: 1500 }).catch(() => undefined);
      let after = await snapshot(page);
      let changed = page.url() !== urlBefore || after !== before || popup || dialog;
      if (!changed) {
        await sleep(700); // slow animations
        after = await snapshot(page);
        changed = page.url() !== urlBefore || after !== before || popup || dialog;
      }
      const ignorable = isExpectedNoOpLabel(item.label);
      await ctx.scenario({
        ...scenarioBase,
        name,
        status: changed || ignorable ? 'passed' : 'failed',
        durationMs: Date.now() - t0,
        details: {
          selector: item.selector,
          urlChanged: page.url() !== urlBefore,
          domChanged: after !== before,
          popup,
          dialog,
          ignoredAsExpected: !changed && ignorable,
        },
      });
      if (!changed && !ignorable) {
        await ctx.finding(
          {
            testingType: 'functional',
            ruleId: 'functional.dead-click',
            fingerprint: `dead-click:${item.selector}`,
            url: ref.url,
            section: item.inNav ? 'Header › Navigation' : 'Page content',
            selector: item.selector,
            title:
              `"${item.label || item.tag}" ${item.tag === 'a' ? 'link' : 'button'} does nothing`.slice(
                0,
                80,
              ),
            currentBehavior: `Clicking the ${item.tag === 'a' ? 'link' : 'button'} "${item.label || item.selector}" produces no visible change: the address, page content, menus and dialogs stay the same.`,
            expectedBehavior:
              'The element opens something, changes the page, or navigates somewhere.',
            uxImpact:
              'Visitors click, nothing happens, and they assume the site is broken or give up on that task.',
            recommendation:
              'Connect the element to its action (or remove it / mark it as disabled if the feature is unavailable).',
            category: 'Functional',
            severity: item.inNav ? 'High' : 'Medium',
            confidence: 0.8,
            stepsToReproduce: [
              `Open ${ref.url}`,
              `Click "${item.label || item.selector}" (${item.selector})`,
              'Observe that nothing changes',
            ],
            notes: { label: item.label },
            recheck: { kind: 'dead-click', url: ref.url, selector: item.selector },
          },
          { page },
        );
      }
      if (page.url() !== urlBefore) {
        await visit(page, ref.url);
        sinceReload = 0;
      } else {
        await page.keyboard.press('Escape').catch(() => undefined);
        if (++sinceReload >= 10) {
          await visit(page, ref.url);
          sinceReload = 0;
        }
      }
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}
