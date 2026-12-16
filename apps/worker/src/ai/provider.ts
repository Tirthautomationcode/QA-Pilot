/** One AI call: a system prompt, a user prompt and optional screenshots (absolute file paths). */
export interface AiRequest {
  system: string;
  prompt: string;
  imagePaths?: string[];
}

export interface AiReply {
  text: string;
  /** Rough token usage, for the per-run budget. */
  tokens: number;
}

export interface AIProvider {
  readonly id: 'none' | 'claude-cli' | 'anthropic-api';
  /** Human-readable name shown on the run page and in the report footer. */
  readonly label: string;
  complete(req: AiRequest, signal: AbortSignal): Promise<AiReply>;
}

export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

/** ~4 characters per token; good enough for a budget guard. */
export const estimateTokens = (...texts: string[]) =>
  Math.ceil(texts.reduce((n, t) => n + t.length, 0) / 4);
