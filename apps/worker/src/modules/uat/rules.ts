/** Deterministic content checks for the UAT module (they work with AI turned off). */

export interface ContentIssue {
  rule: 'placeholder-text' | 'stale-copyright' | 'future-copyright';
  /** Text that proves it, quoted from the page. */
  quote: string;
  severity: 'Medium' | 'Low';
  /** An older-than-last-year copyright is a defect; last year's is only a heads-up. */
  kind: 'bug' | 'observation';
}

const PLACEHOLDERS: [RegExp, string][] = [
  [/lorem ipsum[^.\n]{0,60}/i, 'Lorem ipsum'],
  [/\b(?:TBD|TODO|FIXME)\b[^.\n]{0,40}/, 'TBD/TODO marker'],
  [
    /\b(?:your text here|insert (?:text|content) here|placeholder text|sample text)\b/i,
    'Placeholder wording',
  ],
  [/\bxxx[-\s]?xxx[-\s]?xxxx\b|\b000[-\s]000[-\s]0000\b/i, 'Dummy phone number'],
];

export function findPlaceholders(text: string): ContentIssue[] {
  const out: ContentIssue[] = [];
  for (const [re] of PLACEHOLDERS) {
    const m = re.exec(text);
    if (m)
      out.push({
        rule: 'placeholder-text',
        quote: m[0].trim().slice(0, 80),
        severity: 'Medium',
        kind: 'bug',
      });
  }
  return out;
}

/** "© 2019", "Copyright 2019", "© 2015-2019": the latest year is what counts. */
export function checkCopyright(text: string, now = new Date()): ContentIssue | null {
  const m = /(?:©|&copy;|\(c\)|copyright)\s*(?:\d{4}\s*[-–—]\s*)?(\d{4})/i.exec(text);
  if (!m) return null;
  const year = Number(m[1]);
  const current = now.getFullYear();
  if (year > current + 0 && year <= 2100)
    return { rule: 'future-copyright', quote: m[0].trim(), severity: 'Low', kind: 'bug' };
  if (year < current - 1)
    return { rule: 'stale-copyright', quote: m[0].trim(), severity: 'Low', kind: 'bug' };
  if (year === current - 1)
    return { rule: 'stale-copyright', quote: m[0].trim(), severity: 'Low', kind: 'observation' };
  return null;
}

/** Contact details reachable from the page: an email, a phone number or a link to a contact page. */
export function hasContactInfo(text: string, hrefs: string[]): boolean {
  return (
    /[\w.+-]+@[\w-]+\.[\w.-]{2,}/.test(text) ||
    /(?:\+?\d[\d\s().-]{7,}\d)/.test(text) ||
    hrefs.some((h) => /^(?:mailto|tel):|contact|support|get-in-touch|reach-us/i.test(h))
  );
}
