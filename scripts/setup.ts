import { config } from 'dotenv';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const run = (cmd: string, cwd = '.') => {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd, env: process.env });
};

if (!existsSync('.env')) copyFileSync('.env.example', '.env');
config({ path: '.env' });
for (const d of ['data', 'storage']) mkdirSync(d, { recursive: true });

run('pnpm --filter @qa-pilot/db exec prisma generate');
run('pnpm --filter @qa-pilot/db exec prisma db push --skip-generate');
run(
  'pnpm exec playwright install chromium firefox webkit || echo "Playwright not installed yet (added in Phase 2) - skipping"',
);
console.log('\nSetup complete. Run: pnpm dev');
