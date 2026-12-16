const STYLE: Record<string, string> = {
  Critical: 'border-red-700 bg-red-50 text-red-800',
  High: 'border-orange-700 bg-orange-50 text-orange-800',
  Medium: 'border-amber-700 bg-amber-50 text-amber-900',
  Low: 'border-blue-700 bg-blue-50 text-blue-800',
};

/** Colour is always paired with the text label (never colour alone). */
export function SeverityBadge({ severity }: { severity: string }) {
  return (
    <span
      className={`inline-block rounded border px-1.5 py-0.5 text-xs font-semibold ${STYLE[severity] ?? 'border-slate-500 bg-slate-50 text-slate-800'}`}
    >
      {severity}
    </span>
  );
}
