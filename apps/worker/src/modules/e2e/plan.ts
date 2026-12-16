import type { Page } from 'playwright';
import { loadPrompt, untrusted } from '../../ai/prompts';
import { JourneySchema } from '../../ai/schemas';
import { normalizeCrawlUrl } from '../../crawler/urls';
import { pathOf, scannablePages, visit } from '../helpers';
import type { ModuleContext } from '../types';

export interface Journey {
  name: string;
  steps: { action: 'goto' | 'click'; url: string }[];
  endsWithRestrictedAction: boolean;
  source: 'deterministic' | 'ai';
}

/** Internal links on the open page that go to a known, loadable page. */
export async function internalLinks(
  page: Page,
  known: Set<string>,
  scope: 'nav' | 'main' | 'all',
): Promise<string[]> {
  const selector =
    scope === 'nav' ? 'header a[href], nav a[href]' : scope === 'main' ? 'main a[href]' : 'a[href]';
  const hrefs = await page.evaluate(
    (sel) => Array.from(document.querySelectorAll<HTMLAnchorElement>(sel)).map((a) => a.href),
    selector,
  );
  const out: string[] = [];
  for (const h of hrefs) {
    const n = normalizeCrawlUrl(h);
    if (n && known.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

const isContact = (url: string) => /contact|get-in-touch|enquir|support/i.test(pathOf(url));

/** Journeys built from the site's own navigation: Home → section → a page inside it (→ Contact). */
export async function planDeterministic(ctx: ModuleContext, max: number): Promise<Journey[]> {
  const pages = scannablePages(ctx.pages);
  const home = pages[0];
  if (!home) return [];
  const known = new Set(pages.map((p) => normalizeCrawlUrl(p.url) ?? p.url));
  const homeUrl = normalizeCrawlUrl(home.url) ?? home.url;
  const context = await ctx.newContext({ width: 1366, height: 768 });
  const journeys: Journey[] = [];
  try {
    const page = await context.newPage();
    await visit(page, home.url);
    const nav = (await internalLinks(page, known, 'nav')).filter((u) => u !== homeUrl);
    const contact = pages.map((p) => normalizeCrawlUrl(p.url) ?? p.url).find(isContact);
    const navMax = contact && max > 1 ? max - 1 : max;
    // Every section page is visited once so we know which pages it links to.
    const inners = new Map<string, string[]>();
    for (const target of nav.slice(0, navMax)) {
      const v = await visit(page, target);
      const found =
        !v.error && (v.status ?? 200) < 400
          ? (await internalLinks(page, known, 'main')).filter((u) => u !== target && u !== homeUrl)
          : [];
      inners.set(target, found);
    }
    const journey = (target: string, inner?: string): Journey => ({
      name: `Home → ${pathOf(target)}${inner ? ` → ${pathOf(inner)}` : ''}`,
      steps: [
        { action: 'goto', url: homeUrl },
        { action: 'click', url: target },
        ...(inner ? [{ action: 'click' as const, url: inner }] : []),
      ],
      endsWithRestrictedAction: false,
      source: 'deterministic',
    });
    // One journey per section first, then spare slots go to pages no journey has reached yet,
    // so deeper pages (for example an archive or press page) are walked too.
    const reached = new Set<string>();
    for (const [target, found] of inners) {
      if (journeys.length >= navMax) break;
      journeys.push(journey(target, found[0]));
      reached.add(target);
      if (found[0]) reached.add(found[0]);
    }
    for (const [target, found] of inners) {
      for (const inner of found) {
        if (journeys.length >= navMax) break;
        if (reached.has(inner)) continue;
        journeys.push(journey(target, inner));
        reached.add(inner);
      }
    }
    if (contact && journeys.length < max && !journeys.some((j) => j.steps.at(-1)?.url === contact))
      journeys.push({
        name: `Home → ${pathOf(contact)}`,
        steps: [
          { action: 'goto', url: homeUrl },
          { action: 'click', url: contact },
        ],
        endsWithRestrictedAction: true,
        source: 'deterministic',
      });
  } finally {
    await context.close().catch(() => undefined);
  }
  return journeys;
}

/** Asks the AI for journeys, then keeps only those made of known pages (never an invented URL). */
export async function planWithAi(ctx: ModuleContext, max: number): Promise<Journey[]> {
  if (!ctx.ai.enabled || ctx.recheck) return [];
  const pages = scannablePages(ctx.pages).slice(0, 60);
  const known = new Set(pages.map((p) => normalizeCrawlUrl(p.url) ?? p.url));
  const siteMap = pages
    .map((p) => `${normalizeCrawlUrl(p.url) ?? p.url} | ${p.title ?? ''} | depth ${p.depth}`)
    .join('\n');
  const res = await ctx.ai.json(JourneySchema, {
    system: await loadPrompt('system-qa-lead'),
    prompt: `${await loadPrompt('journey-planner')}\n\nPlan at most ${max} journeys.\n${untrusted('site map (url | title | depth)', siteMap)}`,
  });
  if (!res) return [];
  const out: Journey[] = [];
  for (const j of res.journeys) {
    const steps = j.steps.map((s) => ({
      action: s.action,
      url: normalizeCrawlUrl(s.url) ?? s.url,
    }));
    if (!steps.every((s) => known.has(s.url))) continue;
    out.push({
      name: j.name,
      steps,
      endsWithRestrictedAction: j.endsWithRestrictedAction,
      source: 'ai',
    });
  }
  return out.slice(0, max);
}

/** AI journeys first, topped up with deterministic ones; duplicates (same step list) are removed. */
export async function planJourneys(ctx: ModuleContext): Promise<Journey[]> {
  const max = ctx.limits.journeys;
  const ai = await planWithAi(ctx, max);
  const det = ai.length >= max ? [] : await planDeterministic(ctx, max - ai.length);
  const seen = new Set<string>();
  const all: Journey[] = [];
  for (const j of [...ai, ...det]) {
    const key = j.steps.map((s) => s.url).join('>');
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(j);
  }
  return all.slice(0, max);
}
