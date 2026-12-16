import { templateSummary, type RunStats } from '@qa-pilot/shared';
import { loadPrompt, untrusted } from './prompts';
import { SummarySchema, type ExecutiveSummary } from './schemas';

export { templateSummary, type RunStats };
import type { AiService } from './service';

export async function executiveSummary(
  ai: AiService,
  s: RunStats,
): Promise<{ summary: ExecutiveSummary; source: 'ai' | 'template' }> {
  const fallback = { summary: templateSummary(s), source: 'template' as const };
  if (!ai.enabled) return fallback;
  const res = await ai.json(SummarySchema, {
    system: await loadPrompt('system-qa-lead'),
    prompt: `${await loadPrompt('executive-summary')}\n\n${untrusted('run statistics (JSON)', JSON.stringify(s))}`,
  });
  if (!res) return fallback;
  // The AI may only reference bugs that exist.
  const ids = new Set(s.topBugs.map((b) => b.id));
  return {
    summary: { ...res, criticalFindings: res.criticalFindings.filter((c) => ids.has(c.id)) },
    source: 'ai',
  };
}
