import { createHash, randomUUID } from 'node:crypto';
import type { Page } from 'playwright';
import { fromJson, prisma, toJson } from '@qa-pilot/db';
import { qaConfig } from '../../config';
import { mapPool, pathOf, scannablePages, visit } from '../helpers';
import type { ModuleContext, TestModule } from '../types';
import {
  COMPONENTS,
  findDrift,
  type ComponentName,
  type ComponentPrint,
  type PagePrints,
} from './drift';
import { diffImages } from './visual';

const DESKTOP = { width: 1366, height: 768 };

export const regressionModule: TestModule = {
  id: 'regression',
  step: 'Regression',
  name: 'Regression testing',
  async run(ctx) {
    await runRegression(ctx);
    return ctx.result();
  },
};

const SELECTORS: Record<ComponentName, string> = {
  header: 'body > header, header[role=banner], [role=banner]',
  nav: 'nav, [role=navigation]',
  footer: 'body > footer, footer, [role=contentinfo]',
};

/** Structure of each shared component on the open page: tags, roles, link texts and targets. */
async function fingerprint(page: Page): Promise<PagePrints['components']> {
  const raw = await page.evaluate((sels) => {
    const norm = (s: string | null | undefined) =>
      (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const sk = (e: Element, d: number): string => {
      const tag = e.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'svg'].includes(tag) || d > 6) return '';
      let s = tag + (e.getAttribute('role') ? `[${e.getAttribute('role')}]` : '');
      if (tag === 'a') {
        let p = '';
        try {
          p = new URL((e as HTMLAnchorElement).href).pathname;
        } catch {
          p = e.getAttribute('href') ?? '';
        }
        return `${s}(${norm(e.textContent).slice(0, 40)}→${p})`;
      }
      const kids = Array.from(e.children)
        .map((c) => sk(c, d + 1))
        .filter(Boolean);
      if (!kids.length) s += `"${norm(e.textContent).slice(0, 30)}"`;
      return `${s}{${kids.join(',')}}`;
    };
    const out: Record<string, { sig: string; w: number; h: number } | null> = {};
    for (const [name, sel] of Object.entries(sels)) {
      const all = Array.from(document.querySelectorAll(sel)).filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const el = name === 'footer' ? all[all.length - 1] : all[0];
      if (!el) {
        out[name] = null;
        continue;
      }
      const r = el.getBoundingClientRect();
      out[name] = { sig: sk(el, 0), w: Math.round(r.width), h: Math.round(r.height) };
    }
    return out;
  }, SELECTORS);
  const res = {} as PagePrints['components'];
  for (const name of COMPONENTS) {
    const r = raw[name];
    res[name] = r
      ? ({
          hash: createHash('sha1').update(r.sig).digest('hex').slice(0, 12),
          width: r.w,
          height: r.h,
        } satisfies ComponentPrint)
      : null;
  }
  return res;
}

/** The most recent finished run of the same domain, before this one. */
export async function findBaselineRun(
  runId: string,
): Promise<{ id: string; finishedAt: Date | null } | null> {
  const run = await prisma.run.findUnique({ where: { id: runId } });
  if (!run) return null;
  // Same site = same origin (host AND port): two local sites on different ports are different sites.
  const origin = new URL(run.targetUrl).origin;
  const candidates = await prisma.run.findMany({
    where: {
      normalizedDomain: run.normalizedDomain,
      status: 'completed',
      id: { not: runId },
      createdAt: { lt: run.createdAt },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, finishedAt: true, targetUrl: true },
  });
  const hit = candidates.find((c) => new URL(c.targetUrl).origin === origin);
  return hit ? { id: hit.id, finishedAt: hit.finishedAt } : null;
}

async function runRegression(ctx: ModuleContext): Promise<void> {
  const pages = scannablePages(ctx.pages).slice(0, ctx.limits.regressionPages);
  const shotUrls = new Set(pages.slice(0, ctx.limits.regressionShots).map((p) => p.url));
  const baseline = ctx.recheck ? null : await findBaselineRun(ctx.runId);
  const before = new Map<string, string>();
  if (baseline) {
    for (const a of await prisma.artifact.findMany({
      where: { runId: baseline.id, type: 'baseline' },
    })) {
      const url = fromJson<{ url?: string }>(a.meta, {}).url;
      if (url) before.set(url, a.storageKey);
    }
  }
  const prints: PagePrints[] = [];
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
          await page.waitForTimeout(300);
          prints.push({ url: ref.url, components: await fingerprint(page) });
          if (shotUrls.has(ref.url))
            await compareVisual(ctx, page, ref.url, baseline?.id ?? null, before);
        } finally {
          await page.close().catch(() => undefined);
        }
      },
      (ref, err) => {
        if (err instanceof Error && err.name === 'RunStoppedError') throw err;
        void ctx.scenario({
          testingType: 'regression',
          name: `Regression checks: ${pathOf(ref.url)}`,
          status: 'skipped',
          pageUrl: ref.url,
          details: { error: err instanceof Error ? err.message : String(err) },
        });
      },
    );
  } finally {
    await context.close().catch(() => undefined);
  }

  const drifts = findDrift(prints);
  for (const p of prints) {
    const mine = drifts.filter((d) => d.url === p.url);
    await ctx.scenario({
      testingType: 'regression',
      name: `Shared components: ${pathOf(p.url)}`,
      status: mine.length ? 'failed' : 'passed',
      pageUrl: p.url,
      details: { drift: mine.map((d) => d.detail) },
    });
  }
  if (!drifts.length) return;
  const flagContext = await ctx.newContext(DESKTOP);
  const page = await flagContext.newPage();
  try {
    for (const d of drifts) {
      await ctx.guard.assertActive();
      await visit(page, d.url);
      await ctx.finding(
        {
          testingType: 'regression',
          ruleId: `regression.component-${d.kind}`,
          fingerprint: `regression.component|${d.component}|${d.kind}|${pathOf(d.url)}`,
          url: d.url,
          section: `Shared ${d.component}`,
          title: `${d.component[0]!.toUpperCase()}${d.component.slice(1)} ${d.kind === 'missing' ? 'is missing on this page' : 'differs from the rest of the site'}`,
          currentBehavior: d.detail,
          expectedBehavior: `The ${d.component} is the same on every page, unless a page is meant to be different.`,
          uxImpact: 'Visitors lose their usual way around the site, or see an inconsistent brand.',
          recommendation: `Check that this page uses the shared ${d.component}, or confirm that the difference is intended.`,
          category: 'UI/Visual',
          severity: d.kind === 'missing' && d.component !== 'footer' ? 'Medium' : 'Low',
          selector: d.kind === 'differs' ? SELECTORS[d.component].split(',')[0] : undefined,
          stepsToReproduce: [
            `Open ${d.url}`,
            `Compare the ${d.component} with the one on the home page`,
          ],
          // A heuristic needs a person's judgement: it is never a confirmed bug by itself.
          kind: 'observation',
          confidence: 0.7,
          notes: { component: d.component, usualCount: d.usualCount, pages: d.total },
        },
        { page },
      );
    }
  } finally {
    await flagContext.close().catch(() => undefined);
  }
}

/** Saves a baseline screenshot for the next run and compares it with the previous run's. */
async function compareVisual(
  ctx: ModuleContext,
  page: Page,
  url: string,
  baselineRunId: string | null,
  before: Map<string, string>,
) {
  await page
    .addStyleTag({
      content:
        '*{animation:none!important;transition:none!important;caret-color:transparent!important}',
    })
    .catch(() => undefined);
  const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
  const key = `${ctx.runId}/baseline/${randomUUID()}.png`;
  await ctx.storage.put(key, png);
  await prisma.artifact.create({
    data: {
      runId: ctx.runId,
      type: 'baseline',
      storageKey: key,
      meta: toJson({ url, viewport: '1366×768' }),
    },
  });
  const prevKey = before.get(url);
  if (!baselineRunId || !prevKey) {
    await ctx.scenario({
      testingType: 'regression',
      name: `Visual comparison: ${pathOf(url)}`,
      status: 'skipped',
      pageUrl: url,
      details: {
        reason: baselineRunId
          ? 'The earlier run has no screenshot of this page'
          : 'No earlier run of this site to compare with',
      },
    });
    return;
  }
  const diff = diffImages(await ctx.storage.get(prevKey), png, qaConfig.regression.pixelThreshold);
  const changed = diff.ratio > qaConfig.regression.visualDiffRatio;
  await ctx.scenario({
    testingType: 'regression',
    name: `Visual comparison: ${pathOf(url)}`,
    status: changed ? 'failed' : 'passed',
    pageUrl: url,
    details: { changedPixels: diff.changedPixels, ratio: diff.ratio, baselineRunId },
  });
  if (!changed) return;
  const diffKey = `${ctx.runId}/baseline/diff-${randomUUID()}.png`;
  await ctx.storage.put(diffKey, diff.png);
  const art = await prisma.artifact.create({
    data: {
      runId: ctx.runId,
      type: 'visual-diff',
      storageKey: diffKey,
      meta: toJson({ url, ratio: diff.ratio }),
    },
  });
  await ctx.finding(
    {
      testingType: 'regression',
      ruleId: 'regression.visual-change',
      fingerprint: `regression.visual|${pathOf(url)}`,
      url,
      section: 'Whole page',
      title: `Page looks different from the previous run (${(diff.ratio * 100).toFixed(1)}% of pixels)`,
      currentBehavior: `${(diff.ratio * 100).toFixed(1)}% of the visible page changed since the previous run${diff.sizeChanged ? ' and its size changed' : ''}. The attached image marks the changes in red.`,
      expectedBehavior: 'The page looks the same unless it was changed on purpose.',
      uxImpact: 'An unplanned visual change can break the layout or hide content.',
      recommendation:
        'Open the attached comparison. If the change is intended, no action is needed; otherwise find the change that caused it.',
      category: 'UI/Visual',
      severity: 'Low',
      stepsToReproduce: [
        `Open ${url} at 1366×768`,
        'Compare it with the screenshot from the previous run',
      ],
      kind: 'observation',
      confidence: 0.7,
      extraArtifactIds: [art.id],
      notes: { ratio: diff.ratio, changedPixels: diff.changedPixels, baselineRunId },
    },
    { page },
  );
}
