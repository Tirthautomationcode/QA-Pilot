export interface BugLite {
  fingerprint: string | null;
  testingType: string;
  url: string;
  affectedPages: string[];
  /** Widths (px) this bug was seen at; empty when unknown. */
  widths?: number[];
  /** Browsers this bug was seen in; empty when unknown. */
  browsers?: string[];
}

/** Widths that modules always probe, whatever viewports the run was configured with. */
export const ALWAYS_TESTED_WIDTHS = [280, 640, 1366];

export interface Classification {
  newOnes: Set<string>;
  stillOpen: Set<string>;
  /** In the previous run but not now, and we did look again. */
  fixed: BugLite[];
  /** In the previous run, not seen now, but this run could not have found it again. */
  notRechecked: BugLite[];
}

const RANK: Record<string, number> = { quick: 0, standard: 1, deep: 2 };

export interface BaselineContext {
  /** Testing types that ran in the current run. */
  ranTypes: Set<string>;
  /** Pages discovered in the current run. */
  pagesNow: Set<string>;
  /** Viewport widths and browsers the current run was configured to test. */
  widthsNow?: Set<number>;
  browsersNow?: Set<string>;
  previousMode: string;
  currentMode: string;
}

/**
 * New / Still open / Fixed (spec §6 G). A bug is "fixed" only if this run could have found it again:
 * its testing type ran, the run was not shallower than the earlier one, and its page still exists.
 * Everything else that disappeared is reported as "not re-checked" instead of being claimed as fixed.
 */
export function classifyBugs(
  current: BugLite[],
  previous: BugLite[],
  ctx: BaselineContext,
): Classification {
  const prev = new Map(previous.filter((b) => b.fingerprint).map((b) => [b.fingerprint!, b]));
  const now = new Set(current.map((b) => b.fingerprint).filter((f): f is string => !!f));
  const out: Classification = {
    newOnes: new Set(),
    stillOpen: new Set(),
    fixed: [],
    notRechecked: [],
  };
  for (const fp of now) (prev.has(fp) ? out.stillOpen : out.newOnes).add(fp);
  const shallower = (RANK[ctx.currentMode] ?? 1) < (RANK[ctx.previousMode] ?? 1);
  for (const [fp, b] of prev) {
    if (now.has(fp)) continue;
    const comparable =
      ctx.ranTypes.has(b.testingType) &&
      sameEnvironment(b, ctx) &&
      !shallower &&
      [b.url, ...b.affectedPages].some((u) => ctx.pagesNow.has(u));
    (comparable ? out.fixed : out.notRechecked).push(b);
  }
  return out;
}

/**
 * A bug seen at a viewport or in a browser this run did not test cannot be called fixed:
 * it may still be there. Unknown environments (empty lists) do not block the comparison.
 */
function sameEnvironment(b: BugLite, ctx: BaselineContext): boolean {
  const widthsOk =
    !ctx.widthsNow ||
    (b.widths ?? []).every((w) => ctx.widthsNow!.has(w) || ALWAYS_TESTED_WIDTHS.includes(w));
  const browsersOk = !ctx.browsersNow || (b.browsers ?? []).every((x) => ctx.browsersNow!.has(x));
  return widthsOk && browsersOk;
}

/** "chromium · 1366×768" entries and "1366×768" labels -> widths and browsers. */
export function parseEnvironments(
  viewports: string[],
  environments: string[],
): { widths: number[]; browsers: string[] } {
  const widths = new Set<number>();
  for (const v of viewports) {
    const m = /^(\d{2,5})\s*[×x]/.exec(v.trim());
    if (m) widths.add(Number(m[1]));
  }
  const browsers = new Set<string>();
  for (const e of environments) {
    const [b, rest] = e.split(' · ');
    if (rest && b) browsers.add(b.trim().toLowerCase());
  }
  return { widths: [...widths], browsers: [...browsers] };
}
