import { readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { AiUnavailableError, estimateTokens, type AIProvider } from '../provider';

const mediaType = (f: string) =>
  (/\.jpe?g$/i.test(f) ? 'image/jpeg' : 'image/png') as 'image/jpeg' | 'image/png';

/** Anthropic SDK provider. The key is read from the environment and never logged. */
export function createAnthropicApiProvider(apiKey: string, model: string): AIProvider {
  const client = new Anthropic({ apiKey });
  return {
    id: 'anthropic-api',
    label: `Claude API (${model})`,
    async complete(req, signal) {
      const images = await Promise.all(
        (req.imagePaths ?? []).map(async (f, i) => [
          { type: 'text' as const, text: `Screenshot S${i + 1}:` },
          {
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: mediaType(f),
              data: (await readFile(f)).toString('base64'),
            },
          },
        ]),
      );
      try {
        const res = await client.messages.create(
          {
            model,
            max_tokens: 4096,
            system: req.system,
            messages: [
              { role: 'user', content: [...images.flat(), { type: 'text', text: req.prompt }] },
            ],
          },
          { signal },
        );
        const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
        return {
          text,
          tokens:
            res.usage.input_tokens + res.usage.output_tokens || estimateTokens(req.prompt, text),
        };
      } catch (err) {
        // Never echo the SDK error object: it may carry request headers.
        const status = (err as { status?: number }).status;
        throw new AiUnavailableError(
          `Anthropic API call failed${status ? ` (HTTP ${status})` : ''}`,
        );
      }
    },
  };
}
