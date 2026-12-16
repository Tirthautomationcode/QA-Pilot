import { BUG_COLUMNS } from '@qa-pilot/shared';
import type { ReportBug } from './types';

/**
 * Text that starts with = + - @ (or a tab/CR) is run as a formula by Excel and LibreOffice. Bug text can
 * contain text copied from the tested site, so such cells are prefixed with an apostrophe.
 */
export function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export const absoluteLink = (link: string, baseUrl: string): string =>
  /^https?:\/\//i.test(link) ? link : new URL(link, baseUrl).toString();

/** The 12 columns, in the exact spec order (§7.1), as plain strings. */
export function bugColumns(b: ReportBug, baseUrl: string): string[] {
  return [
    b.id,
    b.url,
    b.pageScreen,
    b.sectionComponent,
    b.issueTitle,
    b.currentBehavior,
    b.uxImpact,
    b.recommendation,
    b.category,
    b.severity,
    b.deviceScreenSize,
    b.attachments.map((a) => absoluteLink(a, baseUrl)).join('\n'),
  ];
}

export { BUG_COLUMNS };
