import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// findBy*/waitFor wait up to 1 s by default. The first test in a file sometimes needs longer
// when all files start in parallel on a cold machine, which made runs flaky; 3 s is plenty.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
  cleanup();
  localStorage.clear();
});
