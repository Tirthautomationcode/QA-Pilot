import Link from 'next/link';
import { prisma } from '@qa-pilot/db';
import { gradeFor } from '@qa-pilot/shared';
import { RerunButton } from '@/components/rerun-button';

export const dynamic = 'force-dynamic';

export default async function History() {
  const runs = await prisma.run.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { _count: { select: { bugs: { where: { status: 'confirmed' } } } } },
  });
  return (
    <main id="main" className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="mb-6 text-2xl font-semibold">Run history</h1>
      {runs.length === 0 ? (
        <p className="text-slate-600">
          No runs yet.{' '}
          <Link href="/" className="text-indigo-700 underline">
            Start your first test
          </Link>
          .
        </p>
      ) : (
        <div className="glass overflow-x-auto rounded-xl p-2">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Past test runs</caption>
            <thead>
              <tr className="border-b border-slate-300">
                <th scope="col" className="py-2 pr-3">
                  URL
                </th>
                <th scope="col" className="pr-3">
                  Date
                </th>
                <th scope="col" className="pr-3">
                  Duration
                </th>
                <th scope="col" className="pr-3">
                  Bugs
                </th>
                <th scope="col" className="pr-3">
                  Score
                </th>
                <th scope="col" className="pr-3">
                  Status
                </th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const secs =
                  r.startedAt && r.finishedAt
                    ? Math.round((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000)
                    : null;
                return (
                  <tr key={r.id} className="border-b border-slate-200">
                    <td className="max-w-xs truncate py-2 pr-3">
                      <Link
                        href={r.status === 'completed' ? `/runs/${r.id}/report` : `/runs/${r.id}`}
                        className="text-indigo-700 underline"
                      >
                        {r.targetUrl}
                      </Link>
                    </td>
                    <td className="pr-3">{r.createdAt.toLocaleString()}</td>
                    <td className="pr-3">{secs === null ? '—' : `${secs}s`}</td>
                    <td className="pr-3">{r._count.bugs}</td>
                    <td className="pr-3">
                      {r.qualityScore === null
                        ? '—'
                        : `${r.qualityScore} (${gradeFor(r.qualityScore)})`}
                    </td>
                    <td className="pr-3 capitalize">{r.status}</td>
                    <td>
                      <RerunButton runId={r.id} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
