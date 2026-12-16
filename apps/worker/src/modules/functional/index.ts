import { normalizeCrawlUrl } from '../../crawler/urls';
import { mapPool, findSearchForms, pathOf, searchUrlFor, visit } from '../helpers';
import { looksLikeServerErrorLeak } from '../rules';
import type { ModuleContext, PageRef, TestModule } from '../types';
import { collectAnchors, testInteractions } from './interactions';
import { collectLinks, verifyLinks, type LinkRec } from './links';

export const SEARCH_TERMS = [
  { label: 'valid term', value: 'test' },
  { label: 'empty term', value: '' },
  { label: 'special characters', value: '!@#$%^&*()' },
] as const;

/** Evaluates one search result page; returns a problem description or null. */
export function searchProblem(
  status: number | null,
  text: string,
  error: string | null,
): string | null {
  if (error) return `the request failed (${error})`;
  if (status !== null && status >= 500) return `the server answered HTTP ${status}`;
  if (looksLikeServerErrorLeak(text)) return 'the page shows a raw server error or stack trace';
  if (text.trim().length < 10) return 'the page is blank';
  return null;
}

export const functionalModule: TestModule = {
  id: 'functional',
  step: 'Functional',
  name: 'Functional testing',
  async run(ctx) {
    await runFunctional(ctx);
    return ctx.result();
  },
};

async function runFunctional(ctx: ModuleContext): Promise<void> {
  const pages = ctx.pages
    .filter(
      (p) =>
        !p.error && (p.statusCode ?? 0) < 400 && (!p.contentType || /html/.test(p.contentType)),
    )
    .slice(0, ctx.limits.maxPages);
  const context = await ctx.newContext();
  const links: LinkRec[] = [];
  const searchDone = new Set<string>();
  try {
    const perPage = async (ref: PageRef) => {
      await ctx.guard.assertActive();
      const path = pathOf(ref.url);
      const page = await context.newPage();
      try {
        const v = await visit(page, ref.url);
        if (v.error || (v.status ?? 0) >= 400) return;
        // Links (verified after all pages are visited) and target=_blank hygiene.
        const found = await collectLinks(page, ref.url);
        links.push(...found);
        const seenBlank = new Set<string>();
        for (const l of found) {
          if (l.target !== '_blank' || /noopener|noreferrer/i.test(l.rel) || seenBlank.has(l.href))
            continue;
          seenBlank.add(l.href);
          await ctx.scenario({
            testingType: 'functional',
            name: `target=_blank link has rel=noopener: ${l.href}`.slice(0, 240),
            status: 'failed',
            pageUrl: ref.url,
            details: { href: l.href, rel: l.rel },
          });
          await ctx.finding(
            {
              testingType: 'functional',
              ruleId: 'functional.blank-without-noopener',
              fingerprint: `noopener:${normalizeCrawlUrl(l.href) ?? l.href}`,
              url: ref.url,
              section: l.inNav ? 'Header › Navigation' : 'Page content',
              selector: l.selector,
              title: 'Link opens a new tab without rel="noopener"',
              currentBehavior: `The link "${l.text || l.href}" uses target="_blank" without rel="noopener" or "noreferrer".`,
              expectedBehavior: 'Links that open in a new tab include rel="noopener noreferrer".',
              uxImpact:
                'The opened page can access window.opener, a security and performance risk (older browsers).',
              recommendation: 'Add rel="noopener noreferrer" to every target="_blank" link.',
              category: 'Security',
              severity: 'Low',
              stepsToReproduce: [`Open ${ref.url}`, `Inspect the link "${l.text || l.href}"`],
              notes: { rel: l.rel },
              recheck: { kind: 'noopener', url: ref.url, selector: l.selector },
            },
            { page },
          );
        }
        // Anchor links: the target must exist.
        for (const a of await collectAnchors(page)) {
          await ctx.scenario({
            testingType: 'functional',
            name: `Anchor ${a.hash} target exists on ${path}`,
            status: a.exists ? 'passed' : 'failed',
            pageUrl: ref.url,
          });
          if (a.exists) continue;
          await ctx.finding(
            {
              testingType: 'functional',
              ruleId: 'functional.anchor-target-missing',
              fingerprint: `anchor-missing:${ref.url}${a.hash}`,
              url: ref.url,
              section: 'Page content',
              selector: a.selector,
              title: `Anchor link ${a.hash} has no target`,
              currentBehavior: `The link "${a.text || a.hash}" points to ${a.hash}, but no element with that id or name exists on the page.`,
              expectedBehavior: 'The link scrolls to the section it names.',
              uxImpact:
                'Clicking the link does nothing, so visitors cannot reach the content they expect.',
              recommendation: `Add id="${a.hash.slice(1)}" to the target section or correct the link.`,
              category: 'Navigation',
              severity: 'Medium',
              stepsToReproduce: [`Open ${ref.url}`, `Click "${a.text || a.hash}"`],
              recheck: { kind: 'anchor', url: ref.url, hash: a.hash },
            },
            { page },
          );
        }
        // GET-based search: valid, empty and special-character terms (nothing is submitted).
        for (const form of await findSearchForms(page)) {
          const key = `${form.formSelector}`;
          if (searchDone.has(key)) continue;
          searchDone.add(key);
          for (const term of SEARCH_TERMS) {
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
                testingType: 'functional',
                name: `Search with ${term.label} on ${path}`,
                status: problem ? 'failed' : 'passed',
                pageUrl: ref.url,
                details: { url, status: r.status },
              });
              if (problem) {
                await ctx.finding(
                  {
                    testingType: 'functional',
                    ruleId: 'functional.search-error',
                    fingerprint: `search-error:${term.label}`,
                    url: ref.url,
                    section: 'Search',
                    selector: form.inputSelector,
                    title: `Search fails for ${term.label}`.slice(0, 80),
                    currentBehavior: `Searching for ${term.value ? `"${term.value}"` : 'nothing'} leads to ${url}, where ${problem}.`,
                    expectedBehavior: 'Search shows results or a friendly "no results" message.',
                    uxImpact: 'Visitors who search cannot find content and may leave.',
                    recommendation:
                      'Handle empty and unusual search input gracefully and never show raw server errors.',
                    category: 'Functional',
                    severity: (r.status ?? 0) >= 500 ? 'High' : 'Medium',
                    stepsToReproduce: [
                      `Open ${ref.url}`,
                      `Type ${term.value ? `"${term.value}"` : 'nothing'} in the search box and search`,
                    ],
                    notes: { searchUrl: url, status: r.status },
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
      await testInteractions(ctx, context, ref);
    };
    await mapPool(pages, 2, perPage, async (ref, err) => {
      await ctx.scenario({
        testingType: 'functional',
        name: `Functional checks on ${pathOf(ref.url)}`,
        status: 'skipped',
        pageUrl: ref.url,
        details: { error: err instanceof Error ? err.message : String(err) },
      });
    });
    await ctx.log(`Functional: verifying ${links.length} link occurrence(s)`);
    await verifyLinks(ctx, context, links);
  } finally {
    await context.close().catch(() => undefined);
  }
}
