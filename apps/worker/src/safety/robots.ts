import robotsParser from 'robots-parser';
import type { SafetyGuard } from './guard';
import { safeFetch } from './safe-fetch';

export interface RobotsInfo {
  isAllowed(url: string): boolean;
  sitemaps: string[];
  found: boolean;
}

/** Fetches and parses robots.txt. A missing or unreachable file means "everything allowed". */
export async function loadRobots(
  origin: string,
  guard: SafetyGuard,
  userAgent: string,
): Promise<RobotsInfo> {
  const robotsUrl = new URL('/robots.txt', origin).toString();
  try {
    const res = await safeFetch(robotsUrl, guard, { userAgent });
    if (!res.ok) return { isAllowed: () => true, sitemaps: [], found: false };
    const parser = robotsParser(robotsUrl, (await res.text()).slice(0, 500_000));
    return {
      isAllowed: (u) => parser.isAllowed(u, userAgent) !== false,
      sitemaps: parser.getSitemaps(),
      found: true,
    };
  } catch {
    return { isAllowed: () => true, sitemaps: [], found: false };
  }
}
