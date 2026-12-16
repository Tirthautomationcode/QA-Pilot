import { prisma, fromJson } from '@qa-pilot/db';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const rows = await prisma.artifact.findMany({
    where: { runId: id, type: 'screenshot' },
    orderBy: { createdAt: 'desc' },
    take: 12,
  });
  return Response.json({
    artifacts: rows.map((a) => ({
      id: a.id,
      url: `/api/runs/${id}/artifacts/${a.id}`,
      label:
        fromJson<{ label?: string; url?: string }>(a.meta, {}).label ??
        fromJson<{ url?: string }>(a.meta, {}).url ??
        'Screenshot',
    })),
  });
}
