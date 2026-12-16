import { prisma } from '@qa-pilot/db';
import { buildReport, bugsToCsv, reportToPdf, reportToXlsx } from '@qa-pilot/report';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string; format: string }> };

const TYPES = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const;

/** One PDF at a time: each one starts a browser. */
let pdfQueue: Promise<unknown> = Promise.resolve();

function fileName(url: string, ext: string): string {
  let host = 'site';
  try {
    host = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '-');
  } catch {
    /* keep default */
  }
  return `qa-report-${host}-${new Date().toISOString().slice(0, 10)}.${ext}`;
}

export async function GET(req: Request, { params }: Ctx) {
  const { id, format } = await params;
  if (!(format in TYPES)) return Response.json({ error: 'Unknown format.' }, { status: 404 });
  const ext = format as keyof typeof TYPES;
  const run = await prisma.run.findUnique({ where: { id }, select: { status: true } });
  if (!run) return Response.json({ error: 'Run not found.' }, { status: 404 });
  if (run.status === 'queued' || run.status === 'running')
    return Response.json({ error: 'The run is not finished yet.' }, { status: 409 });
  const report = await buildReport(id);
  if (!report) return Response.json({ error: 'Run not found.' }, { status: 404 });
  const baseUrl = new URL(req.url).origin;
  try {
    let body: string | Buffer;
    if (ext === 'csv') body = bugsToCsv(report, baseUrl);
    else if (ext === 'xlsx') body = await reportToXlsx(report, baseUrl);
    else {
      const job = pdfQueue.then(() => reportToPdf(report, baseUrl));
      pdfQueue = job.catch(() => undefined);
      body = await job;
    }
    return new Response(typeof body === 'string' ? body : new Uint8Array(body), {
      headers: {
        'Content-Type': TYPES[ext],
        'Content-Disposition': `attachment; filename="${fileName(report.run.targetUrl, ext)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('export failed', err);
    return Response.json({ error: 'Could not create the export.' }, { status: 500 });
  }
}
