# ShipTrack — Development Roadmap

Eight phases, one per internship week (Nov 17 → mid-Jan 2027 per the Internship Plan; adjust dates if the start slipped). Each phase ends with a **stable, testable app** and the Friday submission (PR link + weekly report).

**Rules for every phase**
- Work in tasks: one feature branch + one PR per task; never commit to `main`.
- Finish the phase's **P0** items and their acceptance criteria first; P1/P2 only afterwards.
- A phase is complete only when its Definition of Done is verified and `CHANGELOG.md` is updated.
- Specs referenced as `IMPL §` = `IMPLEMENTATION.md`, `ARCH §` = `ARCHITECTURE.md`.

```
Phase 0 (W1) Foundations ──▶ Phase 1 (W2) React UI ──▶ Phase 2 (W3) API + DB ──▶ Phase 3 (W4) Auth + integration
        ──▶ Phase 4 (W5) Docker + Nginx ──▶ Phase 5 (W6) Tests + CI/CD ──▶ Phase 6 (W7) AWS ──▶ Phase 7 (W8) Ops + demo
```

---

## Phase 0 — Foundations (Week 1)  *Friday: repo with CLI script and mini REST API*

**Objectives:** working dev environment, Git workflow, Node + REST basics, and a backend skeleton that survives into the final product.
**Features:** none from the product yet (groundwork for F-03/F-04/F-09).
**Dependencies:** owner approval of the docs; answers to open decisions D-01…D-03, D-12, Node version.
**Work:**
1. Install Node LTS, Git, VS Code, Postman; create repo `shiptrack` with README, `.gitignore` (`.env`, `node_modules`, `dist`, coverage), `.nvmrc`.
2. Commit the project docs (`CHANGELOG.md`, `docs/*`, `docs/design/ShipTrack_UI_mockup.html`).
3. Git practice: branch, commit, PR, resolve one merge conflict, one rebase.
4. Linux basics (WSL/Ubuntu): permissions, grep, curl, ssh, processes — short notes in `docs/weekly/week-1.md`.
5. `scripts/status-counts.js`: reads `data/shipments.sample.csv` (columns `shipment_no,origin,destination,consignee,weight_kg,status`, ~30 rows incl. all 5 statuses), prints count per status; handles missing file and malformed rows with clear messages.
6. `backend/` skeleton per ARCH §3/§4: `app.js`, `server.js`, `config/env.js`, `errorHandler`, `notFound`, `asyncHandler`, pino logger.
7. Mini REST API with **final paths and shapes**: `GET /api/shipments`, `POST /api/shipments`, `GET /api/shipments/:id` (with events), `GET /api/health`, backed by an in-memory store pre-loaded with ≈30 sample shipments incl. events (same data as the CSV). Response envelope and error format exactly as ARCH §6.1; Zod validation (rules from IMPL F-04); final JSON field names (`shipmentNo`, `weightKg`, …). Start `docs/openapi.yaml` (A-01 if approved).
**Expected files:** `README.md`, `scripts/status-counts.js`, `data/shipments.sample.csv`, `backend/src/**` (subset), `backend/tests/shipments.test.js` (first Jest+Supertest tests), Postman collection v0.
**Testing:** Jest + Supertest for the two endpoints (happy/400); manual Postman run.
**Definition of done (Plan):** PR merged; API tested in Postman; README explains how to run; CLI script prints correct counts.

## Phase 1 — React frontend (Week 2)  *Friday: React UI with mock data*

**Objectives:** the three Week-2 pages, responsive, themed, wired through a replaceable API layer (resolves conflict C-2).
**Features:** F-03 (UI), F-05 (UI), login UI of F-01, E-06 theme; shell of F-09/F-10.
**Dependencies:** Phase 0 mini API running with final paths and sample data (resolves conflict C-2; no mock adapter).
**Work:**
1. Vite + React app; Router; token CSS (IMPL §7.3), `@fontsource` font, base styles, ThemeContext (persisted), AppShell/TopBar.
2. `src/api/*`: functions call the Week 1 API and use the final response shapes. Start the API with its pre-loaded sample store; if something the UI needs is missing, add it to the Week 1 API (and `docs/openapi.yaml`) rather than mocking in the frontend.
3. Pages: `LoginPage` (visual only this week; wired to real auth in Phase 2), `ShipmentsPage` list + filters (URL params) + detail panel route, minimal `DashboardPage` placeholder (counts from list data) so navigation is complete.
4. Components: StatusBadge, StatusStepper, DataTable (sortable), FilterBar, Pagination (client-side over mock/API data this week), Tabs, Timeline, Skeleton/Empty/Error states, Toast.
5. Loading, empty, error states for every data view; responsive at ≤900 px; keyboard + focus handling.
**Expected files:** `frontend/**` (ARCH §3).
**Testing:** Vitest + RTL for StatusBadge, FilterBar → URL, DataTable sorting; manual check at 375 px and 1280 px, light and dark; zero console errors.
**Definition of done (Plan):** all three pages work against the API, no console errors.

## Phase 2 — Backend API and database (Week 3)  *Friday: working API + Postman collection*

**Objectives:** replace in-memory data with PostgreSQL; full shipment CRUD, events, filters, pagination; SQL skills.
**Features:** F-01 core (login, JWT, `authenticate`/`authorize`), F-03 (API), F-04, F-05 (API), F-06, F-07, E-01, E-07, E-09; health DB check (F-09). Advanced candidates: A-01, A-03, A-04.
**Dependencies:** Phase 0 skeleton; Postgres available (compose `db` service now, full compose in Phase 4).
**Work:**
1. `node-pg-migrate` setup; migrations 001–004 (ARCH §5.2); `db/pool.js`, `withTransaction`.
2. Seeds: hubs + admin + demo operator and viewer (E-09). **Real auth now (resolves C-4, no stub):** `POST /api/auth/login`, `authenticate`/`authorize` middleware, `GET /api/auth/me`, role matrix applied to every route.
3. Modules `hubs`, `shipments` (repository/service/controller/routes/schema, `transitions.js`).
4. List endpoint: pagination, `q`, `status`, `from`/`to`, whitelisted sort, status lifecycle ordering.
5. Create (transactional, first event), detail with events, edit with locked-field rule, add event with row lock + transition matrix.
6. Demo seed of 10,000 shipments; `EXPLAIN (ANALYZE)` evidence in `docs/perf/`; add indexes only as needed.
7. `docs/sql/queries.sql`: **5 queries** (joins, `GROUP BY`, one window function e.g. `ROW_NUMBER()` latest event per shipment, `EXPLAIN` on one) — Plan requirement.
8. Schema diagram `docs/diagrams/schema.png|mermaid`. Postman collection documenting **every** endpoint with examples.
9. Frontend: wire the real login page and token handling (AuthContext, 401 redirect), server-side pagination/filters, create-shipment modal, edit form, add-event form.
**Testing:** Supertest for each endpoint: 200/201, 400, 404, 409 (every invalid transition in the matrix), concurrency test for event insertion; transition-matrix unit tests; test DB `shiptrack_test`.
**Definition of done (Plan):** schema diagram + working API + queries file; Postman collection complete; list < 500 ms on 10k rows.

## Phase 3 — Auth, validation, integration (Week 4)  *Friday: integrated app running locally*  — mentor mid-point review

**Objectives:** secure login and roles end to end; dashboard.
**Features:** F-01, F-02, F-08 (P0 parts, then P1), F-10, E-08, E-02, E-03, E-10 (if time).
**Dependencies:** Phases 1–2.
**Work:**
1. Users module and admin endpoints; account-level rules (self-demotion, last admin); rate limit + helmet + body limits; request logging; `last_login_at`. (Login and middleware already exist from Phase 2.)
2. Apply `authorize` per the matrix (IMPL §3) to every route.
3. `POST/GET/PATCH /api/users`; frontend Users page + modal.
4. Frontend: real login, AuthContext, token handling, 401 interceptor, `RequireAuth`/`RequireRole`, role-based UI, user menu/logout.
5. Dashboard: P0 first (status counts + 14-day deliveries chart) → then map, needs-attention, recent activity, hub load, bell.
**Testing:** Supertest: every endpoint × {no token 401, viewer 403 where applicable, allowed role 2xx}; login failure uniformity; deactivated user rejected; self-demotion rejected; Vitest for role-based rendering and auth redirect.
**Definition of done (Plan):** end-to-end flow works; unauthorised calls return 401/403; dashboard shows counts and a chart.

## Phase 4 — Docker and Nginx (Week 5)  *Friday: app via one `docker compose up`*

**Objectives:** reproducible containers and a reverse proxy.
**Features:** F-09 (health in Docker), environment-based config.
**Work:** backend and frontend Dockerfiles (multi-stage, non-root), `nginx.conf`, `docker-compose.yml` with `db` + named volume + healthchecks, entrypoint running migrations, `.dockerignore`, compose-based seed instructions, README quick-start, image sizes recorded.
**Testing:** from a fresh clone on a clean directory: create `.env` (docs/ARCHITECTURE.md §8), then `docker compose up --build` → login works; stop `db` → API becomes unhealthy; data persists after `docker compose down` (volume) and is removed by `down -v`; `docker compose ps` all healthy; `docker run … id` shows non-root.
**Definition of done (Plan):** fresh clone runs with one command; image size noted in report.

## Phase 5 — Testing and CI/CD (Week 6)  *Friday: green pipeline with test report*

**Objectives:** automated quality gate and image publishing.
**Work:** raise backend coverage to ≥60 % (fill gaps found by the report); frontend key tests; ESLint + Prettier configs enforced; `ci.yml` per ARCH §10 (lint, test, build images on PR; push to GHCR on merge to `main`); branch protection; README badge; `npm audit` step (report-only); Dependabot.
**Testing:** open a PR with a deliberately failing test to prove the gate blocks merge, then fix.
**Definition of done (Plan):** pipeline green, badge in README, protection rules active.

## Phase 6 — Cloud on AWS (Week 7)  *Friday: app live on a public URL*

**Objectives:** deploy securely.
**Features:** E-04 documents (P2, only if the deployment is already working), HTTPS per D-06.
**Work (in order):** account safety (MFA, IAM user, USD 5 alarm) → custom VPC, subnets, SGs → RDS (private) → EC2 + Elastic IP + Docker + `docker-compose.prod.yml` → S3 bucket + instance role → hostname/DNS + Nginx + Let's Encrypt + HSTS → deploy → architecture diagram (`docs/diagrams/architecture.png`) → smoke tests → E-04 if time.
**Testing:** smoke checklist in ARCH §11; external port scan shows only 80/443; RDS unreachable publicly; login + create + event flow on the public URL.
**Definition of done (Plan):** public URL works; database not publicly reachable.

## Phase 7 — Operations, hardening, final demo (Week 8)  *Friday: final report, README, demo*  — final mentor review

**Work:** auto-deploy job (SSM) after green `main`; CloudWatch log group + CPU alarm + 5xx alarm; daily DB backup script + restore test; stretch (any one): E-05 CSV export, Terraform for EC2/SG, Metabase; finish README (setup, env vars, API list, architecture diagram); final report (architecture, decisions, issues, learnings); rehearse the 15-minute demo (script in `docs/demo-script.md`: login → create → event → dashboard → CI run → AWS console → logs/alarm).
**Definition of done (Plan):** demo given; all code, docs and diagrams in the repo; all Brief user stories verified on the public URL.

---

## Advanced track

Production-grade extras live in `ADVANCED_TRACK.md` (A-01…A-17) with a suggested weekly slot. Rule: only after the week's graded acceptance criteria are green; one PR per item; needs mentor approval (D-17).

## Risk register

| Risk | Mitigation |
|---|---|
| Scope creep from the mockup (map, documents, bell) | P0 first each week; enhancements tracked as P1/P2; mentor confirmation D-16 |
| Week 7 AWS issues (free-tier, SG mistakes, domain/HTTPS) | Start AWS account safety in Week 5; decide D-06 by Week 5; keep EC2+Compose (simplest) |
| Understanding gap ("answers in review" = 20 %) | Owner reads every PR; PR template includes "How it works" and "What I'd explain in review" |
| Tests squeezed into Week 6 | Write tests with features from Phase 2 (C-8) |
| Weekly deadline slip | Friday 5 PM deadline; Thursday = integration/cleanup day, no new features |
