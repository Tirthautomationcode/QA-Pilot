import { BLOCKED_REASONS } from '@qa-pilot/shared';
import type { SafetyGuard } from './guard';

interface CdpMessage {
  id?: number;
  result?: { targetInfos?: { targetId: string; type: string }[] };
  method?: string;
  sessionId?: string;
  params?: Record<string, unknown>;
}

export interface BrowserGuard {
  /** Requests the guard let through / aborted since it was attached. */
  stats: { allowed: number; blocked: number };
  close(): void;
}

/**
 * Applies the SafetyGuard to a browser we do NOT drive through Playwright (Lighthouse opens its own
 * tabs over DevTools). It auto-attaches to every new page target, pauses each request with the
 * Fetch domain and aborts anything the guard would abort in a Playwright context: mutating
 * methods and non-public hosts. Pages are held until the interception is in place.
 */
export async function attachBrowserGuard(
  browserWsUrl: string,
  guard: SafetyGuard,
): Promise<BrowserGuard> {
  const ws = new WebSocket(browserWsUrl);
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('DevTools connection timed out')), 10_000);
    ws.addEventListener('open', () => (clearTimeout(t), resolve()), { once: true });
    ws.addEventListener('error', () => reject(new Error('DevTools connection failed')), {
      once: true,
    });
  });
  let nextId = 1;
  const stats = { allowed: 0, blocked: 0 };
  let listId = -1;
  const send = (method: string, params: object = {}, sessionId?: string) =>
    ws.send(JSON.stringify({ id: nextId++, method, params, sessionId }));

  const handlePaused = async (msg: CdpMessage) => {
    const sessionId = msg.sessionId;
    const p = msg.params as {
      requestId: string;
      request: { url: string; method: string };
    };
    const { url, method } = p.request;
    const decision = guard.decideRequest({ url, method });
    if (decision.action === 'block') {
      stats.blocked++;
      guard.reportBlocked(decision.event);
      return send(
        'Fetch.failRequest',
        { requestId: p.requestId, errorReason: 'BlockedByClient' },
        sessionId,
      );
    }
    try {
      await guard.assertPublicUrl(url);
    } catch (err) {
      stats.blocked++;
      guard.reportBlocked({
        kind: 'ssrf',
        blockedReason: BLOCKED_REASONS.productionSafety,
        name: `SSRF ${new URL(url).hostname}`,
        details: { url, message: err instanceof Error ? err.message : String(err) },
      });
      return send(
        'Fetch.failRequest',
        { requestId: p.requestId, errorReason: 'BlockedByClient' },
        sessionId,
      );
    }
    stats.allowed++;
    return send('Fetch.continueRequest', { requestId: p.requestId }, sessionId);
  };

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as CdpMessage;
    if (msg.id === listId && msg.result?.targetInfos) {
      for (const t of msg.result.targetInfos)
        if (t.type === 'page')
          send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      return;
    }
    if (msg.method === 'Target.attachedToTarget') {
      const { sessionId, targetInfo, waitingForDebugger } = msg.params as {
        sessionId: string;
        targetInfo: { type: string };
        waitingForDebugger: boolean;
      };
      if (targetInfo.type === 'page' || targetInfo.type === 'iframe') {
        send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
        // Child frames/workers of this target must be guarded too.
        send(
          'Target.setAutoAttach',
          { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
          sessionId,
        );
      }
      if (waitingForDebugger) send('Runtime.runIfWaitingForDebugger', {}, sessionId);
    } else if (msg.method === 'Fetch.requestPaused') {
      void handlePaused(msg).catch(() => undefined);
    }
  });
  send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  // Pages that already exist (the initial about:blank tab) are attached explicitly.
  listId = nextId;
  send('Target.getTargets');
  return { stats, close: () => ws.close() };
}
