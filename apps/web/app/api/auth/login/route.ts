import { prisma } from '@qa-pilot/db';
import { normalizeEmail, verifyPassword } from '@qa-pilot/shared/password';
import { rateLimit } from '@/lib/rate-limit';
import { COOKIE_NAME, cookieOptions, createSessionToken } from '@/lib/session';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

const FAIL = 'Invalid email or password.';

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!rateLimit(`login:${ip}`, 8, 60_000))
    return Response.json(
      { error: 'Too many attempts. Wait a minute and try again.' },
      { status: 429 },
    );
  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
    password?: unknown;
  } | null;
  if (
    typeof body?.email !== 'string' ||
    typeof body.password !== 'string' ||
    body.email.length > 254 ||
    body.password.length > 256
  )
    return Response.json({ error: FAIL }, { status: 400 });
  const email = normalizeEmail(body.email);
  const user = await prisma.user.findUnique({ where: { email } });
  // Always runs a full hash comparison, so unknown emails take as long as wrong passwords.
  const ok = await verifyPassword(body.password, user?.passwordHash ?? null);
  if (!user || !ok) return Response.json({ error: FAIL }, { status: 401 });
  const token = await createSessionToken(user.email);
  if (!token)
    return Response.json(
      { error: 'The portal is not set up for login yet. Run "pnpm run setup" and restart.' },
      { status: 500 },
    );
  (await cookies()).set(COOKIE_NAME, token, cookieOptions(new URL(req.url).protocol === 'https:'));
  return Response.json({ ok: true });
}
