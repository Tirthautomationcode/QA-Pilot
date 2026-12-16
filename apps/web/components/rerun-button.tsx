'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function RerunButton({ runId }: { runId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      disabled={busy}
      className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
      onClick={async () => {
        setBusy(true);
        setFailed(false);
        try {
          const r = await fetch(`/api/runs/${runId}/rerun`, { method: 'POST' });
          if (r.ok) return router.push(`/runs/${((await r.json()) as { id: string }).id}`);
        } catch {
          /* shown below */
        }
        setFailed(true);
        setBusy(false);
      }}
    >
      {failed ? 'Failed, retry' : 'Re-run'}
    </button>
  );
}
