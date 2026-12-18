# Backend test coverage (T5.1)

**Date:** 2026-12-18 · **Command:** `cd backend && npm run test:coverage` · **Result:** 215 tests passed (13 files), **82.84 % of lines** covered. Target: ≥ 60 % (Internship Plan week 6, ARCHITECTURE.md §10).

## How it is measured

- `jest.config.js` sets `collectCoverageFrom: ['src/**/*.js', 'seeds/**/*.js']`, so files no test imports count as 0 % instead of being left out.
- Not counted: `migrations/` (plain DDL, checked by running `migrate` up and down) and `scripts/` (developer tools).
- `coverageThreshold.global.lines = 60`: the run fails (exit 1) below that. Checked by running with a 95 % threshold → `Coverage for lines (82.84%) does not meet "global" threshold (95%)`, exit 1.
- The HTML report is written to `backend/coverage/` (ignored by git); open `coverage/lcov-report/index.html`.

## Summary by folder

| Folder | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| **All files** | **81.26 %** | **76.54 %** | **81.04 %** | **82.84 %** |
| `src/modules/auth` | 100 % | 100 % | 100 % | 100 % |
| `src/modules/dashboard` | 100 % | 100 % | 100 % | 100 % |
| `src/modules/health` | 100 % | 100 % | 100 % | 100 % |
| `src/modules/hubs` | 100 % | 100 % | 100 % | 100 % |
| `src/modules/shipments` | 99.47 % | 94.11 % | 100 % | 99.44 % |
| `src/modules/users` | 98.95 % | 93.33 % | 100 % | 98.91 % |
| `src/middleware` | 97.46 % | 89.18 % | 100 % | 97.46 % |
| `src/utils` | 96 % | 75 % | 100 % | 95.83 % |
| `src/db` | 88.46 % | 50 % | 75 % | 88.46 % |
| `src` (`app.js`, `server.js`) | 63.26 % | 100 % | 12.5 % | 68.88 % |
| `src/config` | 57.89 % | 56.25 % | 66.66 % | 61.11 % |
| `seeds` | 30.76 % | 19.51 % | 25.92 % | 32.85 % |

## Gaps and why they are left

| File | Lines | Not covered | Reason / follow-up |
|---|---|---|---|
| `seeds/demo.js` | 0 % | whole script | Command-line demo-data generator, never run in production. Could be tested by running it against the test database; low value. |
| `seeds/index.js` | 0 % | whole script | Thin entry point; the functions it calls (`admin.js`, `hubs.js`) are 100 % covered. |
| `src/server.js` | 0 % | whole file | Starts the HTTP listener and handles shutdown signals; tests use `app.js` through Supertest instead. Graceful shutdown to be checked in Docker. |
| `src/config/env.js` | 61 % | error branches (lines 28–31, 35, 52–54) | Paths that stop the process when a required variable is missing or invalid. Testing them needs a separate process per case; candidate for a small follow-up test. |
| `src/db/pool.js`, `transaction.js` | 88–90 % | pool error log, rollback-failure path | Need a broken database connection to trigger. |

All feature modules (auth, users, hubs, shipments, dashboard) are at 99–100 % of lines, including 400/401/403/404/409 paths and the permission matrix.
