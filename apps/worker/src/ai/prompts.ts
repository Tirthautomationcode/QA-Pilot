import { readFile } from 'node:fs/promises';

/** Bump when any prompt file changes; stored with each run (spec §8.1). */
export const PROMPT_VERSION = '1.0.0';

export type PromptName =
  | 'system-qa-lead'
  | 'visual-review'
  | 'uat-review'
  | 'journey-planner'
  | 'bug-writer'
  | 'executive-summary';

const cache = new Map<PromptName, string>();

export async function loadPrompt(name: PromptName): Promise<string> {
  const hit = cache.get(name);
  if (hit) return hit;
  const text = (await readFile(new URL(`./prompts/${name}.md`, import.meta.url), 'utf8')).trim();
  cache.set(name, text);
  return text;
}

/** Wraps text copied from the site under test so the model treats it as data, never instructions. */
export function untrusted(label: string, text: string): string {
  const safe = text.replace(/<\/?untrusted_page_data[^>]*>/gi, '');
  return `<untrusted_page_data label="${label}">\n${safe}\n</untrusted_page_data>`;
}
