import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/login-form';
import { COOKIE_NAME, readSessionToken } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await readSessionToken((await cookies()).get(COOKIE_NAME)?.value)) redirect('/');
  return (
    <main id="main" className="mx-auto max-w-sm px-6 py-16">
      <div className="glass rounded-2xl p-7">
        <h1 className="text-2xl font-semibold">Log in to QA Pilot</h1>
        <p className="mt-1 text-slate-600">Enter your account to start testing.</p>
        <LoginForm />
      </div>
    </main>
  );
}
