'use client';

export interface LoginState {
  enabled: boolean;
  email: string;
  password: string;
  loginUrl: string;
}

export const EMPTY_LOGIN: LoginState = { enabled: false, email: '', password: '', loginUrl: '' };

const INPUT = 'w-full rounded border border-slate-300 px-3 py-2';

/** Optional sign-in for protected sites. The password is sent once, encrypted by the server, and deleted after the run. */
export function LoginFields({
  value,
  onChange,
}: {
  value: LoginState;
  onChange: (v: LoginState) => void;
}) {
  const set = (patch: Partial<LoginState>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="space-y-3 rounded border border-slate-200 p-3">
      <legend className="px-1 font-medium">Login (for protected sites)</legend>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={() => onChange(value.enabled ? EMPTY_LOGIN : { ...value, enabled: true })}
        />
        Test this site while signed in
      </label>
      {value.enabled && (
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="font-medium">Email</span>
            <input
              type="email"
              autoComplete="off"
              className={INPUT}
              value={value.email}
              onChange={(e) => set({ email: e.target.value })}
              placeholder="tester@example.com"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium">Password</span>
            <input
              type="password"
              autoComplete="new-password"
              className={INPUT}
              value={value.password}
              onChange={(e) => set({ password: e.target.value })}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium">Login page address (optional)</span>
            <input
              type="url"
              autoComplete="off"
              className={INPUT}
              value={value.loginUrl}
              onChange={(e) => set({ loginUrl: e.target.value })}
              placeholder="https://example.com/login"
            />
          </label>
          <p className="text-slate-600">
            Use a dedicated test account. The password is encrypted, used once to sign in, and
            deleted when the run ends. QA Pilot never submits any other form. Two-step login and
            CAPTCHA are not supported.
          </p>
        </div>
      )}
    </fieldset>
  );
}
