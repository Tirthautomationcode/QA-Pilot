import './env';
import { describe, expect, it } from 'vitest';
import { BrowserPool } from './browser/pool';
import { SafetyGuard } from './safety';

describe('browser pool page environment', () => {
  it('provides the __name helper that tsx/esbuild adds to serialized page functions', async () => {
    const pool = new BrowserPool(new SafetyGuard({ allowPrivateTargets: true }));
    try {
      const page = await (await pool.newContext('chromium')).newPage();
      await page.setContent('<p>x</p>');
      // Mimics what esbuild's keepNames emits for `const f = () => 1` inside an evaluated function.
      const out = await page.evaluate(
        `(() => { const f = __name(() => 41, 'f'); return f() + 1; })()`,
      );
      expect(out).toBe(42);
    } finally {
      await pool.close();
    }
  });
});
