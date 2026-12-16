import { polishWording } from '../ai/polish';
import type { Ranked } from './decide';
import type { ValidationDeps } from './index';

type Final = Ranked & { displayId: string };

const MAX_POLISHED = 40;

/** Rewrites the wording of confirmed deterministic bugs with the AI (facts and severity untouched). */
export async function polish(deps: ValidationDeps, items: Final[]): Promise<Final[]> {
  if (!deps.ai.enabled) return items;
  const targets = items
    .filter((i) => i.decision.status === 'confirmed' && i.group.rep.source !== 'ai')
    .slice(0, MAX_POLISHED);
  if (!targets.length) return items;
  const wording = await polishWording(
    deps.ai,
    targets.map((t) => ({
      id: t.displayId,
      wording: {
        title: t.group.rep.title,
        currentBehavior: t.group.rep.currentBehavior,
        uxImpact: t.group.rep.uxImpact,
        recommendation: t.group.rep.recommendation,
      },
    })),
  );
  await deps.emit(
    `Bug writer: polished the wording of ${wording.size} of ${targets.length} bug(s)`,
  );
  return items.map((i) => {
    const w = wording.get(i.displayId);
    return w ? { ...i, group: { ...i.group, rep: { ...i.group.rep, ...w } } } : i;
  });
}
