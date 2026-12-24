import { StartForm } from '@/components/start-form';

export default function Home() {
  return (
    <main id="main" className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">QA Pilot</h1>
      <p className="mt-2 mb-8 text-slate-600">
        Paste a website URL and get an evidence-based QA report, tested like a senior QA lead.
      </p>
      <div className="glass rounded-2xl p-6 md:p-8">
        <StartForm />
      </div>
    </main>
  );
}
