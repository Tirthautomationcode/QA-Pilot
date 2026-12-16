import './env';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runLighthouse } from './modules/performance/lighthouse';
import { SafetyGuard } from './safety';

const received: string[] = [];
let server: http.Server;
let url = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.method !== 'GET') {
      received.push(`${req.method} ${req.url}`);
      res.end('x');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    // A page that tries to mutate state as soon as it loads.
    res.end(
      `<html><body><h1>Hello</h1><script>fetch('/save',{method:'POST',body:'x'});fetch('/del',{method:'DELETE'});</script></body></html>`,
    );
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => server.close());

describe('Lighthouse runs behind the SafetyGuard', () => {
  it('measures the page but aborts every mutating request the page makes', async () => {
    const blocked: string[] = [];
    const guard = new SafetyGuard({
      allowPrivateTargets: true,
      onBlocked: (e) => blocked.push(e.name),
    });
    const r = await runLighthouse(url, 'desktop', guard);
    expect('error' in r ? r.error : '').toBe('');
    if ('metrics' in r) {
      expect(r.metrics.score).toBeGreaterThan(0);
      expect(r.metrics.lcpMs).not.toBeNull();
      expect(r.blockedRequests).toBeGreaterThanOrEqual(2);
    }
    expect(received).toEqual([]); // nothing reached the server
    expect(blocked.some((b) => b.startsWith('POST '))).toBe(true);
    expect(blocked.some((b) => b.startsWith('DELETE '))).toBe(true);
  });

  it('refuses to measure a non-public target', async () => {
    const guard = new SafetyGuard({ allowPrivateTargets: false });
    const r = await runLighthouse(url, 'desktop', guard);
    expect(received).toEqual([]);
    // Either Lighthouse reports the load failure, or it returns a result without the page's metrics.
    if ('metrics' in r) expect(r.metrics.lcpMs).toBeNull();
  });
});
