import { prisma } from '@qa-pilot/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const runs = await prisma.run.count();
  return Response.json({ ok: true, runs });
}
