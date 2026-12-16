import { loadPrompt, untrusted } from './prompts';
import { BugWriterSchema } from './schemas';
import type { AiService } from './service';

export interface Wording {
  title: string;
  currentBehavior: string;
  uxImpact: string;
  recommendation: string;
}

const FACT = /\d+(?:[.,]\d+)?|\/[\w\-./%]+|#[\w-]+|"[^"]{2,60}"/g;

const NUM = /\d+(?:[.,]\d+)?/g;
const has = (text: string, facts: string[]) =>
  facts.every((f) => text.includes(f.toLowerCase().replace(/^"|"$/g, '')));

/**
 * Facts that must survive polishing: every number, path, id and quoted text of a field has to be
 * in the rewritten field (title facts may also appear in currentBehavior). The rewrite may not
 * introduce any number that the original did not have.
 */
export function preservesFacts(original: Wording, polished: Wording): boolean {
  const low = (...t: string[]) => t.join(' ').toLowerCase();
  const facts = (t: string) => t.match(FACT) ?? [];
  const ok =
    has(low(polished.currentBehavior), facts(original.currentBehavior)) &&
    has(low(polished.title, polished.currentBehavior), facts(original.title)) &&
    has(low(polished.recommendation), facts(original.recommendation));
  const allowed = new Set(Object.values(original).join(' ').match(NUM) ?? []);
  const added = (Object.values(polished).join(' ').match(NUM) ?? []).some((n) => !allowed.has(n));
  return ok && !added;
}

export interface PolishItem {
  id: string;
  wording: Wording;
}

/**
 * Rewrites bug text in batches (the AI is slow, so one call covers several bugs). A rewrite that
 * drops or changes a fact is rejected and the original wording stays.
 */
export async function polishWording(
  ai: AiService,
  items: PolishItem[],
  batchSize = 8,
): Promise<Map<string, Wording>> {
  const out = new Map<string, Wording>();
  if (!ai.enabled) return out;
  const system = await loadPrompt('system-qa-lead');
  const task = await loadPrompt('bug-writer');
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const res = await ai.json(BugWriterSchema, {
      system,
      prompt: `${task}\n\n${untrusted('findings (JSON)', JSON.stringify(batch.map((b) => ({ id: b.id, ...b.wording }))))}`,
    });
    for (const r of res?.bugs ?? []) {
      const original = batch.find((b) => b.id === r.id);
      if (!original) continue;
      const w = {
        title: r.title,
        currentBehavior: r.currentBehavior,
        uxImpact: r.uxImpact,
        recommendation: r.recommendation,
      };
      if (preservesFacts(original.wording, w)) out.set(r.id, w);
    }
  }
  return out;
}
