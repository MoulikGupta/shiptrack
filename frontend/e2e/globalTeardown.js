// After the run: remove what the tests created, so the backend's Jest suite (same _test database)
// starts from the same state as before.
import { execFileSync } from 'node:child_process';
import { apiEnv } from '../playwright.config.js';

export default function globalTeardown() {
  execFileSync(process.execPath, ['scripts/e2eReset.js'], {
    cwd: new URL('../../backend/', import.meta.url),
    env: { ...process.env, ...apiEnv },
    stdio: 'inherit',
  });
}
