import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load the monorepo-root .env so web and worker share one configuration.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
config({ path: path.join(root, '.env') });
process.env.STORAGE_DIR = path.resolve(root, process.env.STORAGE_DIR ?? './storage');

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@qa-pilot/db', '@qa-pilot/shared', '@qa-pilot/report'],
  serverExternalPackages: ['@prisma/client', 'exceljs', 'playwright'],
  // qa.config.ts (thresholds and score weights) lives in the repo root, outside this app.
  experimental: { externalDir: true },
};
export default nextConfig;
