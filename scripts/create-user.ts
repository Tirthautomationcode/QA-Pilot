import { config } from 'dotenv';
import { prisma } from '@qa-pilot/db';
import { EMAIL_PATTERN, hashPassword, normalizeEmail } from '@qa-pilot/shared/password';

/**
 * Creates or updates a portal user. Usage:
 *   pnpm run create-user -- you@example.com            (asks for the password)
 *   PORTAL_PASSWORD=... pnpm run create-user -- you@example.com
 * Only a salted hash is stored; the password itself is never written anywhere.
 */
config({ path: '.env' });
const email = normalizeEmail(process.argv.slice(2).find((a) => a !== '--') ?? '');
let password = process.env.PORTAL_PASSWORD ?? '';

async function ask(): Promise<string> {
  process.stdout.write('Password (hidden): ');
  const stdin = process.stdin;
  stdin.setRawMode?.(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  let value = '';
  return new Promise((resolve) => {
    stdin.on('data', (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode?.(false);
          stdin.pause();
          process.stdout.write('\n');
          return resolve(value);
        }
        if (c === '\u0003') process.exit(1);
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    });
  });
}

async function main(): Promise<void> {
  if (!EMAIL_PATTERN.test(email)) {
    console.error('Usage: pnpm run create-user -- <email>');
    process.exit(1);
  }
  if (!password) password = await ask();
  if (password.length < 8) {
    console.error('The password must have at least 8 characters.');
    process.exit(1);
  }
  const passwordHash = await hashPassword(password);
  await prisma.user.upsert({
    where: { email },
    create: { email, passwordHash },
    update: { passwordHash },
  });
  console.log(`Portal user saved: ${email}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
