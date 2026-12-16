import { z } from 'zod';
import { ALL_VIEWPORT_WIDTHS, BROWSERS, TESTING_TYPES, QUICK_VIEWPORT_WIDTHS } from './constants';
import { normalizeUrl } from './url';

export const RunConfigSchema = z.object({
  maxPages: z.number().int().min(1).max(300).default(30),
  maxDepth: z.number().int().min(0).max(10).default(3),
  browsers: z.array(z.enum(BROWSERS)).min(1).default(['chromium', 'firefox', 'webkit']),
  viewports: z.array(z.number().int().min(200).max(4000)).min(1).default(ALL_VIEWPORT_WIDTHS),
  testingTypes: z
    .array(z.enum(TESTING_TYPES))
    .min(1)
    .default([...TESTING_TYPES]),
  aiVisualAnalysis: z.boolean().default(true),
  mode: z.enum(['quick', 'standard', 'deep']).default('standard'),
  respectRobotsTxt: z.boolean().default(true),
  maxRunMinutes: z.number().int().min(1).max(240).default(30),
  /** Playwright storageState JSON. Set in memory by the worker after signing in; never stored. */
  storageState: z.string().optional(),
});
export type RunConfig = z.infer<typeof RunConfigSchema>;

export const VIEWPORT_PRESETS = {
  quick: QUICK_VIEWPORT_WIDTHS,
  full: ALL_VIEWPORT_WIDTHS,
} as const;

/**
 * Optional sign-in for protected sites. Sent once to the API, encrypted at rest (see crypto.ts),
 * used by the worker to sign in, and deleted when the run ends. Never part of RunConfig.
 */
export const LoginInputSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1, 'Enter the password.').max(256),
  /** Page that holds the login form. Optional: the worker looks for it. */
  loginUrl: z
    .string()
    .trim()
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      const r = normalizeUrl(v);
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: `Login page: ${r.error}` });
        return z.NEVER;
      }
      return r.url;
    }),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const CreateRunInputSchema = z.object({
  url: z.string().transform((v, ctx) => {
    const r = normalizeUrl(v);
    if (!r.ok) {
      ctx.addIssue({ code: 'custom', message: r.error });
      return z.NEVER;
    }
    return r.url;
  }),
  authorized: z.literal(true, {
    errorMap: () => ({ message: 'You must confirm you are authorized to test this site.' }),
  }),
  config: RunConfigSchema.default({}),
  login: LoginInputSchema.optional(),
});
export type CreateRunInput = z.infer<typeof CreateRunInputSchema>;
