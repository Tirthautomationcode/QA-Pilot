import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { BUG_COLUMNS } from '@qa-pilot/shared';
import { seriousViolations, setTheme } from './a11y';
import { E2E_USER, FIXTURE, WEB, fixtureControl, startStack, stopStack } from './stack';

let browser: Browser;
let page: Page;

async function logIn(p: Page, email = E2E_USER.email, password = E2E_USER.password) {
  await p.goto(`${WEB}/login`);
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill(password);
  await p.getByRole('button', { name: 'Log in' }).click();
}
let fixture: { server: import('node:http').Server };
let firstRun = '';
let secondRun = '';

const REPORT_TABS = [
  'Executive Summary',
  'Bug Report',
  'Observations & Suggestions',
  'Testing Coverage',
  'Critical Findings',
  'Recommendations',
  'Pending / Blocked',
  'Site Map',
];

beforeAll(async () => {
  ({ fixture } = await startStack());
  browser = await chromium.launch();
  page = await (
    await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true })
  ).newPage();
  await logIn(page);
  await page.getByLabel('Website URL').waitFor();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await stopStack(fixture);
});

async function startRunFromForm(url: string) {
  await page.goto(WEB);
  await page.getByLabel('Website URL').fill(url);
  await page.getByRole('button', { name: /Advanced settings/ }).click();
  await page.getByLabel(/Quick Scan/).check();
  await page.getByLabel(/I own this website/).check();
  await page.getByRole('button', { name: 'Start Testing' }).click();
  await page.waitForURL(/\/runs\/[a-z0-9]+$/, { timeout: 30_000 });
  return page.url().split('/').pop()!;
}

async function waitForReport() {
  await page.getByRole('link', { name: 'View Report' }).waitFor({ timeout: 600_000 });
}

describe('portal login', () => {
  let guest: Page;
  beforeAll(async () => {
    guest = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  });
  afterAll(async () => {
    await guest.context().close();
  });

  it('sends visitors to the login page and keeps the API closed', async () => {
    for (const url of ['/', '/history', '/runs/anything', '/runs/anything/report']) {
      await guest.goto(`${WEB}${url}`);
      expect(new URL(guest.url()).pathname, url).toBe('/login');
    }
    for (const url of [
      '/api/runs',
      '/api/runs/x',
      '/api/runs/x/events',
      '/api/runs/x/export/csv',
    ]) {
      expect((await guest.request.get(`${WEB}${url}`)).status(), url).toBe(401);
    }
    expect((await guest.request.post(`${WEB}/api/runs`, { data: {} })).status()).toBe(401);
  });

  it('rejects a wrong password and an unknown email with the same message', async () => {
    await logIn(guest, E2E_USER.email, 'not-the-password');
    await guest.getByRole('alert').filter({ hasText: 'Invalid email or password' }).waitFor();
    const first = await guest.getByRole('alert').first().textContent();
    await logIn(guest, 'nobody@example.com', 'whatever-123');
    await guest.getByRole('alert').filter({ hasText: 'Invalid email or password' }).waitFor();
    expect(await guest.getByRole('alert').first().textContent()).toBe(first);
    expect(new URL(guest.url()).pathname).toBe('/login');
  });

  it('logs in, shows the URL form, and logs out again', async () => {
    await logIn(guest);
    await guest.getByLabel('Website URL').waitFor();
    expect(new URL(guest.url()).pathname).toBe('/');
    await guest.getByText(E2E_USER.email).waitFor();
    const cookie = (await guest.context().cookies()).find((c) => c.name === 'qp_session');
    expect(cookie?.httpOnly).toBe(true);
    await guest.getByRole('button', { name: 'Log out' }).click();
    await guest.waitForURL(/\/login$/);
    await guest.goto(WEB);
    expect(new URL(guest.url()).pathname).toBe('/login');
  });

  it('the login page passes the accessibility check in both themes', async () => {
    for (const theme of ['light', 'dark'] as const) {
      await guest.goto(`${WEB}/login`);
      await setTheme(guest, theme);
      expect(await seriousViolations(guest), theme).toEqual([]);
    }
  });
});

describe('login option', () => {
  it('asks for both email and password, and never keeps the password in the page', async () => {
    await page.goto(WEB);
    await page.getByLabel('Website URL').fill('https://example.org');
    await page.getByRole('button', { name: /Advanced settings/ }).click();
    await page.getByLabel('Test this site while signed in').check();
    await page.getByLabel(/I own this website/).check();
    await page.getByRole('button', { name: 'Start Testing' }).click();
    expect(await page.locator('#form-error').textContent()).toMatch(/email and password/);
    expect(await page.getByLabel('Password').getAttribute('type')).toBe('password');
    await page.getByLabel('Test this site while signed in').uncheck();
    await page.getByLabel('Test this site while signed in').check();
    expect(
      await page.getByLabel('Password').inputValue(),
      'turning the option off clears the password',
    ).toBe('');
  });
});

describe('empty and error states', () => {
  it('shows an empty history, and a friendly 404 for unknown runs', async () => {
    await page.goto(`${WEB}/history`);
    await page.getByText('No runs yet').waitFor();
    // With a loading state the page streams, so the status line is already sent as 200; the page itself says "Not found".
    for (const url of [`${WEB}/runs/does-not-exist`, `${WEB}/runs/does-not-exist/report`]) {
      await page.goto(url);
      await page.getByRole('heading', { name: 'Not found' }).waitFor();
    }
  });

  it('refuses to start without authorization and explains an invalid URL', async () => {
    await page.goto(WEB);
    const start = page.getByRole('button', { name: 'Start Testing' });
    await page.getByLabel('Website URL').fill('not a url');
    expect(await start.isDisabled()).toBe(true);
    await page.getByLabel(/I own this website/).check();
    await start.click();
    await page.locator('#form-error').waitFor();
    expect(page.url()).toBe(`${WEB}/`);
  });
});

describe('a full run through the portal', () => {
  it('starts a quick scan of the fixture site and shows live progress', async () => {
    firstRun = await startRunFromForm(FIXTURE);
    await page.getByRole('button', { name: 'Cancel run' }).waitFor();
    await page.getByText('Discovery').first().waitFor();
    await waitForReport();
    expect(await page.getByText('Confirmed bugs').count()).toBeGreaterThan(0);
  });

  it('shows all eight report tabs with real content', async () => {
    await page.getByRole('link', { name: 'View Report' }).click();
    await page.waitForURL(/report$/);
    for (const name of REPORT_TABS) {
      await page.getByRole('tab', { name: new RegExp(name.replace(/[&/]/g, '.')) }).click();
      await page.getByRole('tabpanel').waitFor();
    }
    await page.getByRole('tab', { name: /Bug Report/ }).click();
    const headers = await page.locator('thead th').allInnerTexts();
    expect(headers.map((h) => h.replace(/[▲▼]/g, '').trim()).slice(0, 12)).toEqual([
      ...BUG_COLUMNS,
    ]);
    expect(await page.locator('tbody tr').count()).toBeGreaterThan(5);
    await page.getByRole('tab', { name: /Testing Coverage/ }).click();
    expect(await page.getByRole('row').count()).toBeGreaterThanOrEqual(12);
  });

  it('filters, searches and opens the details drawer with a screenshot', async () => {
    await page.getByRole('tab', { name: /Bug Report/ }).click();
    const total = await page.locator('tbody tr').count();
    await page.getByLabel('Severity').selectOption('Critical');
    expect(await page.locator('tbody tr').count()).toBeLessThan(total);
    await page.getByLabel('Severity').selectOption('');
    await page.getByRole('searchbox').fill('zzzz-no-such-bug');
    await page.getByText('No rows match').waitFor();
    await page.getByRole('searchbox').fill('');
    await page.locator('tbody button').first().click();
    const drawer = page.getByRole('dialog');
    await drawer.waitFor();
    expect(await drawer.getByText('Steps to reproduce').count()).toBe(1);
    await page.keyboard.press('Escape');
    expect(await page.getByRole('dialog').count()).toBe(0);
  });

  it('downloads a PDF, an Excel file and a CSV with the exact 12 columns', async () => {
    const download = async (name: RegExp) => {
      const [d] = await Promise.all([
        page.waitForEvent('download', { timeout: 120_000 }),
        page.getByRole('link', { name }).click(),
      ]);
      return readFile((await d.path())!);
    };
    const pdf = await download(/PDF/);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await download(/Excel/);
    expect(xlsx.subarray(0, 2).toString()).toBe('PK');
    const csv = (await download(/CSV/)).toString('utf8').replace('\uFEFF', '');
    expect(csv.split('\r\n')[0]).toBe(BUG_COLUMNS.map((c) => `"${c}"`).join(','));
  });

  it('lists the run in history with its score', async () => {
    await page.goto(`${WEB}/history`);
    const row = page.getByRole('row').filter({ hasText: '127.0.0.1' }).first();
    await row.waitFor();
    expect(await row.innerText()).toMatch(/\(\w\)/);
  });
});

describe('regression: re-running the same site', () => {
  it('shows New, Still open and Fixed after the site changed', async () => {
    await fixtureControl('fix-broken-link');
    await fixtureControl('add-broken-image');
    await page.goto(`${WEB}/history`);
    await page
      .getByRole('row')
      .filter({ hasText: '127.0.0.1' })
      .first()
      .getByRole('button', { name: 'Re-run' })
      .click();
    await page.waitForURL(/\/runs\/[a-z0-9]+$/);
    secondRun = page.url().split('/').pop()!;
    expect(secondRun).not.toBe(firstRun);
    await waitForReport();
    await page.goto(`${WEB}/runs/${secondRun}/report`);
    const section = page.getByRole('region', { name: /Compared with the previous run/ });
    await section.waitFor();
    const text = await section.innerText();
    const num = (label: string) =>
      Number(new RegExp(`(\\d+)\\s*${label}`).exec(text.replace(/\n/g, ' '))?.[1] ?? NaN);
    expect(num('New')).toBeGreaterThan(0);
    expect(num('Still open')).toBeGreaterThan(0);
    expect(num('Fixed')).toBeGreaterThan(0);
    expect(text).toMatch(/Broken link|broken-link/i);
    await page.getByRole('tab', { name: /Bug Report/ }).click();
    await page.getByLabel('Since last run').selectOption('new');
    expect(await page.locator('tbody tr').count()).toBeGreaterThan(0);
  });
});

describe('cancelling', () => {
  it('stops a run from the run page', async () => {
    await fixtureControl('reset');
    await startRunFromForm(FIXTURE);
    await page.getByRole('button', { name: 'Cancel run' }).click();
    await page
      .getByText(/cancelled/i)
      .first()
      .waitFor({ timeout: 120_000 });
  });
});

describe('dark mode', () => {
  it('toggles, is remembered after a reload, and follows no flash rule', async () => {
    await page.goto(WEB);
    await setTheme(page, 'light');
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(
      false,
    );
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(
      true,
    );
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(
      true,
    );
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
  });
});

describe('the portal itself passes axe-core (zero serious or critical) in light and dark mode', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`${theme}: home, history, 404, run page`, async () => {
      for (const url of [
        `${WEB}/`,
        `${WEB}/history`,
        `${WEB}/runs/nope`,
        `${WEB}/runs/${firstRun}`,
      ]) {
        await page.goto(url);
        await setTheme(page, theme);
        await page.waitForTimeout(300);
        expect(await seriousViolations(page), `${theme} ${url}`).toEqual([]);
      }
      await page.goto(WEB);
      await setTheme(page, theme);
      await page.getByRole('button', { name: /Advanced settings/ }).click();
      await page.getByLabel('Test this site while signed in').check(); // reveals the login fields
      await page.getByLabel('Password').waitFor();
      expect(await seriousViolations(page), `${theme} advanced settings with login`).toEqual([]);
    });

    it(`${theme}: every report tab and the details drawer`, async () => {
      await page.goto(`${WEB}/runs/${secondRun}/report`);
      await setTheme(page, theme);
      for (const name of REPORT_TABS) {
        await page.getByRole('tab', { name: new RegExp(name.replace(/[&/]/g, '.')) }).click();
        expect(await seriousViolations(page), `${theme} tab ${name}`).toEqual([]);
      }
      await page.getByRole('tab', { name: /Bug Report/ }).click();
      await page.locator('tbody button').first().click();
      await page.getByRole('dialog').waitFor();
      expect(await seriousViolations(page), `${theme} drawer`).toEqual([]);
      await page.keyboard.press('Escape');
    });
  }
});
