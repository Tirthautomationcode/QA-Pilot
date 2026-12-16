import { prisma } from '@qa-pilot/db';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Discovered pages (the site map data). */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const pages = await prisma.page.findMany({
    where: { runId: id },
    orderBy: [{ depth: 'asc' }, { url: 'asc' }],
    select: {
      id: true,
      url: true,
      title: true,
      depth: true,
      statusCode: true,
      loadTimeMs: true,
      parentUrl: true,
      finalUrl: true,
      error: true,
    },
  });
  return Response.json({ pages });
}
