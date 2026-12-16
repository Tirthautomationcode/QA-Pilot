import type { Page } from 'playwright';
import { aiScreenshot } from './images';
import { summarizePage } from './dom-summary';
import { reportAiIssues } from './issues';
import { loadPrompt, untrusted } from './prompts';
import { IssueListSchema } from './schemas';
import { pathOf } from '../modules/helpers';
import type { ModuleContext, PageRef } from '../modules/types';
import type { TestingType } from '@qa-pilot/shared';

type Kind = 'visual-review' | 'uat-review';

/** One AI review of a page the module already has open. Returns the number of findings kept. */
export async function reviewPage(
  ctx: ModuleContext,
  page: Page,
  ref: PageRef,
  kind: Kind,
  type: TestingType,
  viewport: { width: number; height: number },
  alreadyReported: string[],
): Promise<number> {
  if (!ctx.ai.enabled || ctx.recheck) return 0;
  const summary = await summarizePage(page, kind === 'visual-review');
  const shot = await aiScreenshot(page);
  try {
    const system = await loadPrompt('system-qa-lead');
    const task = await loadPrompt(kind);
    const prompt = [
      task,
      '',
      `Page: ${ref.url} (screenshot id S1, viewport ${viewport.width}x${viewport.height})`,
      untrusted('page title', summary.title),
      kind === 'uat-review' ? untrusted('visible text', summary.text) : '',
      untrusted('structure (selector | tag | text | box)', summary.structure),
      `Already reported by deterministic checks: ${alreadyReported.length ? alreadyReported.join('; ') : 'nothing'}`,
    ]
      .filter(Boolean)
      .join('\n');
    const res = await ctx.ai.json(IssueListSchema, { system, prompt, imagePaths: [shot.path] });
    if (!res) return 0;
    const kept = await reportAiIssues(
      {
        ctx,
        page,
        url: ref.url,
        type,
        pageText: summary.text,
        viewport,
        knownSelectors: new Set(summary.selectors),
      },
      res.issues,
    );
    await ctx.log(
      `${kind} ${pathOf(ref.url)}: ${res.issues.length} issue(s) from AI, ${kept} backed by evidence`,
    );
    return kept;
  } finally {
    await shot.release();
  }
}
