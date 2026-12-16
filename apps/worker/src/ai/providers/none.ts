import { AiUnavailableError, type AIProvider } from '../provider';

/** No AI: every deterministic check still runs; report text uses templates. */
export const noneProvider: AIProvider = {
  id: 'none',
  label: 'None (deterministic checks only)',
  complete: () => Promise.reject(new AiUnavailableError('AI is turned off')),
};
