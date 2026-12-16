import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright';
import type { Severity } from '@qa-pilot/shared';

const require = createRequire(import.meta.url);
let source: string | undefined;

export interface AxeNode {
  target: string;
  html: string;
}
export interface AxeViolation {
  id: string;
  impact: string;
  help: string;
  helpUrl: string;
  tags: string[];
  nodes: AxeNode[];
}

/** WCAG 2.2 AA (and the A / 2.0 / 2.1 levels it includes). axe's own best-practice rules are not run. */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** "wcag143" → "1.4.3", "wcag1410" → "1.4.10"; level tags like "wcag2aa" are ignored. */
export function wcagCriterion(tags: string[]): string | undefined {
  for (const t of tags) {
    const m = /^wcag(\d)(\d)(\d+)$/.exec(t);
    if (m) return `${m[1]}.${m[2]}.${m[3]}`;
  }
  return undefined;
}

export function wcagLevel(tags: string[]): 'A' | 'AA' | undefined {
  if (tags.some((t) => /^wcag\d+aa$/.test(t))) return 'AA';
  if (tags.some((t) => /^wcag\d+a$/.test(t))) return 'A';
  return undefined;
}

/** Spec §7.3: axe critical on key pages = High; serious = Medium; moderate/minor = Low. */
export function severityForImpact(impact: string, isKeyPage: boolean): Severity {
  if (impact === 'critical') return isKeyPage ? 'High' : 'Medium';
  if (impact === 'serious') return 'Medium';
  return 'Low';
}

/** Injects axe-core (via CDP evaluate, so a page's CSP cannot block it) and returns violations. */
export async function runAxe(page: Page): Promise<AxeViolation[]> {
  source ??= readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(source);
  return page.evaluate(async (tags) => {
    const axe = (
      window as unknown as {
        axe: { run: (c: Document, o: object) => Promise<{ violations: unknown[] }> };
      }
    ).axe;
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: tags },
      resultTypes: ['violations'],
      // 2.5.8 target size is measured (and reported once) by the Responsive module.
      rules: { 'target-size': { enabled: false } },
    });
    return (
      r.violations as {
        id: string;
        impact: string | null;
        help: string;
        helpUrl: string;
        tags: string[];
        nodes: { target: unknown[]; html: string }[];
      }[]
    ).map((v) => ({
      id: v.id,
      impact: v.impact ?? 'minor',
      help: v.help,
      helpUrl: v.helpUrl,
      tags: v.tags,
      nodes: v.nodes.slice(0, 25).map((n) => ({
        target: n.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' '),
        html: n.html.slice(0, 200),
      })),
    }));
  }, AXE_TAGS);
}
