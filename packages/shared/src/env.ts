import { z } from 'zod';

export const EnvSchema = z.object({
  DATABASE_URL: z.string().default('file:../../../data/qa-pilot.db'),
  STORAGE_DIR: z.string().default('./storage'),
  AI_PROVIDER: z.enum(['claude-cli', 'none', 'anthropic-api']).default('claude-cli'),
  ANTHROPIC_API_KEY: z.string().optional(),
  /** 32 bytes, base64. Encrypts login credentials while a run needs them. Created by `pnpm run setup`. */
  CREDENTIAL_KEY: z.string().optional(),
  /** Signs portal login cookies. Created by `pnpm run setup`. */
  SESSION_SECRET: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-5-5'),
  WORKER_POLL_MS: z.coerce.number().int().min(250).default(2000),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
  QA_ALLOW_PRIVATE_TARGETS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});
export type Env = z.infer<typeof EnvSchema>;

/** Parses and validates environment variables. Throws a readable error if invalid. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${msg}`);
  }
  return parsed.data;
}
