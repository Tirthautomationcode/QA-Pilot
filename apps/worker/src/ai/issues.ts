import { createHash } from 'node:crypto';
import type { Page } from 'playwright';
import type { Severity, TestingType } from '@qa-pilot/shared';
import { PROMPT_VERSION } from './prompts';
import type { AiIssue } from './schemas';
import { pathOf } from '../modules/helpers';
import type { ModuleContext } from '../modules/types';

/** Rules decide severity (spec §7.3); the AI may only suggest, and never Critical. */
const cap = (s: AiIssue['suggestedSeverity']): Severity => s;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60);
const quoted = (ref: string) => /["“']([^"”']{3,120})["”']/.exec(ref)?.[1] ?? null;

export interface ReviewTarget {
  ctx: ModuleContext;
  page: Page;
  url: string;
  type: TestingType;
  /** Plain text of the page, to verify quoted evidence. */
  pageText: string;
  viewport: { width: number; height: number };
  /** Selectors found in the DOM summary. */
  knownSelectors: Set<string>;
}

/**
 * Turns AI issues into candidate findings, but only ones the evidence backs up:
 * a selector has to exist on the page, and a quoted piece of text has to really appear in it.
 * Anything the AI could not tie to real evidence is dropped and counted, never reported.
 */
export async function reportAiIssues(t: ReviewTarget, issues: AiIssue[]): Promise<number> {
  let kept = 0;
  for (const issue of issues) {
    const q = quoted(issue.evidenceRef);
    if (q && !t.pageText.toLowerCase().includes(q.toLowerCase())) continue;
    let selector: string | undefined;
    if (issue.selector) {
      const exists =
        t.knownSelectors.has(issue.selector) ||
        (await t.page
          .locator(issue.selector)
          .count()
          .catch(() => 0)) > 0;
      if (!exists) continue;
      selector = issue.selector;
    } else if (issue.kind === 'defect' && !q) {
      continue; // a defect with neither a selector nor quoted text has no evidence
    }
    kept++;
    const id = createHash('sha1')
      .update(`${issue.title}|${selector ?? q ?? ''}`)
      .digest('hex')
      .slice(0, 8);
    await t.ctx.finding(
      {
        testingType: t.type,
        ruleId: `ai.${t.type}.${slug(issue.title)}`,
        fingerprint: `ai|${t.type}|${pathOf(t.url)}|${id}`,
        url: t.url,
        section: selector ?? 'Page content',
        title: issue.title,
        currentBehavior: issue.currentBehavior,
        expectedBehavior: 'The page should look and read correctly without this problem.',
        uxImpact: issue.uxImpact,
        recommendation: issue.recommendation,
        category: issue.category,
        severity: cap(issue.suggestedSeverity),
        selector,
        viewport: `${t.viewport.width}×${t.viewport.height}`,
        stepsToReproduce: [
          `Open ${t.url} at ${t.viewport.width}×${t.viewport.height}`,
          selector ? `Look at the element ${selector}` : 'Read the page content',
        ],
        confidence: issue.confidence,
        source: 'ai',
        kind: issue.kind === 'defect' ? 'bug' : 'observation',
        notes: { evidenceRef: issue.evidenceRef, promptVersion: PROMPT_VERSION, quoted: q },
      },
      { page: t.page },
    );
  }
  return kept;
}
