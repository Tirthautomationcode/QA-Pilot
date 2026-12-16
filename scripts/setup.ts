import { config } from 'dotenv';
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';

const run = (cmd: string, cwd = '.') => {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd, env: process.env });
};

if (!existsSync('.env')) copyFileSync('.env.example', '.env');

/** Secrets that must exist in .env: created once, never overwritten. */
function ensureSecret(name: string): void {
  const text = readFileSync('.env', 'utf8');
  if (new RegExp(`^${name}="[^"]+"`, 'm').test(text)) return;
  const value = randomBytes(32).toString('base64');
  const line = `${name}="${value}"`;
  const existing = new RegExp(`^${name}=.*$`, 'm');
  if (existing.test(text))
    writeFileSync(
      '.env',
      text.replace(existing, () => line),
    );
  else appendFileSync('.env', `\n${line}\n`);
  console.log(`Created ${name} in .env`);
}
ensureSecret('CREDENTIAL_KEY'); // encrypts login details entered for protected sites
ensureSecret('SESSION_SECRET'); // signs the portal login cookie

config({ path: '.env' });
for (const d of ['data', 'storage']) mkdirSync(d, { recursive: true });

run('pnpm --filter @qa-pilot/db exec prisma generate');
run('pnpm --filter @qa-pilot/db exec prisma db push --skip-generate');
// Playwright is a dependency of the worker, not of the repo root.
run('pnpm --filter @qa-pilot/worker exec playwright install chromium firefox webkit');
console.log('\nSetup complete. Create your portal login with: pnpm run create-user -- <email>');
console.log('Then run: pnpm dev');
