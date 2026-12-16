'use client';

import { useState } from 'react';
import { EMPTY_LOGIN, LoginFields, type LoginState } from './login-fields';
import { useRouter } from 'next/navigation';
import { ChevronDown, Loader2, Play } from 'lucide-react';
import {
  ALL_VIEWPORT_WIDTHS,
  BROWSERS,
  QUICK_VIEWPORT_WIDTHS,
  TESTING_TYPES,
  normalizeUrl,
  type BrowserId,
  type RunConfig,
} from '@qa-pilot/shared';

const BROWSER_LABEL: Record<BrowserId, string> = {
  chromium: 'Chromium',
  firefox: 'Firefox',
  webkit: 'WebKit (Safari engine)',
  edge: 'Edge (if installed)',
};
const TYPE_LABEL: Record<string, string> = {
  smoke: 'Smoke',
  functional: 'Functional',
  e2e: 'End-to-End',
  ui: 'UI / Visual',
  'cross-browser': 'Cross-browser & Responsive',
  api: 'API',
  regression: 'Regression',
  performance: 'Performance',
  uat: 'UAT (AI)',
  negative: 'Negative',
  accessibility: 'Accessibility',
};
const MODES = [
  { id: 'quick', label: 'Quick Scan', hint: '≈ 5 min' },
  { id: 'standard', label: 'Standard', hint: 'balanced' },
  { id: 'deep', label: 'Deep Audit', hint: 'thorough' },
] as const;

const field =
  'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600';

export function StartForm() {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [open, setOpen] = useState(false);
  const [maxPages, setMaxPages] = useState(30);
  const [maxDepth, setMaxDepth] = useState(3);
  const [browsers, setBrowsers] = useState<BrowserId[]>(['chromium', 'firefox', 'webkit']);
  const [viewports, setViewports] = useState<number[]>(ALL_VIEWPORT_WIDTHS);
  const [types, setTypes] = useState<string[]>([...TESTING_TYPES]);
  const [ai, setAi] = useState(true);
  const [mode, setMode] = useState<RunConfig['mode']>('standard');
  const [login, setLogin] = useState<LoginState>(EMPTY_LOGIN);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const check = normalizeUrl(url);
    if (!check.ok) return setError(check.error);
    if (!browsers.length || !viewports.length || !types.length)
      return setError('Select at least one browser, viewport and testing type.');
    if (login.enabled && (!login.email.trim() || !login.password))
      return setError('Enter the email and password, or turn off the login option.');
    setBusy(true);
    try {
      const res = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          authorized,
          ...(login.enabled
            ? {
                login: {
                  email: login.email,
                  password: login.password,
                  ...(login.loginUrl.trim() ? { loginUrl: login.loginUrl } : {}),
                },
              }
            : {}),
          config: {
            maxPages,
            maxDepth,
            browsers,
            viewports,
            testingTypes: types,
            aiVisualAnalysis: ai,
            mode,
          },
        }),
      });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) throw new Error(data.error ?? 'Could not start the run.');
      setLogin(EMPTY_LOGIN); // the password does not stay in the page
      router.push(`/runs/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <label htmlFor="url" className="mb-1 block text-sm font-medium">
          Website URL
        </label>
        <input
          id="url"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://example.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? 'form-error' : undefined}
          className={`${field} w-full py-3 text-base`}
        />
      </div>

      <div className="rounded-lg border border-slate-200">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="advanced"
          className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium"
        >
          Advanced settings
          <ChevronDown
            className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>
        {open && (
          <div id="advanced" className="space-y-5 border-t border-slate-200 p-4 text-sm">
            <div className="grid grid-cols-2 gap-4">
              <label className="space-y-1">
                <span className="font-medium">Max pages (1–300)</span>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Number(e.target.value))}
                  className={`${field} w-full`}
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium">Max crawl depth</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={maxDepth}
                  onChange={(e) => setMaxDepth(Number(e.target.value))}
                  className={`${field} w-full`}
                />
              </label>
            </div>
            <fieldset>
              <legend className="mb-1 font-medium">Run mode</legend>
              <div className="flex flex-wrap gap-4">
                {MODES.map((m) => (
                  <label key={m.id} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="mode"
                      checked={mode === m.id}
                      onChange={() => setMode(m.id)}
                    />
                    {m.label} <span className="text-slate-500">({m.hint})</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 font-medium">Browsers</legend>
              <div className="flex flex-wrap gap-4">
                {BROWSERS.map((b) => (
                  <label key={b} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={browsers.includes(b)}
                      onChange={() => setBrowsers(toggle(browsers, b))}
                    />
                    {BROWSER_LABEL[b]}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 font-medium">Viewports (px width)</legend>
              <div className="mb-2 flex gap-2">
                <button
                  type="button"
                  className="rounded border px-2 py-1"
                  onClick={() => setViewports(QUICK_VIEWPORT_WIDTHS)}
                >
                  Quick (3 viewports)
                </button>
                <button
                  type="button"
                  className="rounded border px-2 py-1"
                  onClick={() => setViewports(ALL_VIEWPORT_WIDTHS)}
                >
                  Full (13 viewports)
                </button>
              </div>
              <div className="flex flex-wrap gap-3">
                {ALL_VIEWPORT_WIDTHS.map((w) => (
                  <label key={w} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={viewports.includes(w)}
                      onChange={() => setViewports(toggle(viewports, w))}
                    />
                    {w}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 font-medium">Testing types</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {TESTING_TYPES.map((t) => (
                  <label key={t} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={types.includes(t)}
                      onChange={() => setTypes(toggle(types, t))}
                    />
                    {TYPE_LABEL[t]}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={ai} onChange={() => setAi(!ai)} /> AI visual analysis
            </label>
            <LoginFields value={login} onChange={setLogin} />
          </div>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={authorized}
          onChange={(e) => setAuthorized(e.target.checked)}
        />
        I own this website or I am authorized to test it.
      </label>

      {error && (
        <p
          id="form-error"
          role="alert"
          className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!authorized || busy}
        className="inline-flex items-center gap-2 rounded-md bg-[#4338ca] px-5 py-3 font-medium text-[#ffffff] hover:bg-[#3730a3] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Play className="h-4 w-4" aria-hidden />
        )}
        Start Testing
      </button>
    </form>
  );
}
