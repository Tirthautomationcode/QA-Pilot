export const COMPONENTS = ['header', 'nav', 'footer'] as const;
export type ComponentName = (typeof COMPONENTS)[number];

export interface ComponentPrint {
  /** Hash of the structure (tags, roles, link texts and targets), ignoring state such as "current page". */
  hash: string;
  width: number;
  height: number;
}

export interface PagePrints {
  url: string;
  components: Record<ComponentName, ComponentPrint | null>;
}

export interface Drift {
  url: string;
  component: ComponentName;
  kind: 'differs' | 'missing';
  /** How many pages share the usual version. */
  usualCount: number;
  total: number;
  detail: string;
}

const MIN_PAGES = 3;
const MAJORITY = 0.6;
const SIZE_TOLERANCE_PX = 4;

/**
 * Shared components should look the same everywhere. The version most pages share is "usual"; a page
 * whose header, nav or footer has another structure (or size), or lacks it, is flagged. Needs at least
 * three pages and a clear majority, otherwise nothing is flagged (no baseline to compare against).
 */
export function findDrift(pages: PagePrints[]): Drift[] {
  if (pages.length < MIN_PAGES) return [];
  const out: Drift[] = [];
  for (const component of COMPONENTS) {
    const counts = new Map<string, { n: number; sample: ComponentPrint }>();
    for (const p of pages) {
      const c = p.components[component];
      if (!c) continue;
      const hit = counts.get(c.hash);
      if (hit) hit.n++;
      else counts.set(c.hash, { n: 1, sample: c });
    }
    const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
    if (!top || top.n / pages.length < MAJORITY) continue;
    for (const p of pages) {
      const c = p.components[component];
      const base = { url: p.url, component, usualCount: top.n, total: pages.length };
      if (!c) {
        out.push({
          ...base,
          kind: 'missing',
          detail: `The ${component} that ${top.n} of ${pages.length} pages show is missing here.`,
        });
      } else if (c.hash !== top.sample.hash) {
        out.push({
          ...base,
          kind: 'differs',
          detail: `The ${component} has a different structure than on ${top.n} of ${pages.length} pages.`,
        });
      } else if (
        Math.abs(c.height - top.sample.height) > SIZE_TOLERANCE_PX &&
        c.width === top.sample.width
      ) {
        out.push({
          ...base,
          kind: 'differs',
          detail: `The ${component} is ${Math.round(c.height)}px tall here but ${Math.round(top.sample.height)}px on ${top.n} of ${pages.length} pages.`,
        });
      }
    }
  }
  return out;
}
