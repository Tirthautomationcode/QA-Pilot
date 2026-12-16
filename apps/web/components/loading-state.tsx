/** Shown while a page's data loads. Screen readers hear "Loading". */
export function LoadingState({ label }: { label: string }) {
  return (
    <main id="main" className="mx-auto max-w-4xl px-6 py-10" aria-busy="true">
      <p role="status" className="sr-only">
        Loading {label}…
      </p>
      <div className="animate-pulse space-y-4" aria-hidden="true">
        <div className="h-8 w-1/3 rounded bg-slate-200" />
        <div className="h-4 w-2/3 rounded bg-slate-200" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded bg-slate-100" />
          ))}
        </div>
        <div className="h-48 rounded bg-slate-100" />
      </div>
    </main>
  );
}
