import { cookies } from 'next/headers';
import { COOKIE_NAME } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST() {
  (await cookies()).delete(COOKIE_NAME);
  return Response.json({ ok: true });
}
