import { prisma, toJson } from '@qa-pilot/db';
import type { BrowserId, LoginInput } from '@qa-pilot/shared';
import { decryptJson, maskEmail } from '@qa-pilot/shared/crypto';
import type { BrowserPool } from '../browser/pool';
import { env } from '../env';
import type { SafetyGuard } from '../safety';
import { signIn } from './login';

interface Deps {
  runId: string;
  guard: SafetyGuard;
  pool: BrowserPool;
  browserId: BrowserId;
  targetUrl: string;
  emit: (message: string, level?: 'info' | 'warn' | 'error') => Promise<void>;
}

/**
 * Signs in for a run that has stored credentials. Returns the session and the page we landed on,
 * or null when the run has no login. A failed sign-in stops the run: testing a protected site while
 * logged out would produce misleading results.
 */
export async function signInForRun(
  deps: Deps,
): Promise<{ storageState: string; landedUrl: string } | null> {
  const row = await prisma.run.findUnique({
    where: { id: deps.runId },
    select: { credentials: true },
  });
  if (!row?.credentials) return null;
  const creds = decryptJson<LoginInput>(row.credentials, env.CREDENTIAL_KEY);
  const info = { emailMasked: maskEmail(creds.email), loginUrl: creds.loginUrl };
  const result = await signIn(
    {
      guard: deps.guard,
      pool: deps.pool,
      browserId: deps.browserId,
      targetUrl: deps.targetUrl,
      log: (m) => deps.emit(m),
    },
    creds,
  );
  await prisma.run.update({
    where: { id: deps.runId },
    data: { authInfo: toJson({ ...info, status: result.ok ? 'signed_in' : 'failed' }) },
  });
  if (!result.ok) throw new Error(`Login failed: ${result.reason}`);
  await deps.emit(`Signed in as ${info.emailMasked}; testing as a logged-in user`);
  return { storageState: result.storageState, landedUrl: result.landedUrl };
}

/** The password is only needed until sign-in; it is wiped as soon as the run ends, whatever the outcome. */
export async function clearCredentials(runId: string): Promise<void> {
  await prisma.run
    .update({ where: { id: runId }, data: { credentials: null } })
    .catch(() => undefined);
}
