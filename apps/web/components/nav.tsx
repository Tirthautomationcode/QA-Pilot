import Link from 'next/link';
import { ThemeToggle } from './theme-toggle';

export function Nav() {
  return (
    <header className="border-b border-slate-200">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3"
      >
        <Link href="/" className="text-lg font-semibold">
          QA Pilot
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/history" className="text-sm text-slate-700 hover:underline">
            History
          </Link>
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}
