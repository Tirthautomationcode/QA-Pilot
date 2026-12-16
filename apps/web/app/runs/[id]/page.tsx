import { notFound } from 'next/navigation';
import { prisma } from '@qa-pilot/db';
import { RunView } from '@/components/run-view';
import { getCounts } from '@/lib/run-counts';
import { toRunDto } from '@/lib/run-dto';

export const dynamic = 'force-dynamic';

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await prisma.run.findUnique({ where: { id } });
  if (!run) notFound();
  return <RunView initial={toRunDto(run, await getCounts(id))} />;
}
