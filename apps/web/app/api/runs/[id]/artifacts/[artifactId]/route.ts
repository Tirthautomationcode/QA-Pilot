import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@qa-pilot/db';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string; artifactId: string }> };

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.json': 'application/json',
  '.zip': 'application/zip',
};

/** Serves a stored artifact. Only keys recorded in the database, inside STORAGE_DIR, are readable. */
export async function GET(_req: Request, { params }: Ctx) {
  const { id, artifactId } = await params;
  const artifact = await prisma.artifact.findFirst({ where: { id: artifactId, runId: id } });
  if (!artifact) return Response.json({ error: 'Not found.' }, { status: 404 });
  const root = path.resolve(process.env.STORAGE_DIR ?? './storage');
  const full = path.resolve(root, artifact.storageKey);
  if (!full.startsWith(root + path.sep))
    return Response.json({ error: 'Not found.' }, { status: 404 });
  try {
    const data = await readFile(full);
    return new Response(new Uint8Array(data), {
      headers: {
        'Content-Type': TYPES[path.extname(full)] ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return Response.json({ error: 'File missing.' }, { status: 404 });
  }
}
