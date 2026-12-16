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

/** Login credentials are encrypted with this key. Created once; never overwritten. */
function ensureCredentialKey(): void {
  const text = readFileSync('.env', 'utf8');
  const key = randomBytes(32).toString('base64');
  if (/^CREDENTIAL_KEY="[^"]+"/m.test(text)) return;
  if (/^CREDENTIAL_KEY=.*$/m.test(text))
    writeFileSync('.env', text.replace(/^CREDENTIAL_KEY=.*$/m, `CREDENTIAL_KEY="${key}"`));
  else appendFileSync('.env', `\nCREDENTIAL_KEY="${key}"\n`);
  console.log('Created CREDENTIAL_KEY in .env');
}
ensureCredentialKey();
config({ path: '.env' });
for (const d of ['data', 'storage']) mkdirSync(d, { recursive: true });

run('pnpm --filter @qa-pilot/db exec prisma generate');
run('pnpm --filter @qa-pilot/db exec prisma db push --skip-generate');
// Playwright is a dependency of the worker, not of the repo root.
run('pnpm --filter @qa-pilot/worker exec playwright install chromium firefox webkit');
console.log('\nSetup complete. Run: pnpm dev');
