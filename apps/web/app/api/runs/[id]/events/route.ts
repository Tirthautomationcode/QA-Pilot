import { prisma } from '@qa-pilot/db';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const FINAL = new Set(['completed', 'failed', 'cancelled']);

/** Server-Sent Events: `log` (RunEvent rows) and `run` (status/progress) messages. */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!(await prisma.run.findUnique({ where: { id }, select: { id: true } }))) {
    return Response.json({ error: 'Run not found.' }, { status: 404 });
  }
  let lastId = Number(req.headers.get('last-event-id') ?? 0) || 0;
  const enc = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      let busy = false;
      const send = (event: string, data: unknown, evId?: number) =>
        controller.enqueue(
          enc.encode(
            `${evId ? `id: ${evId}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
          ),
        );
      const tick = async () => {
        if (busy) return;
        busy = true;
        try {
          const events = await prisma.runEvent.findMany({
            where: { runId: id, id: { gt: lastId } },
            orderBy: { id: 'asc' },
            take: 200,
          });
          for (const e of events) {
            send(
              'log',
              {
                id: e.id,
                timestamp: e.timestamp.toISOString(),
                level: e.level,
                message: e.message,
              },
              e.id,
            );
            lastId = e.id;
          }
          const run = await prisma.run.findUnique({
            where: { id },
            select: { status: true, progress: true, qualityScore: true, error: true },
          });
          if (run) send('run', run);
          if (run && FINAL.has(run.status) && events.length === 0) {
            clearInterval(timer);
            controller.close();
          }
        } catch {
          clearInterval(timer);
          controller.close();
        } finally {
          busy = false;
        }
      };
      timer = setInterval(tick, 1000);
      void tick();
      req.signal.addEventListener('abort', () => {
        clearInterval(timer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
