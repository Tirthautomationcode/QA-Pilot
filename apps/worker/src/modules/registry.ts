import { accessibilityModule } from './accessibility';
import { apiModule } from './api';
import { e2eModule } from './e2e';
import { functionalModule } from './functional';
import { negativeModule } from './negative';
import { performanceModule } from './performance';
import { regressionModule } from './regression';
import { responsiveModule } from './responsive';
import { smokeModule } from './smoke';
import type { TestModule } from './types';
import { uatModule } from './uat';
import { uiModule } from './ui';

/** Modules in pipeline order. Each runs under the RUN_STEPS entry named by `step`. */
export const MODULES: TestModule[] = [
  smokeModule,
  functionalModule,
  e2eModule,
  uiModule,
  responsiveModule,
  apiModule,
  accessibilityModule,
  performanceModule,
  negativeModule,
  uatModule,
  regressionModule,
];
