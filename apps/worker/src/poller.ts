import { prisma } from '@qa-pilot/db';
import type { JobQueue } from './queue';
import { logger } from './logger';

export type RunHandler = (runId: string) => Promise<void>;

/**
 * Polls the database for queued runs and hands them to the queue.
 * Web and worker only communicate through the database.
 */
export function startPoller(queue: JobQueue, handler: RunHandler, intervalMs: number) {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      const queued = await prisma.run.findMany({
        where: { status: 'queued' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
        take: 20,
      });
      for (const { id } of queued) {
        if (queue.has(id)) continue;
        void queue
          .enqueue(id, () => handler(id))
          .catch((err) => logger.error({ err, runId: id }, 'run job failed'));
      }
    } catch (err) {
      logger.error({ err }, 'poll failed');
    }
  };
  const timer = setInterval(tick, intervalMs);
  void tick();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
