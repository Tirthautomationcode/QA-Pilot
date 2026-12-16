import type { Page } from 'playwright';
import { menuVerdict, viewportLabel, type MenuVerdict } from '../layout-rules';
import { pathOf } from '../helpers';
import type { ModuleContext, PageRef } from '../types';

const TOGGLE_SELECTORS = [
  'header [aria-controls]',
  'nav [aria-controls]',
  'button[aria-label*="menu" i]',
  '[aria-label*="navigation" i]:is(button,[role=button])',
  '.hamburger, .menu-toggle, .navbar-toggler, .nav-toggle, .menu-btn',
  '[class*=burger], [id*=menu-toggle], [id*=hamburger]',
  'header button, nav button',
].join(', ');

/** Visible navigation links that are fully inside the viewport width. */
function reachableLinks(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __qa: { visible(e: Element): boolean } };
    const vw = document.documentElement.clientWidth;
    return Array.from(
      document.querySelectorAll<HTMLAnchorElement>(
        'header a[href], nav a[href], [role=navigation] a[href]',
      ),
    ).filter((a) => {
      const r = a.getBoundingClientRect();
      return w.__qa.visible(a) && r.left >= -1 && r.right <= vw + 1;
    }).length;
  });
}

function findToggle(page: Page): Promise<string | null> {
  return page.evaluate((sel) => {
    const w = window as unknown as {
      __qa: { visible(e: Element): boolean; selector(e: Element): string };
    };
    const el = Array.from(document.querySelectorAll(sel)).find((e) => w.__qa.visible(e));
    return el ? w.__qa.selector(el) : null;
  }, TOGGLE_SELECTORS);
}

const COPY: Record<
  Exclude<MenuVerdict, 'ok' | 'not-needed'>,
  {
    rule: string;
    title: string;
    now: string;
    sev: 'High' | 'Medium';
    fix: string;
  }
> = {
  'no-toggle': {
    rule: 'responsive.menu-missing',
    title: 'No way to open the navigation on small screens',
    now: 'The main navigation links are hidden at this width and no menu button was found.',
    sev: 'High',
    fix: 'Add a visible menu (hamburger) button that opens the navigation on small screens.',
  },
  'does-not-open': {
    rule: 'responsive.menu-does-not-open',
    title: 'Mobile menu button does not open the menu',
    now: 'The navigation links are hidden and clicking the menu button does not reveal them.',
    sev: 'High',
    fix: "Check the menu button's click handler and the CSS that shows the open menu.",
  },
  'does-not-close': {
    rule: 'responsive.menu-does-not-close',
    title: 'Mobile menu cannot be closed',
    now: 'After opening the menu, clicking the menu button again or pressing Escape does not close it.',
    sev: 'Medium',
    fix: 'Make the menu button toggle the menu closed and close it on Escape.',
  },
};

/** Opens and closes the mobile menu (through the SafetyGuard) and records what happened. */
export async function testMobileMenu(
  ctx: ModuleContext,
  page: Page,
  ref: PageRef,
  viewport: { width: number; height: number },
): Promise<void> {
  const vp = viewportLabel(viewport);
  const base = { testingType: 'cross-browser' as const, pageUrl: ref.url, viewport: vp };
  const name = `Mobile menu works: ${pathOf(ref.url)} @ ${vp}`;
  const before = await reachableLinks(page);
  let toggle: string | null = null;
  let open: number | undefined;
  let closed: number | undefined;
  if (before === 0) {
    toggle = await findToggle(page);
    if (toggle) {
      const first = await ctx.guard
        .safeClick(page.locator(toggle), { timeout: 3000 })
        .catch(() => null);
      if (first && !first.clicked && first.blocked) {
        await ctx.scenario({ ...base, name, status: 'blocked', blockedReason: first.reason });
        return;
      }
      await page.waitForTimeout(450);
      open = await reachableLinks(page);
      if (open > 0) {
        await ctx.guard.safeClick(page.locator(toggle), { timeout: 1500 }).catch(() => null);
        await page.waitForTimeout(450);
        closed = await reachableLinks(page);
        if (closed > 0) {
          await page.keyboard.press('Escape').catch(() => undefined);
          await page.waitForTimeout(450);
          closed = await reachableLinks(page);
        }
      }
    }
  }
  const verdict = menuVerdict({
    linksVisibleBefore: before,
    hasToggle: toggle !== null,
    linksVisibleOpen: open,
    linksVisibleClosed: closed,
  });
  const failed = verdict !== 'ok' && verdict !== 'not-needed';
  await ctx.scenario({
    ...base,
    name,
    status: failed ? 'failed' : 'passed',
    details: { verdict, before, open, closed },
  });
  if (!failed) return;
  const c = COPY[verdict];
  await ctx.finding(
    {
      testingType: 'cross-browser',
      ruleId: c.rule,
      fingerprint: `mobile-menu:${verdict}`,
      url: ref.url,
      pageScreen: ref.title ?? pathOf(ref.url),
      section: 'Header › Mobile navigation',
      title: c.title,
      currentBehavior: c.now,
      expectedBehavior:
        'On small screens the navigation opens from a menu button, shows its links and closes again.',
      uxImpact: 'Visitors on phones cannot reach other pages of the site.',
      recommendation: c.fix,
      category: 'Navigation',
      severity: c.sev,
      selector: toggle ?? undefined,
      viewport: vp,
      stepsToReproduce: [
        `Open ${ref.url} at ${vp}`,
        toggle ? `Tap the menu button (${toggle})` : 'Look for a menu button in the header',
      ],
      confidence: verdict === 'does-not-close' ? 0.8 : 0.9,
      notes: { verdict, linksBefore: before, linksOpen: open, linksClosed: closed },
      recheck: { kind: 'mobile-menu', url: ref.url, width: viewport.width },
    },
    { page },
  );
}
