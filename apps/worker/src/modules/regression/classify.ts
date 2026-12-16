export interface BugLite {
  fingerprint: string | null;
  testingType: string;
  url: string;
  affectedPages: string[];
}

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
      !shallower &&
      [b.url, ...b.affectedPages].some((u) => ctx.pagesNow.has(u));
    (comparable ? out.fixed : out.notRechecked).push(b);
  }
  return out;
}
