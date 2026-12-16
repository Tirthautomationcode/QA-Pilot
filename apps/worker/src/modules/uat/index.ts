import type { Page } from 'playwright';
import { reviewPage } from '../../ai/review';
import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import type { ModuleContext, PageRef, TestModule } from '../types';
import { checkCopyright, findPlaceholders, hasContactInfo } from './rules';

const DESKTOP = { width: 1366, height: 768 };

export const uatModule: TestModule = {
  id: 'uat',
  step: 'UAT',
  name: 'User acceptance testing',
  async run(ctx) {
    await runUat(ctx);
    return ctx.result();
  },
};

async function content(page: Page): Promise<{ text: string; hrefs: string[] }> {
  return page.evaluate(() => ({
    text: document.body?.innerText ?? '',
    hrefs: Array.from(document.querySelectorAll('a[href]')).map(
      (a) => a.getAttribute('href') ?? '',
    ),
  }));
}

async function deterministic(ctx: ModuleContext, page: Page, ref: PageRef, isHome: boolean) {
  const { text, hrefs } = await content(page);
  const base = {
    testingType: 'uat' as const,
    url: ref.url,
    category: 'Content' as const,
    stepsToReproduce: [`Open ${ref.url}`, 'Read the page content'],
  };
  for (const p of findPlaceholders(text))
    await ctx.finding(
      {
        ...base,
        ruleId: 'uat.placeholder-text',
        fingerprint: `uat.placeholder|${pathOf(ref.url)}|${p.quote.toLowerCase().slice(0, 30)}`,
        section: 'Page content',
        title: 'Placeholder text is visible to visitors',
        currentBehavior: `The page shows placeholder text: "${p.quote}".`,
        expectedBehavior: 'Published pages contain final content only.',
        uxImpact: 'Visitors see unfinished content, which lowers trust in the business.',
        recommendation: 'Replace the placeholder text with the real content.',
        severity: p.severity,
        notes: { quote: p.quote },
      },
      { page },
    );
  const c = checkCopyright(text);
  if (c)
    await ctx.finding(
      {
        ...base,
        ruleId: `uat.${c.rule}`,
        // Same footer on every page => one root cause.
        fingerprint: `uat.${c.rule}|${c.quote.toLowerCase()}`,
        section: 'Footer',
        title:
          c.rule === 'future-copyright'
            ? 'Copyright year is in the future'
            : 'Copyright year is out of date',
        currentBehavior: `The footer says "${c.quote}".`,
        expectedBehavior: 'The copyright notice shows the current year.',
        uxImpact: 'An old year makes the site look abandoned.',
        recommendation: 'Update the year, or generate it automatically.',
        severity: c.severity,
        kind: c.kind,
        notes: { quote: c.quote },
      },
      { page },
    );
  if (isHome && !hasContactInfo(text, hrefs))
    await ctx.finding(
      {
        ...base,
        ruleId: 'uat.no-contact-info',
        fingerprint: 'uat.no-contact-info',
        section: 'Page content',
        title: 'No contact information on the home page',
        currentBehavior:
          'The home page shows no email address, phone number or link to a contact page.',
        expectedBehavior: 'Visitors can find a way to contact the business.',
        uxImpact: 'Visitors who want to get in touch have no obvious way to do so.',
        recommendation: 'Add contact details or a clear "Contact" link to the header or footer.',
        severity: 'Low',
        kind: 'observation',
        notes: { checkedLinks: hrefs.length },
      },
      { page },
    );
}

async function runUat(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.uatPages);
  const home = pages[0]?.url;
  const context = await ctx.newContext(DESKTOP);
  try {
    await mapPool(
      pages,
      2,
      async (ref) => {
        await ctx.guard.assertActive();
        const page = await context.newPage();
        try {
          const v = await visit(page, ref.url);
          if (v.error || (v.status !== null && v.status >= 400)) return;
          await deterministic(ctx, page, ref, ref.url === home);
          await ctx.scenario({
            testingType: 'uat',
            name: `Content review: ${pathOf(ref.url)}`,
            status: 'passed',
            pageUrl: ref.url,
          });
        } finally {
          await page.close().catch(() => undefined);
        }
      },
      (ref, err) => {
        if (err instanceof Error && err.name === 'RunStoppedError') throw err;
        void ctx.scenario({
          testingType: 'uat',
          name: `Content review: ${pathOf(ref.url)}`,
          status: 'skipped',
          pageUrl: ref.url,
          details: { error: err instanceof Error ? err.message : String(err) },
        });
      },
    );
    // AI review runs one page at a time, after the fast deterministic pass.
    if (ctx.config.aiVisualAnalysis && ctx.ai.enabled && !ctx.recheck)
      for (const ref of pages) {
        await ctx.guard.assertActive();
        const page = await context.newPage();
        try {
          const v = await visit(page, ref.url);
          if (v.error || (v.status !== null && v.status >= 400)) continue;
          const done = ctx
            .result()
            .findings.filter((f) => f.url === ref.url && f.testingType === 'uat')
            .map((f) => f.title);
          await reviewPage(ctx, page, ref, 'uat-review', 'uat', DESKTOP, done);
        } finally {
          await page.close().catch(() => undefined);
        }
      }
  } finally {
    await context.close().catch(() => undefined);
  }
}
