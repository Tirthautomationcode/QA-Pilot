import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

const globalForPrisma = globalThis as unknown as { __qaPilotPrisma?: PrismaClient };

/** Shared Prisma client (singleton, survives Next.js hot reload). */
export const prisma: PrismaClient = globalForPrisma.__qaPilotPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.__qaPilotPrisma = prisma;

/** JSON-in-string helpers (keeps the schema portable across SQLite/PostgreSQL). */
export function toJson(value: unknown): string {
  return JSON.stringify(value);
}
export function fromJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
