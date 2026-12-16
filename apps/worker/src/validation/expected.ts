import { qaConfig } from '../config';
import type { Member } from './types';

export interface ExpectedVerdict {
  action: 'drop' | 'observation';
  reason: string;
}

const noise = () => new RegExp(qaConfig.validation.thirdPartyNoise, 'i');
const consent = () => new RegExp(qaConfig.validation.consentWidget, 'i');

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Spec §7.4 step 4: known non-bugs. `drop` removes the finding entirely; `observation` keeps it as
 * a suggestion because it is real but not a defect the site owner must fix.
 */
export function expectedBehavior(m: Member): ExpectedVerdict | null {
  // Console noise from analytics / ad / chat widgets is not the site's own error.
  if (m.ruleId === 'api.console-error' || m.ruleId === 'api.console-warning') {
    const sources = strings(m.notes.sources);
    if (sources.length > 0 && sources.every((s) => noise().test(s)))
      return { action: 'drop', reason: 'Console message comes from a third-party widget' };
  }
  // A failing beacon on a third-party tracker host.
  if (m.ruleId === 'api.failed-request' || m.ruleId === 'api.slow-request') {
    const req = m.notes.request as { url?: string } | undefined;
    if (req?.url && noise().test(req.url) && hostOf(req.url) !== hostOf(m.url))
      return { action: 'drop', reason: 'Request goes to a third-party tracker' };
  }
  // Cookie / consent banners legitimately cover content or stick out until dismissed.
  if (m.ruleId === 'ui.overlapping-controls' || m.ruleId === 'ui.horizontal-overflow') {
    const hay = [
      m.selector ?? '',
      m.sectionComponent,
      JSON.stringify(m.notes.offscreen ?? ''),
      JSON.stringify(m.notes.a ?? ''),
      JSON.stringify(m.notes.b ?? ''),
    ].join(' ');
    if (consent().test(hay)) return { action: 'drop', reason: 'Involves a cookie/consent banner' };
  }
  if (m.ruleId === 'functional.dead-click' && consent().test(`${m.selector ?? ''} ${m.title}`))
    return { action: 'drop', reason: 'Cookie/consent control' };
  // Modern browsers give target=_blank an implicit noopener, so a missing rel is only a recommendation.
  if (m.ruleId === 'functional.blank-without-noopener')
    return {
      action: 'observation',
      reason:
        'Browsers treat target="_blank" as noopener by default; explicit rel is a recommendation',
    };
  return null;
}
