import type { BrowserContext } from 'playwright';
import { BLOCKED_REASONS } from '@qa-pilot/shared';
import { classifyElement, describeElement, type ClickVerdict } from './click-guard';
import { assertPublicHost, isPrivateAddress, SsrfError, type Lookup } from './ssrf';

export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Harmless third-party POSTs (analytics beacons) allowed so pages render normally. Configurable. */
export const DEFAULT_THIRD_PARTY_POST_ALLOWLIST = [
  'google-analytics.com',
  'analytics.google.com',
  'googletagmanager.com',
  'doubleclick.net',
  'stats.g.doubleclick.net',
  'facebook.com/tr',
  'clarity.ms',
  'hotjar.com',
  'segment.io',
  'segment.com',
  'plausible.io',
  'sentry.io',
];

export class RunStoppedError extends Error {
  constructor(public readonly reason: 'cancelled' | 'timeout') {
    super(reason === 'cancelled' ? 'Run cancelled' : 'Run exceeded its maximum time');
    this.name = 'RunStoppedError';
  }
}

export interface BlockedEvent {
  kind: 'request' | 'click' | 'ssrf' | 'robots' | 'scheme';
  /** Always one of BLOCKED_REASONS. */
  blockedReason: string;
  name: string;
  details: Record<string, unknown>;
}

export interface GuardOptions {
  allowPrivateTargets?: boolean;
  thirdPartyPostAllowlist?: string[];
  /** Epoch ms after which the run must stop. */
  deadline?: number;
  isCancelled?: () => boolean | Promise<boolean>;
  onBlocked?: (e: BlockedEvent) => void;
  lookup?: Lookup;
}

export type RequestDecision =
  { action: 'allow'; note?: string } | { action: 'block'; event: BlockedEvent };

/**
 * Production safety layer. Every module reaches the network and the page through this class:
 * network interception, click classification, SSRF checks and hard run limits.
 */
export class SafetyGuard {
  private readonly allowlist: string[];
  private readonly hostCache = new Map<string, Promise<void>>();
  private readonly seenBlocks = new Set<string>();
  /** Origin whose POSTs are allowed while signing in (null outside the login step). */
  private loginOrigin: string | null = null;

  constructor(private readonly opts: GuardOptions = {}) {
    this.allowlist = opts.thirdPartyPostAllowlist ?? DEFAULT_THIRD_PARTY_POST_ALLOWLIST;
  }

  /** Pure decision on method + URL (no I/O). */
  decideRequest(req: { url: string; method: string }): RequestDecision {
    const method = req.method.toUpperCase();
    if (SAFE_METHODS.has(method)) return { action: 'allow' };
    if (method === 'POST' && this.loginOrigin && sameOrigin(req.url, this.loginOrigin))
      return { action: 'allow', note: 'login submit' };
    if (this.isAllowlistedThirdParty(req.url))
      return { action: 'allow', note: 'allow-listed third-party beacon' };
    return {
      action: 'block',
      event: {
        kind: 'request',
        blockedReason: BLOCKED_REASONS.productionSafety,
        name: `${method} ${req.url}`,
        details: { method, url: req.url },
      },
    };
  }

  /**
   * The ONLY exception to the no-POST rule: while a user-supplied login is submitted, POST requests to
   * the target's own origin are allowed. PUT, PATCH and DELETE stay blocked, other origins stay blocked,
   * and the exception ends when `fn` finishes (also on errors). Nothing else may call this.
   */
  async withLoginAllowed<T>(origin: string, fn: () => Promise<T>): Promise<T> {
    this.loginOrigin = new URL(origin).origin;
    try {
      return await fn();
    } finally {
      this.loginOrigin = null;
    }
  }

  private isAllowlistedThirdParty(url: string): boolean {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    const hostPath = `${u.hostname}${u.pathname}`.toLowerCase();
    return this.allowlist.some((entry) => {
      const e = entry.toLowerCase();
      return e.includes('/')
        ? hostPath.startsWith(e)
        : u.hostname === e || u.hostname.endsWith(`.${e}`);
    });
  }

  /** SSRF check for a URL's host (cached per host). Throws SsrfError. */
  assertPublicUrl(url: string): Promise<void> {
    let host: string;
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return Promise.resolve();
      host = u.hostname;
    } catch {
      return Promise.reject(new SsrfError('Invalid URL'));
    }
    let p = this.hostCache.get(host);
    if (!p) {
      p = assertPublicHost(host, {
        allowPrivate: this.opts.allowPrivateTargets,
        lookup: this.opts.lookup,
      });
      this.hostCache.set(host, p);
    }
    return p;
  }

  classifyClick(info: Parameters<typeof classifyElement>[0]): ClickVerdict {
    return classifyElement(info);
  }

  /** Reports a blocked action once per distinct name. */
  reportBlocked(e: BlockedEvent): void {
    const key = `${e.kind}:${e.name}`;
    if (this.seenBlocks.has(key)) return;
    this.seenBlocks.add(key);
    this.opts.onBlocked?.(e);
  }

  /**
   * DNS-rebinding defence. The browser resolves DNS itself, so after each response we compare
   * the address it really connected to with the SSRF rules. A private address poisons the host:
   * every later request to it is aborted. At most one read-only GET can reach the internal
   * host, and its response is never used. Returns true when the address was acceptable.
   */
  checkConnectedAddress(url: string, ip: string | undefined): boolean {
    if (!ip || this.opts.allowPrivateTargets || !isPrivateAddress(ip)) return true;
    const host = new URL(url).hostname;
    this.hostCache.set(
      host,
      Promise.reject(new SsrfError(`Host "${host}" connected to a private address (${ip}).`)),
    );
    this.hostCache.get(host)?.catch(() => undefined);
    this.reportBlocked({
      kind: 'ssrf',
      blockedReason: BLOCKED_REASONS.productionSafety,
      name: `SSRF rebinding ${host}`,
      details: { url, connectedTo: ip },
    });
    return false;
  }

  /**
   * Installs network interception on a context. Cannot be bypassed from page code:
   * service workers are blocked so every request passes through this handler,
   * including each redirect hop.
   */
  async install(context: BrowserContext): Promise<void> {
    context.on('response', (res) => {
      void res
        .serverAddr()
        .then((a) => this.checkConnectedAddress(res.url(), a?.ipAddress))
        .catch(() => undefined);
    });
    await context.route('**/*', async (route) => {
      const req = route.request();
      const decision = this.decideRequest({ url: req.url(), method: req.method() });
      if (decision.action === 'block') {
        this.reportBlocked(decision.event);
        return route.abort('blockedbyclient');
      }
      try {
        await this.assertPublicUrl(req.url());
      } catch (err) {
        this.reportBlocked({
          kind: 'ssrf',
          blockedReason: BLOCKED_REASONS.productionSafety,
          name: `SSRF ${new URL(req.url()).hostname}`,
          details: { url: req.url(), message: err instanceof Error ? err.message : String(err) },
        });
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
  }

  /** Throws RunStoppedError when the run was cancelled or ran out of time. */
  async assertActive(): Promise<void> {
    if (this.opts.deadline !== undefined && Date.now() > this.opts.deadline)
      throw new RunStoppedError('timeout');
    if (await this.opts.isCancelled?.()) throw new RunStoppedError('cancelled');
  }

  /**
   * The only sanctioned way to click. Describes the element, classifies it, and either
   * clicks or records a "Blocked – Production Safety Restriction" event.
   */
  async safeClick(
    locator: import('playwright').Locator,
    options?: { timeout?: number },
  ): Promise<{ clicked: true } | { clicked: false; blocked: boolean; reason: string }> {
    await this.assertActive();
    const handle = await locator.first().elementHandle({ timeout: options?.timeout ?? 5000 });
    if (!handle) return { clicked: false, blocked: false, reason: 'Element not found' };
    const info = await describeElement(handle);
    const verdict = this.classifyClick(info);
    if (!verdict.safe) {
      this.reportBlocked({
        kind: 'click',
        blockedReason: BLOCKED_REASONS.productionSafety,
        name: `Click <${info.tag}> "${info.text || info.value || info.ariaLabel || info.title || ''}"`.slice(
          0,
          160,
        ),
        details: { ...info, reason: verdict.reason },
      });
      return { clicked: false, blocked: true, reason: verdict.reason };
    }
    await handle.click({ timeout: options?.timeout ?? 5000 });
    return { clicked: true };
  }
}

function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

export { SsrfError } from './ssrf';
