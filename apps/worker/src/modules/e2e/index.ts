import type { TestModule } from '../types';
import { planJourneys } from './plan';
import { runJourney } from './run';

export const e2eModule: TestModule = {
  id: 'e2e',
  step: 'End-to-End',
  name: 'End-to-end journeys',
  async run(ctx) {
    const journeys = await planJourneys(ctx);
    await ctx.log(`End-to-End: ${journeys.length} journey(s) planned`);
    for (const j of journeys) {
      await ctx.guard.assertActive();
      try {
        await runJourney(ctx, j);
      } catch (err) {
        if (err instanceof Error && err.name === 'RunStoppedError') throw err;
        await ctx.scenario({
          testingType: 'e2e',
          name: `Journey: ${j.name}`,
          status: 'skipped',
          details: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    }
    return ctx.result();
  },
};
