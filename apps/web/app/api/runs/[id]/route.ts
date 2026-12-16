import { prisma } from '@qa-pilot/db';
import { getCounts } from '@/lib/run-counts';
import { toRunDto } from '@/lib/run-dto';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const run = await prisma.run.findUnique({ where: { id } });
  if (!run) return Response.json({ error: 'Run not found.' }, { status: 404 });
  return Response.json({ run: toRunDto(run, await getCounts(id)) });
}

/** DELETE = cancel. Queued runs are cancelled at once; running ones at the next checkpoint. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const run = await prisma.run.findUnique({ where: { id }, select: { status: true } });
  if (!run) return Response.json({ error: 'Run not found.' }, { status: 404 });
  if (run.status === 'queued') {
    await prisma.run.updateMany({
      where: { id, status: 'queued' },
      data: {
        status: 'cancelled',
        cancelRequested: true,
        finishedAt: new Date(),
        credentials: null,
      },
    });
    await prisma.runEvent.create({
      data: { runId: id, level: 'warn', message: 'Run cancelled by user' },
    });
  } else if (run.status === 'running') {
    await prisma.run.update({ where: { id }, data: { cancelRequested: true } });
    await prisma.runEvent.create({
      data: { runId: id, level: 'warn', message: 'Cancel requested…' },
    });
  }
  return Response.json({ ok: true });
}
