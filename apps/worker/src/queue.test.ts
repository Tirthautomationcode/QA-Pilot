import { describe, expect, it } from 'vitest';
import { InProcessJobQueue } from './queue';

describe('InProcessJobQueue', () => {
  it('runs jobs and ignores duplicate ids while in flight', async () => {
    const q = new InProcessJobQueue(1);
    let runs = 0;
    const job = async () => {
      runs++;
      await new Promise((r) => setTimeout(r, 10));
    };
    const a = q.enqueue('x', job);
    expect(q.has('x')).toBe(true);
    await q.enqueue('x', job);
    await a;
    expect(runs).toBe(1);
    expect(q.has('x')).toBe(false);
  });
});
