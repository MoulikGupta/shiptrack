# CHANGELOG

All notable implementation changes and **decisions**, newest first. Updated in every PR. Format: `YYYY-MM-DD — [type] description (Task IDs, PR)`.
Types: `feat`, `fix`, `docs`, `chore`, `test`, `decision`, `spec` (requirement change approved by owner), `deviation` (implementation differs from spec, with reason).

## Unreleased

- 2026-12-24 — [fix] Two flaky frontend tests (`ShipmentDetail` deep link focus, `routes` dashboard title) now wait for the effect that sets focus/title instead of checking once; cause proven by delaying each effect one tick (old test fails every time, new one passes). No app code changed.
- 2026-12-24 — [feat] Dashboard map: several pins at the same hub fan out round it instead of covering each other (T3.19). Checked in dark theme and at phone width. Frontend 277 passed.
- 2026-12-24 — [feat] Interactive dashboard map (T3.19, owner request): zoom (buttons, +/−/0, mouse wheel) and drag to pan; a card for the hovered or keyboard-selected pin (number, route, status, ETA, at risk) or hub (shipments there, events today); the map is one tab stop with arrow keys between pins; pins glide to their new hub after live updates and a dot travels to the next hub (no motion under reduced-motion); hub heat from the new `GET /api/dashboard/hub-activity`; status chips to show or hide pins. Map data gains `expectedDeliveryDate`. Backend 634 / frontend 275 / e2e 9 passed.
- 2026-12-24 — [feat] At risk beyond the shipment detail (A-16 follow-up): "At risk" badge and quick filter in the Shipments list (`?atRisk=true`, also for the CSV export), an "At risk" block under Needs attention on the dashboard (`atRisk` in the summary), and a red ring on at-risk map pins (`atRisk` in the map data). Backend 628 / frontend 261 tests passed.
- 2026-12-24 — [test] Keyboard tests (T1.10): shared dialog (focus in, Tab wrap, Escape + focus return, backdrop does not close) and skip link. Frontend tests 256 passed.
- 2026-12-24 — [fix] Webhooks page test builds its fake signing secret at run time; the literal looked like a Stripe webhook secret and triggered a GitHub secret-scanning alert (no real secret was ever committed).
- 2026-12-21 — [feat] Outbound webhooks (A-14): migration 016; admins add https endpoints on the new "Webhooks" page (signing secret shown once), choose events, turn them off, see deliveries and redeliver failed ones; every shipment change is queued in a transactional outbox and sent by a worker with an HMAC-SHA256 signature, retries with back-off (8 attempts) and SSRF protection (public addresses only, no redirects, 5 s timeout).
- 2026-12-21 — [fix] Activity log named API-key entries as users (A-15); now "Carrier (API key 3)", and webhook entries "Webhook 2 (url)".
- 2026-12-21 — [deviation] A-14 keeps one outbox row per event *and endpoint* (not one per event), so each endpoint retries and fails on its own; webhook events are the A-10 live events and carry the same small payload (ids, number, status), not the whole shipment.
- 2026-12-21 — [feat] Partner API keys (A-15): migration 015; admins create (key shown once), list and revoke keys on the new "API keys" page; partner systems call `/api/partner/shipments…` with `X-API-Key` (scopes `shipments:read`, `events:write`, 60 requests/minute per key); events and audit entries record which key acted.
- 2026-12-21 — [fix] E2E reset script removes the e2e users' API keys before the users.
- 2026-12-21 — [feat] Planned routes (A-16): migration 014 `shipment_stops`; `PUT`/`DELETE /api/shipments/:id/route`; the shipment detail shows route progress, a predicted arrival, hours late/early and an "At risk" flag against the ETA; route planner for admins and operators; the map draws the planned route.
- 2026-12-21 — [feat] Metrics (A-08): `GET /metrics` in Prometheus format (`prom-client` 15.1.3, owner-approved), internal addresses only; HTTP timing by route pattern, in-flight requests, DB pool, live streams, shipments created and events added.
- 2026-12-21 — [test] Load test (A-08): k6 script `scripts/loadtest.js`; 10,000 shipments, 20 users, 2 minutes → p95 55.6 ms, 0 failures (`docs/perf/loadtest-10k.md`).
- 2026-12-21 — [docs] `GET /api/docs/` and `GET /metrics` added to ARCHITECTURE §6.2 and the API test matrix.
- 2026-12-21 — [feat] API docs (A-01): Swagger UI at `/api/docs/` (development and test only) serving `docs/openapi.yaml`; `swagger-ui-express` 5.0.1 as an owner-approved devDependency; CI lints the contract (`@redocly/cli@2.98.0` via npx).
- 2026-12-21 — [feat] Live updates (A-10): `POST /api/stream/ticket`, `GET /api/stream` (Server-Sent Events), Postgres LISTEN/NOTIFY from create/edit/event/import; dashboard, map, shipment list, shipment panel and bell refresh themselves; toast for other people's changes. Postman +1 request (55).
- 2026-12-21 — [deviation] A-10 payload adds `actorId` (to skip toasts for your own changes) and a `shipments.imported` event (one per CSV import instead of one per row). Stream tickets are kept in process memory (one API instance).
- 2026-12-21 — [decision] Owner approved A-10 (Tier B), finishing A-01 with the `swagger-ui-express` dependency, and A-08 with the `prom-client` dependency and the k6 tool.
- 2026-12-21 — [feat] Session hardening (A-11): migration `013_session_hardening`; access JWT 15 min kept in memory (no localStorage); rotating httpOnly refresh cookie with reuse detection; `POST /api/auth/refresh`, `/logout`, `/change-password`; account lockout (5 failures → 15 min, 423 `ACCOUNT_LOCKED`); Origin check on writes (403); change password page; Postman +4 requests (54). Applied to Supabase.
- 2026-12-21 — [decision] A-11 replaces the core D-05 token storage (owner-approved in this build session; mentor sign-off not recorded). `JWT_EXPIRES_IN` default 8h → 15m (README, ARCHITECTURE).
- 2026-12-21 — [fix] Vite dev proxy keeps the browser's Host header (`changeOrigin: false`), needed by the Origin check; Activity page labels for A-11 audit actions and the A-12 `recipientName`/`kind` fields.
- 2026-12-21 — [feat] Proof of delivery (A-12): migration `012_proof_of_delivery`; delivered events require `recipientName` ("Received by" in the add-event form, "received by …" in the timeline); documents get `kind` (`general` | `pod`), a pod file can be attached with the delivery or later from the Documents tab (delivered shipments only); the public tracking page shows only "Proof of delivery recorded". Postman "Add event - delivered" sends a recipient. Applied to Supabase.
- 2026-12-21 — [feat] Insights (A-09): `GET /api/insights` and the `/insights` page (on-time %, weekly delay rate, transit time by lane, time at hubs); `docs/sql/insights.md` with 10k-row plans; `explainQueries.js` covers it. Postman 50 requests.
- 2026-12-21 — [fix] Import page file input used non-existent CSS classes; shared `Panel` component; chart date labels no longer overlap on long series.
- 2026-12-21 — [feat] Browser tests (A-07): `@playwright/test` 1.66.1 (owner-approved dev dependency), `npm run test:e2e` with 3 flows (shipment lifecycle + dashboard + public tracking, viewer access, session expiry), `backend/scripts/e2eReset.js`, CI job `e2e`. Vite proxy target can be set with `API_PROXY_TARGET`.
- 2026-12-21 — [deviation] A-07 runs the API and Vite directly instead of the Docker Compose stack (Docker deferred); session expiry is simulated with an invalid token.
- 2026-12-21 — [decision] Owner approved Tier B items A-09, A-11, A-12 and the `@playwright/test` dependency for this build session.
- 2026-12-21 — [feat] CSV bulk import (A-06): `POST /api/shipments/import?dryRun=true|false` and the `/shipments/import` page (template, dry-run preview with errors marked, error report, all-or-nothing import, one audit entry per file). Backend 380 / frontend 188 tests. Postman 48 requests.
- 2026-12-21 — [deviation] A-06: no `csv-parse` dependency (small RFC 4180 reader in `backend/src/utils/csv.js`); dry run also returns `rows` for the preview; `dryRun` defaults to `true`; responses wrapped in `data`; multer upload code moved to `backend/src/middleware/uploadFile.js` and shared with documents.
- 2026-12-21 — [fix] Links styled as buttons (`a.button`) are no longer underlined.
- 2026-12-21 — [feat] Public tracking page (A-05): migration 010 gives every shipment a random 10-character tracking code; `GET /api/public/track/:code` (no sign-in, public fields only, 30/min/IP, no-store, noindex); standalone `/t/:code` page with status, route map and timeline; "Copy tracking link" for operators/admins. Backend 355 / frontend 179 tests. Postman 46 requests. Supabase at 011.
- 2026-12-21 — [fix] Migration 011: Supabase API roles could execute functions in `public` (Supabase grants EXECUTE directly, so 010's REVOKE FROM PUBLIC was not enough); rights revoked, also for future functions. Verified on Supabase.
- 2026-12-21 — [deviation] A-05: tracking codes are generated in the database (`gen_random_uuid()` bytes, cryptographic) instead of Node's `crypto.randomBytes`, so every insert path gets one; the public response adds `places` (hub coordinates) for the route map.
- 2026-12-21 — [feat] Audit log (A-02): migration 009; every user, shipment, event and document change and every failed sign-in writes one entry in the same transaction (no passwords, typed sign-in values or storage keys); admin-only `GET /api/audit-logs` and an Activity page with before/after details; "Change history" link on the shipment panel for admins. Applied to Supabase. Backend 345 / frontend 171 tests. Postman 44 requests.
- 2026-12-21 — [deviation] A-02: events and documents are logged with `entity_type = 'shipment'` (not `event`) so one filter shows a shipment's whole history; extra actions `user.update`, `user.reactivate`, `document.upload`, `document.delete`; `actor_id` ON DELETE SET NULL.
- 2026-12-21 — [chore] Supabase migrated to 008 (006 documents, 007 shipment version, 008 idempotency keys), owner delegated the decision. Checked: RLS on all 7 tables, 0 grants to `anon`/`authenticated`, `anon` refused on both new tables; read-only API smoke test against Supabase all as expected.
- 2026-12-21 — [feat] Idempotency keys (A-04): migration 008; optional `Idempotency-Key` header on create shipment and add event, so a retry or double submit saves once (repeat → stored answer, other body → 422). The forms send one key per open form. Keys expire after 24 h. Backend 321 / frontend 158 tests. Postman 41 requests.
- 2026-12-21 — [deviation] A-04 table differs slightly from the ADVANCED_TRACK sketch: response columns NOT NULL, ON DELETE CASCADE with the user, extra index for clean-up (ARCHITECTURE §5). The A-03 `If-Match` header was not built (body `version` only).
- 2026-12-21 — [feat] Optimistic concurrency (A-03): migration 007 adds `shipments.version`; edits must send the version they started from, and an out-of-date edit gets 409 `STALE_VERSION` with the latest shipment instead of overwriting someone else's change. Adding an event also raises the version. The edit form keeps the user's own changes, shows the latest values for the rest and names what changed. Backend 308 / frontend 155 tests. Postman edit requests now send `version` (40 requests).
- 2026-12-21 — [feat] Documents tab on the shipment panel (T6.8, E-04, frontend part): list with size, uploader and date; *Upload file* for operators and admins (PDF/JPEG/PNG up to 5 MB checked in the browser, disabled at 20); download through a fresh 5-minute signed link; delete with a confirm dialog. API client now sends FormData bodies for uploads. Frontend tests 150 passed. T6.8 → IMPLEMENTED.
- 2026-12-21 — [feat] Shipment documents API (T6.8, E-04, backend part): migration 006, local disk storage behind a storage module, list/upload/download-link/delete endpoints and a signed 5-minute download route (owner decision: no S3 until hosting). Upload checks type + magic bytes, 5 MB, 20 per shipment. New dependency `multer` (approved list). Backend tests 297 passed.
- 2026-12-21 — [decision] Document downloads with local storage use a signed 5-minute link to the API, mirroring S3 presigned URLs, so only the storage code changes when S3 arrives (owner).
- 2026-12-21 — [feat] Supabase production database set up (D-18): migrations 001–005 applied, hubs + first admin seeded (no demo data). New migration `005_lock_down_api_roles` (row-level security on all tables; Supabase `anon`/`authenticated` rights revoked) — up/down/up checked locally, 243 tests pass with RLS on; on Supabase both API roles get "permission denied". `backend/certs/` git-ignored. API smoke test against Supabase passed (login, hubs, shipments, dashboard, users, CSV export). ARCHITECTURE §5 (documents migration renumbered to 006), §8, §11 updated.
- 2026-12-21 — [feat] CSV export (T7.4, E-05): admin-only `GET /api/shipments/export.csv` with the list filters and sort, streamed in batches from a database cursor, CSV-injection safe; *Export CSV* button on the Shipments list for admins. Error handler closes the connection when a streamed response fails midway. Backend 243 / frontend 133 tests.
- 2026-12-21 — [test] API test audit (T2.15): endpoint × status-code table in `docs/test-reports/api-test-matrix.md`; added 400 tests for non-numeric ids on shipment edit, add event and user update. Backend tests 218 passed.
- 2026-12-21 — [chore] Prettier (T5.2): shared `.prettierrc.json`, `npm run format` / `format:check` in backend and frontend, format check in CI; all files reformatted in one formatting-only commit.
- 2026-12-21 — [decision] Owner approved `prettier` as a dev dependency (added to ARCHITECTURE §1).
- 2026-12-21 — [chore] Dependency checks (T5.6): report-only `npm audit` step in both CI jobs; `.github/dependabot.yml` for weekly npm (backend, frontend) and GitHub Actions updates. Not yet active on GitHub.
- 2026-12-21 — [chore] CI workflow (T5.3): `.github/workflows/ci.yml` runs backend lint, migrations and tests with coverage gate against a throwaway PostgreSQL 16 service, and frontend lint, tests and build, on every PR and push to `main`. Docker image build left out while Docker is deferred. Not yet run on GitHub.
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
| 2026-12-21 | Phase order | Hosting (Docker T4.x, AWS/EC2 T6.x, deploy/ops T7.1–T7.3) moved to the **end**; focus on app features first. | Owner |
| 2026-12-21 | DB password | Supabase database password stays as is (accepted risk). | Owner |
| 2026-12-21 | D-18 setup | Supabase project in **Tokyo (ap-northeast-1)**, PostgreSQL 17 (Mumbai was not offered as a choice); EC2 to go in the same region. Lock-down: Data API off, SSL enforced, migration 005 (RLS + revoke API-role grants). Owner chose to keep the current database password for now. | Owner |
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
