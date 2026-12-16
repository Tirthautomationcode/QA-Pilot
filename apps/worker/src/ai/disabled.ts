import { noneProvider } from './providers/none';
import { AiService } from './service';

/** An AI service that never calls anything (provider `none`, and every recheck run). */
export const createDisabledAi = (): AiService =>
  new AiService({
    provider: noneProvider,
    tokenBudget: 0,
    timeoutMs: 1000,
    log: async () => undefined,
  });
