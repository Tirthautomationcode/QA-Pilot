// Install Husky hooks only when inside a git repository.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
if (existsSync('.git')) {
  try {
    execSync('husky', { stdio: 'ignore' });
  } catch {
    /* optional */
  }
}
