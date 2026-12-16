/**
 * Portal login session: a signed, expiring cookie ("<payload>.<hmac>"), checked with Web Crypto so the
 * same code runs in middleware (edge) and in route handlers. No session table: logging out removes the
 * cookie, and a session expires on its own after SESSION_HOURS.
 */
export const COOKIE_NAME = 'qp_session';
export const SESSION_HOURS = 12;

export interface Session {
  email: string;
  exp: number; // epoch ms
}

const enc = new TextEncoder();
const b64url = (bytes: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64url = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hmacKey(): Promise<CryptoKey | null> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) return null;
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function createSessionToken(email: string): Promise<string | null> {
  const key = await hmacKey();
  if (!key) return null;
  const payload = b64url(
    enc.encode(JSON.stringify({ email, exp: Date.now() + SESSION_HOURS * 3_600_000 })),
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return `${payload}.${b64url(sig)}`;
}

export async function readSessionToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  const key = await hmacKey();
  if (!payload || !sig || !key) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', key, fromB64url(sig), enc.encode(payload));
    if (!ok) return null;
    const session = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as Session;
    return typeof session.email === 'string' && session.exp > Date.now() ? session : null;
  } catch {
    return null;
  }
}

export const cookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure,
  path: '/',
  maxAge: SESSION_HOURS * 3600,
});
