import { prisma, toJson } from '@qa-pilot/db';
import type { BrowserId, RunConfig } from '@qa-pilot/shared';
import type { AiService } from '../ai/service';
import type { BrowserPool } from '../browser/pool';
import { captureScreenshot } from '../evidence/screenshot';
import type { StorageProvider } from '../evidence/storage';
import type { SafetyGuard } from '../safety';
import { osLabel, pathOf } from './rules';
import type {
  EvidenceSource,
  FindingDraft,
  ModuleContext,
  ModuleLimits,
  PageRef,
  RawFinding,
  ScenarioDraft,
} from './types';

/** Shared between a context and the per-browser contexts derived from it. */
export interface ResultSink {
  scenarios: ScenarioDraft[];
  findings: RawFinding[];
  shotByFingerprint: Map<string, string>;
}

export interface ContextDeps {
  /** false: collect results in memory only (no database rows, no screenshots). Default true. */
  persist?: boolean;
  recheck?: boolean;
  ai: AiService;
  sink?: ResultSink;
  runId: string;
  config: RunConfig;
  limits: ModuleLimits;
  baseUrl: string;
  pages: PageRef[];
  guard: SafetyGuard;
  pool: BrowserPool;
  storage: StorageProvider;
  browserId: BrowserId;
  browserVersion: string;
  robotsAllowed(url: string): boolean;
  emit(message: string, level?: string): Promise<void>;
}

const BROWSER_NAME: Record<BrowserId, string> = {
  chromium: 'Chromium',
  firefox: 'Firefox',
  webkit: 'WebKit (Safari engine)',
  edge: 'Microsoft Edge',
};

/**
 * Builds the ModuleContext for one module. Scenarios and findings are persisted as they are
 * recorded (so live counters move) and also collected for the returned ModuleResult.
 * At most one screenshot is taken per fingerprint; later occurrences reference the first.
 */
export function createModuleContext(deps: ContextDeps): ModuleContext {
  const sink: ResultSink = deps.sink ?? {
    scenarios: [],
    findings: [],
    shotByFingerprint: new Map<string, string>(),
  };
  const { scenarios, findings, shotByFingerprint } = sink;
  const pageIdByUrl = new Map(deps.pages.map((p) => [p.url, p.id]));
  const device = (v?: { width: number; height: number }) => {
    const major = deps.browserVersion.split('.')[0] ?? deps.browserVersion;
    const vp = v ?? { width: 1366, height: 768 };
    return `${BROWSER_NAME[deps.browserId]} ${major}, ${vp.width}×${vp.height}, ${osLabel()}`;
  };

  return {
    runId: deps.runId,
    config: deps.config,
    limits: deps.limits,
    baseUrl: deps.baseUrl,
    pages: deps.pages,
    guard: deps.guard,
    robotsAllowed: deps.robotsAllowed,
    pool: deps.pool,
    storage: deps.storage,
    browserId: deps.browserId,
    device,
    newContext: (viewport) =>
      deps.pool.newContext(deps.browserId, { viewport, storageState: deps.config.storageState }),
    async forBrowser(id) {
      return createModuleContext({
        ...deps,
        sink,
        browserId: id,
        browserVersion: await deps.pool.version(id),
      });
    },
    log: deps.emit,
    result: () => ({ scenarios, findings }),
    recheck: deps.recheck ?? false,
    ai: deps.ai,
    async scenario(s) {
      scenarios.push(s);
      if (deps.persist === false) return;
      await prisma.scenario.create({
        data: {
          runId: deps.runId,
          pageId: s.pageUrl ? pageIdByUrl.get(s.pageUrl) : undefined,
          testingType: s.testingType,
          name: s.name.slice(0, 250),
          browser: s.browser ?? deps.browserId,
          viewport: s.viewport,
          status: s.status,
          blockedReason: s.blockedReason,
          durationMs: Math.round(s.durationMs ?? 0),
          details: s.details ? toJson(s.details) : undefined,
        },
      });
    },
    async finding(f: FindingDraft, ev?: EvidenceSource) {
      const artifactIds: string[] = [];
      if (deps.persist === false) {
        const [pw, ph] = (f.viewport ?? '').split('×').map(Number);
        findings.push({
          ...f,
          browser: deps.browserId,
          device: device(pw && ph ? { width: pw, height: ph } : undefined),
          screenshotArtifactIds: [],
        });
        return;
      }
      const known = shotByFingerprint.get(f.fingerprint);
      if (known) artifactIds.push(known);
      else if (ev?.page) {
        try {
          const shot = await captureScreenshot(ev.page, deps.storage, deps.runId, {
            selector: f.selector,
            label: f.title,
          });
          artifactIds.push(shot.artifactId);
          shotByFingerprint.set(f.fingerprint, shot.artifactId);
        } catch {
          /* evidence is best-effort; Phase 6 drops findings without any */
        }
      }
      artifactIds.push(...(f.extraArtifactIds ?? []));
      const viewport = f.viewport ?? '1366×768';
      const [w, h] = viewport.split('×').map(Number);
      const dev = device(w && h ? { width: w, height: h } : undefined);
      findings.push({
        ...f,
        browser: deps.browserId,
        device: dev,
        screenshotArtifactIds: artifactIds,
      });
      await prisma.finding.create({
        data: {
          runId: deps.runId,
          testingType: f.testingType,
          ruleId: f.ruleId,
          fingerprint: f.fingerprint,
          url: f.url,
          pageScreen: f.pageScreen ?? pathOf(f.url),
          sectionComponent: f.section,
          title: f.title.slice(0, 80),
          currentBehavior: f.currentBehavior,
          expectedBehavior: f.expectedBehavior,
          uxImpact: f.uxImpact,
          recommendation: f.recommendation,
          category: f.category,
          severity: f.severity,
          selector: f.selector,
          browser: deps.browserId,
          viewport,
          deviceScreenSize: dev,
          stepsToReproduce: toJson(f.stepsToReproduce),
          evidence: toJson({
            screenshotArtifactIds: artifactIds,
            kind: f.kind ?? 'bug',
            ...f.notes,
          }),
          source: f.source ?? 'deterministic',
          confidence: f.confidence ?? 1,
          wcagCriterion: f.wcagCriterion,
          recheck: f.recheck ? toJson(f.recheck) : undefined,
        },
      });
    },
  };
}
