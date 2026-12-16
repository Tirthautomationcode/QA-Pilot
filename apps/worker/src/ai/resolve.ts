import type { Env } from '@qa-pilot/shared';
import { AiService } from './service';
import { createAnthropicApiProvider } from './providers/anthropic-api';
import { checkClaudeCli, createClaudeCliProvider } from './providers/claude-cli';
import { noneProvider } from './providers/none';
import type { AIProvider } from './provider';

export interface ResolvedAi {
  provider: AIProvider;
  /** Shown in the UI when the requested provider could not be used. */
  notice: string | null;
}

/**
 * Picks the provider from AI_PROVIDER. claude-cli falls back to `none` if the command is missing or
 * not logged in, and anthropic-api falls back if there is no key (spec §8.1).
 */
export async function resolveProvider(
  env: Pick<Env, 'AI_PROVIDER' | 'ANTHROPIC_API_KEY' | 'ANTHROPIC_MODEL'>,
  wantAi: boolean,
): Promise<ResolvedAi> {
  if (!wantAi || env.AI_PROVIDER === 'none')
    return {
      provider: noneProvider,
      notice: wantAi ? null : 'AI analysis was turned off for this run',
    };
  if (env.AI_PROVIDER === 'anthropic-api') {
    if (!env.ANTHROPIC_API_KEY)
      return {
        provider: noneProvider,
        notice: 'ANTHROPIC_API_KEY is not set, so AI analysis is off',
      };
    return {
      provider: createAnthropicApiProvider(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL),
      notice: null,
    };
  }
  const check = await checkClaudeCli();
  return check.ok
    ? { provider: createClaudeCliProvider(), notice: null }
    : { provider: noneProvider, notice: `AI analysis is off: ${check.reason}` };
}

export function createAiService(
  resolved: ResolvedAi,
  log: (m: string, l?: string) => Promise<void>,
  budget = { tokenBudget: 400_000, timeoutMs: 180_000 },
): AiService {
  return new AiService({ provider: resolved.provider, log, ...budget });
}
