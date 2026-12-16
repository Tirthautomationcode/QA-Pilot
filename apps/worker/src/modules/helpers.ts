import type { Page } from 'playwright';
import { pathOf } from './rules';

/** Runs `fn` over items with bounded concurrency; errors in one item never stop the others. */
export async function mapPool<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
  onError?: (item: T, err: unknown) => void,
): Promise<void> {
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const item = items[i++] as T;
      try {
        await fn(item);
      } catch (err) {
        if (err instanceof Error && err.name === 'RunStoppedError') throw err;
        onError?.(item, err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface Visit {
  status: number | null;
  error: string | null;
  contentType: string | null;
  loadMs: number;
}

/** Navigates and waits for the page to settle. Never throws on navigation failure. */
export async function visit(page: Page, url: string, timeoutMs = 30_000): Promise<Visit> {
  const t0 = Date.now();
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForLoadState('load', { timeout: 8000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => undefined);
    return {
      status: resp?.status() ?? null,
      error: null,
      contentType: resp?.headers()['content-type']?.split(';')[0] ?? null,
      loadMs: Date.now() - t0,
    };
  } catch (err) {
    return {
      status: null,
      error:
        err instanceof Error
          ? (err.message.split('\n')[0] ?? 'navigation failed')
          : 'navigation failed',
      contentType: null,
      loadMs: Date.now() - t0,
    };
  }
}

export interface SearchForm {
  formSelector: string;
  inputSelector: string;
  inputName: string;
}

/** GET-based search forms only (never POST). The page is inspected, nothing is submitted. */
export function findSearchForms(page: Page): Promise<SearchForm[]> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __qa: { selector(e: Element): string; visible(e: Element): boolean };
    };
    const out: { formSelector: string; inputSelector: string; inputName: string }[] = [];
    for (const input of Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input[type=search], input[name=q], input[name=s], input[name=search], input[name=query], [role=search] input[type=text]',
      ),
    )) {
      const form = input.form;
      if (!form || !w.__qa.visible(input)) continue;
      if ((form.method || 'get').toLowerCase() !== 'get') continue;
      if (form.querySelector('input[type=password], input[type=file]')) continue;
      if (!input.name) continue;
      out.push({
        formSelector: w.__qa.selector(form),
        inputSelector: w.__qa.selector(input),
        inputName: input.name,
      });
    }
    return out.slice(0, 2);
  });
}

/** Builds the GET URL a search form would navigate to for `term`, without submitting it. */
export function searchUrlFor(page: Page, form: SearchForm, term: string): Promise<string> {
  return page.evaluate(
    ({ f, i, t }) => {
      const formEl = document.querySelector<HTMLFormElement>(f);
      const input = document.querySelector<HTMLInputElement>(i);
      if (!formEl || !input) return '';
      const params = new URLSearchParams();
      for (const el of Array.from(formEl.elements) as HTMLInputElement[]) {
        if (!el.name || el.disabled) continue;
        if (el === input) params.set(el.name, t);
        else if (el.type === 'hidden') params.append(el.name, el.value);
        else if (el.type === 'select-one') params.append(el.name, el.value);
      }
      const url = new URL(formEl.getAttribute('action') || location.href, location.href);
      url.search = params.toString();
      return url.toString();
    },
    { f: form.formSelector, i: form.inputSelector, t: term },
  );
}

export { pathOf };

/** Pages that loaded as HTML and can be inspected with a browser. */
export function scannablePages<
  T extends { statusCode: number | null; error: string | null; contentType: string | null },
>(pages: T[]): T[] {
  return pages.filter(
    (p) =>
      !p.error &&
      p.statusCode !== null &&
      p.statusCode < 400 &&
      (!p.contentType || /html/.test(p.contentType)),
  );
}
