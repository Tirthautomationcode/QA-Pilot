import pino from 'pino';
import { env } from './env';

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ['*.ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY', 'storageState'],
});
