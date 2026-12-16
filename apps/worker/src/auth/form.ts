/** What the page tells us about one <form> that contains a password field. */
export interface FormInfo {
  passwordFields: number;
  passwordAutocomplete: string[];
  /** Visible text of the submit button(s). */
  submitTexts: string[];
  /** Headings and legends inside or just above the form. */
  headingText: string;
  hasCaptcha: boolean;
  hasOneTimeCode: boolean;
}

export type FormVerdict = { kind: 'login' } | { kind: 'refuse'; reason: string };

const SIGNUP =
  /sign\s*-?\s*up|register|create\s+(an\s+)?(your\s+)?account|join\s+(now|us)|get\s+started/i;
const LOGIN = /log\s*-?\s*in|sign\s*-?\s*in|continue|submit|enter/i;

/**
 * Decides whether a form may be submitted as a login. Registration forms are refused, because creating
 * an account is a data change the safety rules forbid; so are forms we cannot complete (CAPTCHA, codes).
 */
export function classifyLoginForm(f: FormInfo): FormVerdict {
  if (f.passwordFields !== 1)
    return {
      kind: 'refuse',
      reason:
        f.passwordFields === 0
          ? 'The form has no password field.'
          : 'The form has several password fields, so it looks like a registration or password-change form.',
    };
  if (f.passwordAutocomplete.some((a) => a.includes('new-password')))
    return { kind: 'refuse', reason: 'The form asks for a new password (registration or reset).' };
  const submit = f.submitTexts.join(' ');
  if (SIGNUP.test(submit) && !/log\s*-?\s*in|sign\s*-?\s*in/i.test(submit))
    return {
      kind: 'refuse',
      reason: `The form looks like a registration form ("${submit.slice(0, 40)}").`,
    };
  if (
    !submit.trim() &&
    SIGNUP.test(f.headingText) &&
    !/log\s*-?\s*in|sign\s*-?\s*in/i.test(f.headingText)
  )
    return { kind: 'refuse', reason: 'The form looks like a registration form.' };
  if (f.hasCaptcha)
    return {
      kind: 'refuse',
      reason: 'The login page uses a CAPTCHA, which QA Pilot cannot solve.',
    };
  if (f.hasOneTimeCode)
    return {
      kind: 'refuse',
      reason: 'The login asks for a verification code, which is not supported.',
    };
  if (submit.trim() && !LOGIN.test(submit) && !/log|sign/i.test(f.headingText))
    return { kind: 'refuse', reason: `Could not tell that "${submit.slice(0, 40)}" signs in.` };
  return { kind: 'login' };
}

/** Where login pages usually live, tried (GET only) when the target page itself has no login form. */
export const COMMON_LOGIN_PATHS = [
  '/login',
  '/signin',
  '/sign-in',
  '/account/login',
  '/users/sign_in',
  '/auth/login',
  '/user/login',
  '/wp-login.php',
];

export const LOGIN_LINK_TEXT = /^\s*(log\s*-?\s*in|sign\s*-?\s*in|my account|account)\s*$/i;
