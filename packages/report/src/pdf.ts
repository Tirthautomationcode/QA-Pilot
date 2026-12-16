import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@qa-pilot/db';
import { chromium } from 'playwright';
import { reportToHtml } from './html';
import type { ReportData } from './types';

const MAX_IMAGES = 30;

/** Embeds the first screenshot of the most important bugs so the PDF is self-contained. */
export async function loadImages(r: ReportData): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const root = path.resolve(process.env.STORAGE_DIR ?? './storage');
  const ids = r.bugs
    .flatMap((b) => b.attachments.slice(0, 1))
    .map((a) => a.split('/').pop() ?? '')
    .filter(Boolean)
    .slice(0, MAX_IMAGES);
  const rows = await prisma.artifact.findMany({ where: { runId: r.run.id, id: { in: ids } } });
  for (const a of rows) {
    const full = path.resolve(root, a.storageKey);
    if (!full.startsWith(root + path.sep) || !/\.png$/i.test(full)) continue;
    try {
      out.set(a.id, `data:image/png;base64,${(await readFile(full)).toString('base64')}`);
    } catch {
      /* a missing file only means that image is left out */
    }
  }
  return out;
}

/**
 * Renders the HTML report with Chromium. JavaScript is off and every network request is refused:
 * the page is built only from the escaped HTML and embedded images.
 */
export async function reportToPdf(r: ReportData, baseUrl: string): Promise<Buffer> {
  const html = reportToHtml(r, await loadImages(r), baseUrl);
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route('**/*', (route) =>
      route.request().url().startsWith('data:') ? route.continue() : route.abort(),
    );
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({
      format: 'A4',
      landscape: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;font-size:7px;color:#64748b;padding:0 12mm;display:flex;justify-content:space-between"><span>QA Pilot report</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
    });
  } finally {
    await browser.close();
  }
}
