module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/setupEnv.js'],
  // All test files share one test database (and shipments.test.js empties the shipments
  // table), so run files one after another instead of in parallel.
  maxWorkers: 1,
  // Coverage (T5.1): count every app and seed file, also ones no test imports, so untested files
  // show up as 0 % instead of being left out. Migrations are plain DDL (checked by up/down runs);
  // scripts/ holds developer tools only.
  collectCoverageFrom: ['src/**/*.js', 'seeds/**/*.js'],
  // `npm run test:coverage` fails below 60 % of lines (ARCHITECTURE.md §10, Internship Plan week 6).
  coverageThreshold: { global: { lines: 60 } },
};
