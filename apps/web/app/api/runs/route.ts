import { prisma, toJson } from '@qa-pilot/db';
import { CreateRunInputSchema } from '@qa-pilot/shared';
import { rateLimit } from '@/lib/rate-limit';
import { getCounts } from '@/lib/run-counts';
import { toRunDto } from '@/lib/run-dto';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!rateLimit(`create:${ip}`)) {
    return Response.json({ error: 'Too many requests. Try again in a minute.' }, { status: 429 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = CreateRunInputSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const { url, config } = parsed.data;
  const run = await prisma.run.create({
    data: {
      targetUrl: url,
      normalizedDomain: new URL(url).hostname,
      config: toJson(config),
      authorizationConfirmed: true,
      authorizationAt: new Date(),
    },
  });
  await prisma.runEvent.create({ data: { runId: run.id, message: 'Run queued' } });
  return Response.json({ id: run.id }, { status: 201 });
}

export async function GET() {
  const runs = await prisma.run.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  const dtos = await Promise.all(runs.map(async (r) => toRunDto(r, await getCounts(r.id))));
  return Response.json({ runs: dtos });
}
