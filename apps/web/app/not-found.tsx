import Link from 'next/link';

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-slate-600">
        That page or run does not exist.{' '}
        <Link href="/" className="text-indigo-700 underline">
          Go home
        </Link>
        .
      </p>
    </main>
  );
}
