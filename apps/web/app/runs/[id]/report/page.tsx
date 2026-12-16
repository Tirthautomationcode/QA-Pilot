import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buildReport } from '@qa-pilot/report';
import { ReportView } from '@/components/report/report-view';

export const dynamic = 'force-dynamic';

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const report = await buildReport(id);
  if (!report) notFound();
  if (report.run.status === 'queued' || report.run.status === 'running')
    return (
      <main id="main" className="mx-auto max-w-2xl px-6 py-10">
        <h1 className="mb-2 text-2xl font-semibold">Report not ready</h1>
        <p className="text-slate-600">
          This run is still in progress.{' '}
          <Link href={`/runs/${id}`} className="text-indigo-700 underline">
            Watch it live
          </Link>
          .
        </p>
      </main>
    );
  return <ReportView report={report} />;
}
