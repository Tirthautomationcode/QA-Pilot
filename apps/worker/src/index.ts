import { prisma } from '@qa-pilot/db';
import { env } from './env';
import { logger } from './logger';
import { InProcessJobQueue } from './queue';
import { startPoller } from './poller';
import { runPipeline } from './orchestrator';

async function main() {
  await prisma.$connect();
  // Runs left "running" by a crashed worker cannot resume; mark them failed.
  const stale = await prisma.run.updateMany({
    where: { status: 'running' },
    data: {
      status: 'failed',
      error: 'Worker restarted while the run was in progress.',
      finishedAt: new Date(),
    },
  });
  if (stale.count) logger.warn({ count: stale.count }, 'marked interrupted runs as failed');

  // Safety net: credentials are only kept while a run needs them.
  await prisma.run.updateMany({
    where: { status: { in: ['completed', 'failed', 'cancelled'] }, credentials: { not: null } },
    data: { credentials: null },
  });

  const queue = new InProcessJobQueue(env.WORKER_CONCURRENCY);
  const stop = startPoller(queue, runPipeline, env.WORKER_POLL_MS);
  logger.info(
    { concurrency: env.WORKER_CONCURRENCY, aiProvider: env.AI_PROVIDER },
    'QA Pilot worker started',
  );

  const shutdown = async () => {
    stop();
    await queue.onIdle();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'worker crashed on startup');
  process.exit(1);
});
