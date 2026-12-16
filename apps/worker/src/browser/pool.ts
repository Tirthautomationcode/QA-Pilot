import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserType,
} from 'playwright';
import { BLOCKED_REASONS, type BrowserId } from '@qa-pilot/shared';
import { PAGE_HELPERS_SCRIPT } from '../evidence/page-helpers';
import type { SafetyGuard } from '../safety';

export const USER_AGENT = 'QA-Pilot/1.0 (+authorized QA audit)';

const TYPES: Record<BrowserId, { type: BrowserType; channel?: string }> = {
  chromium: { type: chromium },
  firefox: { type: firefox },
  webkit: { type: webkit },
  edge: { type: chromium, channel: 'msedge' },
};

export interface ContextOptions {
  viewport?: { width: number; height: number };
  storageState?: string;
}

/**
 * Reuses one browser instance per engine and hands out isolated contexts.
 * Every context is wrapped by the SafetyGuard before it is returned.
 */
export class BrowserPool {
  private readonly browsers = new Map<BrowserId, Promise<Browser | null>>();
  private readonly unavailable = new Map<BrowserId, string>();

  constructor(private readonly guard: SafetyGuard) {}

  /** Launches (once) and returns the browser, or null if it is not installed. */
  private launch(id: BrowserId): Promise<Browser | null> {
    let p = this.browsers.get(id);
    if (!p) {
      const { type, channel } = TYPES[id];
      p = type.launch({ headless: true, channel }).catch((err: unknown) => {
        this.unavailable.set(
          id,
          err instanceof Error ? (err.message.split('\n')[0] ?? 'launch failed') : 'launch failed',
        );
        return null;
      });
      this.browsers.set(id, p);
    }
    return p;
  }

  async isAvailable(id: BrowserId): Promise<boolean> {
    return (await this.launch(id)) !== null;
  }

  /** Explains why a browser cannot be used (for "Blocked – Environment unavailable" scenarios). */
  unavailableReason(id: BrowserId): string {
    return `${BLOCKED_REASONS.environment}: ${this.unavailable.get(id) ?? 'not installed'}`;
  }

  async newContext(id: BrowserId, opts: ContextOptions = {}): Promise<BrowserContext> {
    const browser = await this.launch(id);
    if (!browser) throw new Error(this.unavailableReason(id));
    const context = await browser.newContext({
      userAgent: USER_AGENT,
      viewport: opts.viewport ?? { width: 1366, height: 768 },
      serviceWorkers: 'block', // so every request goes through the guard
      acceptDownloads: false,
      ...(opts.storageState ? { storageState: JSON.parse(opts.storageState) } : {}),
    });
    await context.addInitScript(PAGE_HELPERS_SCRIPT);
    await this.guard.install(context);
    return context;
  }

  /** Browser version string, e.g. "160.0.8195.19". */
  async version(id: BrowserId): Promise<string> {
    return (await this.launch(id))?.version() ?? 'unknown';
  }

  async close(): Promise<void> {
    for (const p of this.browsers.values()) await (await p)?.close().catch(() => undefined);
    this.browsers.clear();
  }
}
