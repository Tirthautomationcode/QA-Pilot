import type { BrowserContext, Page } from 'playwright';
import type { BrowserId } from '@qa-pilot/shared';
import type { BrowserPool } from '../browser/pool';
import type { SafetyGuard } from '../safety';
import { classifyLoginForm, COMMON_LOGIN_PATHS, LOGIN_LINK_TEXT, type FormInfo } from './form';

export interface Credentials {
  email: string;
  password: string;
  loginUrl?: string | undefined;
}

export type SignInResult =
  { ok: true; storageState: string; landedUrl: string } | { ok: false; reason: string };

interface Deps {
  guard: SafetyGuard;
  pool: BrowserPool;
  browserId: BrowserId;
  targetUrl: string;
  log: (message: string) => Promise<void> | void;
}

const NAV_TIMEOUT = 20_000;

/**
 * Signs in with the user's own email and password and returns the browser session (cookies and local
 * storage) as Playwright storageState. The password is typed into the form and submitted once, through
 * the guard's narrow login exception; it is never logged and is not part of any return value or message.
 */
export async function signIn(deps: Deps, creds: Credentials): Promise<SignInResult> {
  const context = await deps.pool.newContext(deps.browserId, {
    viewport: { width: 1366, height: 768 },
  });
  try {
    const page = await context.newPage();
    const found = await findLoginForm(deps, page, creds.loginUrl);
    if (!found.ok) return found;
    const filled = await fillAndSubmit(deps, page, creds);
    if (!filled.ok) return filled;
    const after = await judgeResult(page);
    if (!after.ok) return after;
    return {
      ok: true,
      storageState: JSON.stringify(await context.storageState()),
      landedUrl: page.url(),
    };
  } catch (err) {
    return { ok: false, reason: `Sign-in stopped: ${safeMessage(err, creds)}` };
  } finally {
    await closeQuietly(context);
  }
}

const closeQuietly = (c: BrowserContext) => c.close().catch(() => undefined);

/** Error text without any secret that might have been echoed back. */
function safeMessage(err: unknown, creds: Credentials): string {
  let m = err instanceof Error ? err.message : String(err);
  for (const secret of [creds.password, creds.email]) if (secret) m = m.split(secret).join('***');
  return m.slice(0, 200);
}

async function findLoginForm(
  deps: Deps,
  page: Page,
  loginUrl: string | undefined,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const origin = new URL(deps.targetUrl).origin;
  const candidates = loginUrl
    ? [loginUrl]
    : [deps.targetUrl, ...COMMON_LOGIN_PATHS.map((p) => new URL(p, origin).toString())];
  let refusal = '';
  for (const url of candidates) {
    await deps.guard.assertActive();
    if (!(await open(page, url))) continue;
    let verdict = await verdictFor(page);
    if (verdict === 'none' && !loginUrl && url === deps.targetUrl) {
      // The home page has no form: follow a visible "Log in" link (a plain GET) if there is one.
      const link = await findLoginLink(page, origin);
      if (link && (await open(page, link))) verdict = await verdictFor(page);
    }
    if (verdict === 'login') return { ok: true };
    if (verdict !== 'none') refusal = verdict.reason;
    if (loginUrl) break;
  }
  return {
    ok: false,
    reason:
      refusal ||
      'No login form was found. Enter the address of the login page under "Login page" and try again.',
  };
}

async function open(page: Page, url: string): Promise<boolean> {
  try {
    const res = await page.goto(url, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => undefined);
    return !!res && res.status() < 400;
  } catch {
    return false;
  }
}

async function findLoginLink(page: Page, origin: string): Promise<string | null> {
  const hrefs = await page.evaluate(
    (re) => {
      const rx = new RegExp(re.source, re.flags);
      return Array.from(document.querySelectorAll('a[href]'))
        .filter((a) => rx.test((a.textContent ?? '').trim()))
        .map((a) => (a as HTMLAnchorElement).href);
    },
    { source: LOGIN_LINK_TEXT.source, flags: LOGIN_LINK_TEXT.flags },
  );
  return hrefs.find((h) => h.startsWith(origin)) ?? null;
}

async function describeForms(page: Page): Promise<FormInfo[]> {
  return page.evaluate(() => {
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const s = getComputedStyle(el as HTMLElement);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const forms = Array.from(document.querySelectorAll('form')).filter((f) =>
      Array.from(f.querySelectorAll('input[type=password]')).some(visible),
    );
    return forms.map((f) => {
      const pw = Array.from(f.querySelectorAll('input[type=password]')).filter(visible);
      const submits = Array.from(
        f.querySelectorAll('button, input[type=submit], input[type=button]'),
      )
        .filter(visible)
        .filter((b) => {
          const t = (b.getAttribute('type') ?? 'submit').toLowerCase();
          return t === 'submit' || b.tagName === 'BUTTON';
        });
      const head = f.closest('main, section, div')?.querySelector('h1, h2, h3, legend');
      const text = (b: Element) =>
        (
          (b as HTMLInputElement).value ||
          b.textContent ||
          b.getAttribute('aria-label') ||
          ''
        ).trim();
      return {
        passwordFields: pw.length,
        passwordAutocomplete: pw.map((p) => (p.getAttribute('autocomplete') ?? '').toLowerCase()),
        submitTexts: submits.map(text),
        headingText: (head?.textContent ?? '').trim().slice(0, 80),
        hasCaptcha: !!document.querySelector(
          'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, .h-captcha, [data-sitekey]',
        ),
        hasOneTimeCode: !!f.querySelector('input[autocomplete="one-time-code"]'),
      };
    });
  });
}

async function verdictFor(page: Page): Promise<'login' | 'none' | { reason: string }> {
  const forms = await describeForms(page).catch(() => []);
  if (forms.length === 0) return 'none';
  let reason = '';
  for (const f of forms) {
    const v = classifyLoginForm(f);
    if (v.kind === 'login') return 'login';
    reason = v.reason;
  }
  return { reason };
}

async function fillAndSubmit(
  deps: Deps,
  page: Page,
  creds: Credentials,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const form = page.locator('form:has(input[type=password]:visible)').first();
  const password = form.locator('input[type=password]:visible').first();
  const user = form
    .locator(
      'input[type=email]:visible, input[autocomplete=username]:visible, input[autocomplete=email]:visible, ' +
        'input[name*=user i]:visible, input[name*=email i]:visible, input[name*=login i]:visible, ' +
        'input[id*=user i]:visible, input[id*=email i]:visible, input[type=text]:visible',
    )
    .first();
  if (!(await user.count()))
    return { ok: false, reason: 'The login form has no email or username field.' };
  await user.fill(creds.email, { timeout: 5000 });
  await password.fill(creds.password, { timeout: 5000 });
  await password.blur();
  const submit = form
    .locator('button[type=submit]:visible, input[type=submit]:visible, button:visible')
    .first();
  if (!(await submit.count())) return { ok: false, reason: 'The login form has no submit button.' };
  await deps.log('Signing in with the supplied account');
  // The single sanctioned form submit of the whole run (see SafetyGuard.withLoginAllowed).
  await deps.guard.withLoginAllowed(deps.targetUrl, async () => {
    await submit.click({ timeout: 8000 });
    await page
      .waitForLoadState('domcontentloaded', { timeout: NAV_TIMEOUT })
      .catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  });
  return { ok: true };
}

/** Success = the password field is gone. Otherwise report the site's own error text if it shows one. */
async function judgeResult(page: Page): Promise<{ ok: true } | { ok: false; reason: string }> {
  const stillThere = await page.locator('input[type=password]:visible').count();
  const needsCode = await page
    .locator(
      'input[autocomplete=one-time-code]:visible, input[name*=otp i]:visible, input[name*=code i]:visible',
    )
    .count();
  if (needsCode)
    return {
      ok: false,
      reason: 'The site asks for a verification code (two-step login), which is not supported.',
    };
  if (!stillThere) return { ok: true };
  const message = await page
    .locator('[role=alert], .error, .alert, .invalid-feedback, [class*=error i]')
    .first()
    .textContent({ timeout: 1500 })
    .catch(() => null);
  const shown = (message ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return {
    ok: false,
    reason: `Sign-in did not work${shown ? `: the site says "${shown}"` : '. Check the email and password.'}`,
  };
}
