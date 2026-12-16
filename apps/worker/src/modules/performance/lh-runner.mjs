// Runs one Lighthouse audit in its own plain Node process and prints one JSON line.
// Usage: node lh-runner.mjs <debugging-port> <url> <mobile|desktop> <user-agent>
// The browser it talks to is already behind the SafetyGuard (see safety/cdp-guard.ts).
import lighthouse from 'lighthouse';

const [port, url, formFactor, userAgent] = process.argv.slice(2);
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

try {
  const config =
    formFactor === 'desktop'
      ? (await import('lighthouse/core/config/desktop-config.js')).default
      : undefined;
  const result = await lighthouse(
    url,
    {
      port: Number(port),
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance'],
      emulatedUserAgent: userAgent,
    },
    config,
  );
  if (!result) throw new Error('Lighthouse returned no result');
  const a = result.lhr.audits;
  const n = (id) => a[id]?.numericValue ?? null;
  const score = result.lhr.categories.performance?.score;
  out({
    ok: true,
    metrics: {
      score: score === null || score === undefined ? null : Math.round(score * 100),
      lcpMs: n('largest-contentful-paint'),
      cls: n('cumulative-layout-shift'),
      tbtMs: n('total-blocking-time'),
      fcpMs: n('first-contentful-paint'),
      ttfbMs: n('server-response-time'),
      speedIndexMs: n('speed-index'),
    },
  });
} catch (err) {
  out({ ok: false, error: String(err?.message ?? err).split('\n')[0] });
}
process.exit(0);
