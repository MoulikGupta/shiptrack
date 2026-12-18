# CHANGELOG

All notable implementation changes and **decisions**, newest first. Updated in every PR. Format: `YYYY-MM-DD — [type] description (Task IDs, PR)`.
Types: `feat`, `fix`, `docs`, `chore`, `test`, `decision`, `spec` (requirement change approved by owner), `deviation` (implementation differs from spec, with reason).

## Unreleased

- 2026-12-18 — [test] Backend coverage (T5.1): `npm run test:coverage` script, coverage counted over all `src/` and `seeds/` files with a 60 % lines threshold; current 82.84 % lines. Report in `docs/test-reports/backend-coverage.md`. No application code change.
- 2026-12-18 — [feat] UI polish to the mockup (T3.18): dashboard KPI overlay on the map, restyled side panels (relative times), mockup top bar with initials avatar and user menu (Sign out moved into it), route map at the top of the shipment panel (Route tab removed), larger login map, hub bars on a track. Body text no longer uses tabular figures (they widened commas/colons in Schibsted Grotesk). Frontend tests 129 passed.
- 2026-12-18 — [decision] Owner deferred Phase 4 Docker work (T4.1–T4.6) to a later stage; Docker-free Phase 5 tasks go first. ROADMAP/IMPLEMENTATION unchanged.
- 2026-12-18 — [feat] Notification bell (T3.14, E-03): top-bar bell with the real delayed-shipment count (hidden at 0) and a dropdown of the latest 5 delayed shipments with "View all N"; uses the existing dashboard summary endpoint. User name in the top bar now hidden below 1100 px (was 900 px) so the bar fits. Frontend tests 125 passed.
- 2026-12-18 — [feat] Keyboard shortcuts (T3.15, E-10): global search box in the top bar (Enter opens the Shipments list filtered by the text); `/` focuses it from anywhere outside a field; Escape closes the shipment detail panel. New `utils/keyboard.js`. Frontend tests 117 passed.
- 2026-12-18 — [fix] Login rate limit counts only failed sign-ins (`skipSuccessfulRequests`); before, signing in and out to switch roles used up the 10 attempts and returned 429. Test added (backend 215 passed).
- 2026-12-18 — [feat] Network map (T3.13, E-02): `GET /api/dashboard/map`; `IndiaMap` SVG component; "Live network" panel on the dashboard (layout now follows F-08: map with Needs attention/Recent activity, charts below); "Route" tab on the shipment detail; India outline on the login hero. Postman collection gains the map request (31 requests).

- 2026-12-17 — [docs] Postman collection (T2.16) rebuilt for the PostgreSQL API: all 13 endpoints, 30 requests with checks, token handled automatically, no secrets in the file. Not yet run end to end.

- 2026-12-17 — [test] Permission matrix (T3.2–T3.4, T3.16): `tests/authMatrix.test.js` checks every registered route for 401 without a token and 403/allowed per role (IMPLEMENTATION §3), fails if a route is missing from the matrix, and checks no response contains a password hash; `auth.test.js` adds timing-equalisation and `alg: none` checks. No application code change was needed.

- 2026-12-17 — [feat] Security hardening (T3.5, E-08): login rate limit (10 / 15 min per IP + email, 429 `RATE_LIMITED`), `helmet` headers; approved dependencies `helmet` and `express-rate-limit` added.
- 2026-12-17 — [fix] A JSON body over 100 kb returned 500 INTERNAL_ERROR; now 413 `PAYLOAD_TOO_LARGE` (ARCH §6.1 table updated).
- 2026-12-17 — [docs] Performance evidence (T2.12): `docs/perf/shipments-10k.md`, slowest list request 52 ms with 10,000 shipments (target 500 ms); script `backend/scripts/explainQueries.js`.

- 2026-12-17 — [feat] User management (T3.1, T3.6, T3.9): `GET/POST /api/users`, `PATCH /api/users/:id` (admin only; self-change and last-admin guards, row locks against two admins demoting each other); Users page with Create user dialog, role change and deactivate/reactivate. 27 backend + 15 frontend tests. OpenAPI updated.
- 2026-12-17 — [feat] Role guard (T3.8): `RequireRole` shows a 403 page to non-admins on /users; Users nav link for admins only.
- 2026-12-17 — [fix] Phone top bar: with the admin-only Users link the bar overflowed at ~420 px; below 480 px gaps are tighter, the logo is hidden (Dashboard link does the same) and nav links can scroll instead of the page.
- 2026-12-17 — [chore] Password rules moved to `users/passwordRules.js`, used by both the API and the admin seed; `fieldErrorsFromApi` also maps 409 errors that name a field.
- 2026-12-17 — [docs] T2.17 marked IMPLEMENTED: the list already used the real API with server-side filters.

- 2026-12-17 — [feat] Dashboard (T3.10, T3.11, T3.12): `GET /api/dashboard/summary` (totals, 14-day deliveries, needs attention, recent activity, hub load; all in SQL) and the "Network overview" page with KPI tiles, hand-written SVG area chart, stacked status bar, hub bars, panels and a New shipment button. 6 backend + 7 frontend tests. OpenAPI updated.
- 2026-12-17 — [deviation] Token `--status-out-for-delivery` changed from mockup #8a4fd0 to #ad3fa6: the old purple was too close to in-transit blue in the status bar (colour-blind ΔE 2.2, normal-vision ΔE 13.1). The new value passes the palette checks on both theme surfaces. Owner please confirm.
- 2026-12-17 — [feat] Edit shipment (T2.9): `PUT /api/shipments/:id` (admin/operator), origin/destination locked after `created` (409 `LOCKED_FIELD`); Edit form on the Details tab sharing fields and checks with New shipment (`ShipmentFields`, `shipmentRules.js`). 15 new backend tests. OpenAPI updated.
- 2026-12-17 — [feat] Overdue ETA (T2.11): list shows "Overdue" next to a past expected delivery date on undelivered shipments.

- 2026-12-17 — [feat] Add tracking event (T2.10): `POST /api/shipments/:id/events` with the F-07 transition matrix, row lock, time checks; 38 new backend tests. OpenAPI updated.
- 2026-12-17 — [feat] Frontend forms (T2.18 part): New shipment dialog and Add event form (admin/operator only), `Modal`, hub list context, select/textarea support in `FormField`. 11 new frontend tests.
- 2026-12-17 — [test] Backend Jest runs test files one at a time (`maxWorkers: 1`) because they share the test database; frontend Testing Library async wait raised to 3 s (`tests/setup.js`) after rare cold-start timeouts.

- 2026-12-17 — [feat] Frontend sign-in works end to end (T3.7, T3.8 part): AuthContext stores the token and user, session survives refresh, every page except /login needs sign-in (redirect keeps `?next=`), expired/invalid session ends with a toast, Sign out + user name in the top bar. 61 frontend tests.

- 2026-12-17 — [decision] D-18 (owner): production database moves from AWS RDS to **Supabase**, used only as hosted PostgreSQL (no Supabase Auth/APIs). Local PostgreSQL stays for development and tests. Updated IMPLEMENTATION §8/§14, ARCHITECTURE §1/§2/§8/§9/§11/§12/§13, README. ROADMAP Week 7 and ADVANCED_TRACK still mention RDS (to tidy when Week 7 is planned). No code change.

- 2026-12-17 — [feat] Shipments now stored in PostgreSQL (T2.6–T2.8): list (search, status, dates, sort, pagination in SQL), detail with timeline, create in one transaction with the first event; hubs validated against the `hubs` table. In-memory sample store (`sampleData.js`) and `isHub` removed; `data/shipments.sample.csv` is still used by the Week 1 CLI.
- 2026-12-17 — [feat] Demo seed (T2.12 part): `npm run db:seed:demo -- --count=N --seed=S` adds a demo operator + viewer and N shipments with realistic histories (~60% delivered, ~5% delayed). Dev DB loaded with 300.

- 2026-12-17 — [feat] Seeds (T2.3): `npm run db:seed` inserts the 25 hubs and the first admin from `SEED_ADMIN_*`; idempotent, one transaction.
- 2026-12-17 — [feat] Real authentication (T2.4): `POST /api/auth/login`, `GET /api/auth/me`, `authenticate` + `authorize` middleware, `bcryptjs` + `jsonwebtoken` added; config needs `JWT_SECRET` (≥32 chars). **All `/api/shipments` routes now require a Bearer token** (ARCH §4.3); creating needs admin/operator; the creator is the signed-in user (replaces `SAMPLE_USER`).
- 2026-12-17 — [feat] `GET /api/hubs` (T2.5): active hubs with numeric coordinates, all signed-in roles.
- 2026-12-17 — [docs] `docs/openapi.yaml`: `/auth/login`, `/auth/me`, `/hubs`, global `bearerAuth` security, 401/403 responses (A-01).

- 2026-12-17 — [feat] Database access layer (T2.2): shared `pg.Pool` (`src/db/pool.js`), `withTransaction` (`src/db/transaction.js`), pool closed on shutdown; config now requires `DATABASE_URL` outside tests. 8 tests.
- 2026-12-17 — [decision] Tests connect through new env var `DATABASE_URL_TEST` (owner choice); config refuses to load in tests unless its database name ends in `_test`. Added to ARCH §8.

- 2026-12-17 — [feat] Database migrations (T2.1): `pg` + `node-pg-migrate` added; SQL migrations `001_users`, `002_hubs`, `003_shipments` (with `shipment_no_seq` from 1001), `004_shipment_events` exactly as ARCH §5.2, each with a down; scripts `npm run migrate` / `npm run migrate:down`. Checked up → down → up on `shiptrack_test`; applied to dev DB `shiptrack`.

- 2026-12-17 — [chore] Local PostgreSQL 16.16 installed (service `postgresql-x64-16`, port 5432, auto-start); role `shiptrack` owns databases `shiptrack` and `shiptrack_test`; `backend/.env` created (git-ignored) with `DATABASE_URL`. Passwords generated randomly, stored only in `backend/.env` and `%APPDATA%\postgresql\pgpass.conf`.

- 2026-12-17 — [feat] Dashboard placeholder (ROADMAP Phase 1 step 3): total + per-status counts from the list endpoint (`pageSize: 1` → `meta.total`), each tile links to the filtered list; loading/error states. 2 tests; route tests now mock the API.

- 2026-12-17 — [fix] Responsive + accessibility pass (T1.9): light-theme muted text darkened #68718a → #616a83 (was 4.19:1 on page background, now 4.64:1); new `--color-focus` token — light theme focus ring #a86e00 (amber was 2.13:1 on white, now ≥3.7:1), dark theme and top bar keep amber; ≤900 px an open shipment replaces the list instead of overlaying it (no hidden focusable rows), 40 px touch targets for tabs/filters/buttons, compact table header and toolbar; focus returns to the shipment's row link after Close. 49 tests.

- 2026-12-17 — [fix] UI brought closer to the mockup after owner review: table cells no longer wrap (roomier rows, mockup header style, short ETA "21 Dec"), route column shows the mini progress bars, page subtitle, result count beside the filters, page header above list + panel so they line up; detail panel header (number + Close, badge below), stepper is bars only with "Step N of 4: … · ETA …" line (labels kept for screen readers), timeline restyled (status dot on a line, "Status, Location" / "time, remarks"); brand mark icon (`BrandMark`, shared by top bar and login); theme toggle is a text button ("Light mode" / "Dark mode"). New `PROGRESS_STEPS`/`getProgressStep` in `utils/status.js`, `formatShortDate`; 48 tests (T1.3, T1.5, T1.7, T1.8).

- 2026-12-17 — [feat] Login page UI at `/login` (outside the app shell): split screen with hero (hidden ≤900 px), Email/Password with F-01 field rules, errors under fields linked by `aria-describedby`, focus to first invalid field, Enter submits, spinner + disabled button while pending, inline error above the button. New `FormField` component, `api/auth.js` `login()`, `--color-danger` token (contrast checked: 4.67/5.42 light, 7.29/6.58 dark). 8 Vitest tests (T1.6, T1.10).

- 2026-12-17 — [feat] Shipment detail panel at `/shipments/:id`: loads on its own (deep links work cold), header with Close (keeps list filters), summary line, status stepper (delayed flagged at the last reached step), Timeline and Details tabs, not-found (404/400) and error + Retry states; list + panel side by side ≥900 px, full-screen panel below. New `Timeline` component; 8 Vitest tests (T1.8, T1.10).

- 2026-12-17 — [feat] Shipment list page: sortable DataTable, FilterBar (debounced search, status, date preset), quick filters, pagination, result count, empty/error/loading states; filters, sort and page kept in the URL (T1.7).

- 2026-12-17 — [feat] Shared UI components: StatusBadge, StatusStepper, Tabs, Toast (provider + hook), Skeleton, EmptyState, ErrorState; Shipments page uses Skeleton/ErrorState (T1.5).
- 2026-12-17 — [test] Full check from clean installs (`npm ci`): backend lint clean + 37 tests; frontend lint clean + 18 tests + build OK; CLI 30 rows; OpenAPI valid; no secrets, `.env`, `node_modules` or `dist` in the files to commit.

- 2026-12-17 — [chore] Node upgraded to v26.15.0 LTS; `.nvmrc` = 26; backend `engines` ≥26 (backend tests re-run: 37 passed) (T0.1).
- 2026-12-17 — [docs] `docs/openapi.yaml` (OpenAPI 3.1) for health and shipments endpoints; Redocly lint valid (A-01, partial).
- 2026-12-17 — [feat] Frontend foundations: Vite + React + Router, design tokens, light/dark theme with persistence, AppShell/TopBar/NotFound, API client + `useApi`, Shipments page wired to the API with loading/error states; 9 Vitest tests (T1.1–T1.4).

- 2026-12-17 — [feat] Week 1 mini API: `GET /api/shipments` (search, status, date range in APP_TIMEZONE, whitelisted sort incl. lifecycle status order and ETA rule, pagination), `POST /api/shipments` (Zod rules F-04, hub check, first `created` event), `GET /api/shipments/:id` (events newest first). In-memory store built from `data/shipments.sample.csv`; `validate` middleware; `hubs/hubList.js`; `utils/dates.js` (T0.8).
- 2026-12-17 — [test] 32 shipment API tests (happy paths, 400/404, edge cases) (T0.9).
- 2026-12-17 — [feat] `scripts/status-counts.js` + `data/shipments.sample.csv` (30 rows, all 5 statuses) (T0.6).
- 2026-12-17 — [docs] Postman collection v0, README Week 1 run instructions, README status flow aligned with D-04 (T0.10, T0.2).

- 2026-12-16 — [feat] Backend skeleton: `app.js`/`server.js`, Zod-validated `config/env.js`, pino logger with redaction, `requestId`, `notFound`, `errorHandler` (ARCH §6.1 error format), `AppError`, `asyncHandler`, `GET /api/health` (no DB check until Phase 2); Jest+Supertest tests; ESLint flat config (T0.7).

- 2026-12-16 — [chore] Root `.gitignore` (T0.2).

- 2026-12-16 — [docs] Moved specs into `docs/` and the mockup to `docs/design/ShipTrack_UI_mockup.html` to match ARCHITECTURE §3; README duplication removed (T0.3).

- 2026-12-16 — [decision] Owner approved documentation set v0.2 and all recommended options D-01…D-05, D-07…D-12, D-14, D-15. D-16 and D-17 (Tier A) approved by mentor. Domain/HTTPS hostname and AWS region deferred.

- 2026-12-16 — [spec] v0.2: resolved source conflicts properly — C-2 (no mock adapter; Week 1 API serves final shapes), C-4 (real auth pulled into Week 3, no stub), C-5 (SSM only, no port 22), C-6/D-06 (HTTPS required: domain or sslip.io + Let's Encrypt), D-07 (custom VPC). Added `docs/ADVANCED_TRACK.md` (A-01…A-17). Awaiting owner approval.

- 2026-12-16 — [docs] Initial documentation set drafted: `docs/IMPLEMENTATION.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `CHANGELOG.md`. Status: DRAFT v0.1, awaiting owner approval.

## Decisions log

Record owner decisions on the open items in `IMPLEMENTATION.md §14` here, then update that table.

| Date | Decision ID | Outcome | Decided by |
|---|---|---|---|
| 2026-12-18 | Phase order | Docker (T4.1–T4.6) deferred; Docker-free Phase 5 work (coverage, Prettier, CI lint+test, branch protection, audit) goes first. Docker must land before image push (T5.4) and AWS (Phase 6). T4.7 (HTTPS hostname) and T4.8 (Week 5 report) not deferred. | Owner |
| 2026-12-17 | UI colour | Keep `--status-out-for-delivery` #ad3fa6 (colour-blind safe next to in-transit blue). | Owner |
| 2026-12-17 | SCR-1 | Origin edit on `created` shipments does not move `current_location`/first event; accepted as known limitation, fix deferred. | Owner |
| 2026-12-16 | D-01…D-05, D-07…D-12, D-14, D-15 | Recommended option | Owner |
| 2026-12-16 | D-16 | Map, documents, bell approved as extras | Mentor (via owner) |
| 2026-12-16 | D-17 | Advanced track Tier A approved; Tier B open | Mentor (via owner) |

## Approvals

| Date | Item | Approved by |
|---|---|---|
| 2026-12-16 | Documentation set v0.2 | Owner |
