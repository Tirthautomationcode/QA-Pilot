import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '@qa-pilot/shared';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
config({ path: path.join(root, '.env') });

export const ROOT_DIR = root;
const parsed = loadEnv();
export const env = { ...parsed, STORAGE_DIR: path.resolve(root, parsed.STORAGE_DIR) };
