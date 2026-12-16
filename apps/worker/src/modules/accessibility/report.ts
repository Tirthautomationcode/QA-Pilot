import type { Page } from 'playwright';
import { pathOf } from '../rules';
import type { FindingDraft, ModuleContext, PageRef } from '../types';
import { severityForImpact, wcagCriterion, wcagLevel, type AxeViolation } from './axe';

export interface A11yTarget {
  ctx: ModuleContext;
  page: Page;
  ref: PageRef;
  viewport: { width: number; height: number };
  isKey: boolean;
}

const vpLabel = (t: A11yTarget) => `${t.viewport.width}×${t.viewport.height}`;

type Extra = Pick<
  FindingDraft,
  | 'ruleId'
  | 'fingerprint'
  | 'section'
  | 'title'
  | 'currentBehavior'
  | 'expectedBehavior'
  | 'uxImpact'
  | 'recommendation'
  | 'severity'
  | 'wcagCriterion'
  | 'selector'
  | 'notes'
  | 'kind'
  | 'confidence'
>;

export function a11yFinding(t: A11yTarget, f: Extra): FindingDraft {
  return {
    testingType: 'accessibility',
    url: t.ref.url,
    pageScreen: t.ref.title ?? pathOf(t.ref.url),
    category: 'Accessibility',
    viewport: vpLabel(t),
    stepsToReproduce: [
      `Open ${t.ref.url} in ${t.ctx.device(t.viewport)}`,
      f.selector ? `Inspect the element ${f.selector}` : 'Inspect the page',
    ],
    recheck: { kind: 'a11y', url: t.ref.url, rule: f.ruleId, width: t.viewport.width },
    ...f,
  };
}

export async function scenarioFor(
  t: A11yTarget,
  name: string,
  failed: boolean,
  details: Record<string, unknown> = {},
): Promise<void> {
  await t.ctx.scenario({
    testingType: 'accessibility',
    name: `${name}: ${pathOf(t.ref.url)} @ ${vpLabel(t)}`,
    status: failed ? 'failed' : 'passed',
    pageUrl: t.ref.url,
    viewport: vpLabel(t),
    details,
  });
}

/** One finding per axe rule per page, listing every affected element (never one bug per element). */
export async function reportAxe(t: A11yTarget, violations: AxeViolation[]): Promise<void> {
  await scenarioFor(t, 'axe-core: no WCAG 2.2 AA violations', violations.length > 0, {
    rules: violations.map((v) => [v.id, v.impact, v.nodes.length]),
  });
  for (const v of violations) {
    const first = v.nodes[0]!;
    const criterion = wcagCriterion(v.tags);
    const level = wcagLevel(v.tags);
    await t.ctx.finding(
      a11yFinding(t, {
        ruleId: `a11y.axe.${v.id}`,
        fingerprint: `axe:${v.id}:${first.target}`,
        section: `Element ${first.target}`,
        title: `${v.help} (${v.nodes.length} element${v.nodes.length === 1 ? '' : 's'})`.slice(
          0,
          80,
        ),
        currentBehavior: `axe-core rule "${v.id}" (${v.impact}) fails on ${v.nodes.length} element(s), for example: ${first.html}`,
        expectedBehavior: `Meets WCAG ${criterion ?? ''}${level ? ` (level ${level})` : ''}: ${v.help}.`,
        uxImpact:
          'People who use screen readers, keyboards or have low vision cannot use this part of the page.',
        recommendation: `Fix the elements listed in the evidence. Guidance: ${v.helpUrl}`,
        severity: severityForImpact(v.impact, t.isKey),
        wcagCriterion: criterion,
        selector: first.target,
        confidence: 0.95,
        notes: {
          axeRule: v.id,
          impact: v.impact,
          level,
          helpUrl: v.helpUrl,
          tags: v.tags,
          elements: v.nodes,
        },
      }),
      { page: t.page },
    );
  }
}
