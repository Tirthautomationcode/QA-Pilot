import { AREAS, SEVERITY_ORDER, areaOf } from '@qa-pilot/shared';
import type { CriticalFinding, RecommendationGroup, ReportBug } from './types';

/** Top issues to fix first: severity first, then how many pages are affected (severity × user impact). */
export function criticalFindings(bugs: ReportBug[], limit = 10): CriticalFinding[] {
  return [...bugs]
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        b.affectedPages.length - a.affectedPages.length ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit)
    .map((b) => ({
      id: b.id,
      title: b.issueTitle,
      severity: b.severity,
      url: b.url,
      why: b.uxImpact,
      affectedPages: b.affectedPages.length || 1,
    }));
}

/** Recommendations grouped into the six areas. The same advice for several bugs becomes one item. */
export function groupRecommendations(bugs: ReportBug[]): RecommendationGroup[] {
  return AREAS.map((area) => {
    const items = new Map<string, RecommendationGroup['items'][number]>();
    for (const b of bugs) {
      if (areaOf(b.category) !== area) continue;
      const key = b.recommendation.trim().toLowerCase();
      const item = items.get(key) ?? {
        text: b.recommendation.trim(),
        bugIds: [],
        severity: b.severity,
      };
      item.bugIds.push(b.id);
      if (SEVERITY_ORDER[b.severity] < SEVERITY_ORDER[item.severity]) item.severity = b.severity;
      items.set(key, item);
    }
    return {
      area,
      items: [...items.values()].sort(
        (a, b) =>
          SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
          b.bugIds.length - a.bugIds.length,
      ),
    };
  });
}
