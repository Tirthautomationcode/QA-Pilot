import { prisma } from '@qa-pilot/db';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Re-run: copies the URL/config of a run whose authorization was already confirmed. */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const src = await prisma.run.findUnique({ where: { id } });
  if (!src || !src.authorizationConfirmed)
    return Response.json({ error: 'Run not found.' }, { status: 404 });
  if (src.authInfo)
    return Response.json(
      {
        error:
          'This run used a login. Start a new run from the home page and enter the login again; passwords are not kept.',
      },
      { status: 409 },
    );
  const run = await prisma.run.create({
    data: {
      targetUrl: src.targetUrl,
      normalizedDomain: src.normalizedDomain,
      config: src.config,
      authorizationConfirmed: true,
      authorizationAt: new Date(),
    },
  });
  await prisma.runEvent.create({
    data: { runId: run.id, message: `Run queued (re-run of ${id})` },
  });
  return Response.json({ id: run.id }, { status: 201 });
}
