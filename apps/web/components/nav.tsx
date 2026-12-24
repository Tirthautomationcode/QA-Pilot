import { cookies } from 'next/headers';
import Link from 'next/link';
import { COOKIE_NAME, readSessionToken } from '@/lib/session';
import { LogoutButton } from './logout-button';
import { ThemeToggle } from './theme-toggle';

export async function Nav() {
  const session = await readSessionToken((await cookies()).get(COOKIE_NAME)?.value);
  return (
    <header className="glass-strong sticky top-0 z-30 border-x-0 border-t-0">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3"
      >
        <Link href="/" className="text-lg font-semibold">
          QA Pilot
        </Link>
        <div className="flex items-center gap-3">
          {session && (
            <>
              <Link href="/history" className="text-sm text-slate-700 hover:underline">
                History
              </Link>
              <span className="text-sm text-slate-600">{session.email}</span>
              <LogoutButton />
            </>
          )}
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}
