import { createHash } from 'node:crypto';
import type { ZodType, ZodTypeDef } from 'zod';
import { logger } from '../logger';
import { AiUnavailableError, type AIProvider, type AiRequest } from './provider';

export interface AiServiceOptions {
  provider: AIProvider;
  /** Total tokens allowed for this run (input + output). */
  tokenBudget: number;
  timeoutMs: number;
  log(message: string, level?: string): Promise<void>;
}

/** Pulls a JSON object out of a reply that may be wrapped in prose or a code fence. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1];
  const candidate = (fenced ?? text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error('Reply contained no JSON object');
  }
}

/**
 * Serial, budgeted, cached AI calls that return Zod-validated JSON (spec §8.1).
 * A failed call returns null and is logged; callers fall back to deterministic results.
 */
export class AiService {
  private chain: Promise<unknown> = Promise.resolve();
  private used = 0;
  private readonly cache = new Map<string, unknown>();
  private disabledReason: string | null = null;
  calls = 0;
  failures = 0;

  constructor(private readonly o: AiServiceOptions) {}

  get enabled(): boolean {
    return this.o.provider.id !== 'none' && !this.disabledReason;
  }
  get providerLabel(): string {
    return this.o.provider.label;
  }
  get providerId(): AIProvider['id'] {
    return this.o.provider.id;
  }
  get tokensUsed(): number {
    return this.used;
  }

  /** One at a time: the CLI is not meant to be run in parallel (spec §8.1). */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async json<T>(
    schema: ZodType<T, ZodTypeDef, unknown>,
    req: AiRequest,
    cacheKey?: string,
  ): Promise<T | null> {
    if (!this.enabled) return null;
    const key = createHash('sha256')
      .update(cacheKey ?? `${req.system}\n${req.prompt}\n${(req.imagePaths ?? []).join(',')}`)
      .digest('hex');
    if (this.cache.has(key)) return this.cache.get(key) as T;
    return this.serial(async () => {
      if (this.used >= this.o.tokenBudget) {
        await this.o.log(
          'AI token budget for this run is used up; skipping further AI calls',
          'warn',
        );
        return null;
      }
      let prompt = req.prompt;
      for (let attempt = 0; attempt < 2; attempt++) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), this.o.timeoutMs);
        try {
          this.calls++;
          const reply = await this.o.provider.complete({ ...req, prompt }, ac.signal);
          this.used += reply.tokens;
          const parsed = schema.safeParse(extractJson(reply.text));
          if (parsed.success) {
            this.cache.set(key, parsed.data);
            return parsed.data;
          }
          // Retry once with the validation error (spec §8.1).
          prompt = `${req.prompt}\n\nYour previous reply was invalid JSON for the schema: ${parsed.error.issues
            .slice(0, 5)
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')}. Return only corrected JSON.`;
        } catch (err) {
          if (err instanceof AiUnavailableError) {
            this.failures++;
            this.disabledReason = err.message;
            await this.o.log(`AI turned off for the rest of this run: ${err.message}`, 'warn');
            return null;
          }
          if (attempt === 1) break;
          prompt = `${req.prompt}\n\nYour previous reply could not be read as JSON. Return only the JSON object.`;
        } finally {
          clearTimeout(timer);
        }
      }
      this.failures++;
      logger.warn({ calls: this.calls }, 'AI reply discarded after retry');
      await this.o.log('An AI reply was invalid after one retry and was skipped', 'warn');
      return null;
    });
  }
}
