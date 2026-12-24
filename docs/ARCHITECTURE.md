# ShipTrack — Technical Architecture Reference

Companion to `IMPLEMENTATION.md`. Labels `[ORIGINAL]`, `[ENHANCEMENT]`, `[RECOMMENDATION]` and decision IDs (`D-xx`) are defined there. If code and this document disagree, **stop and report it**; do not silently pick one.

---

## 1. Technology stack

| Layer | Choice | Source |
|---|---|---|
| Runtime | Node.js — Active LTS, version pinned in `.nvmrc` and Dockerfiles (owner supplies exact version) | ORIGINAL (LTS) |
| Frontend | React + Vite, React Router, plain CSS with tokens, Vitest + React Testing Library | ORIGINAL + RECOMMENDATION |
| Backend | Express, `pg`, `node-pg-migrate`, Zod, `jsonwebtoken`, `bcryptjs`, `helmet`, `express-rate-limit`, `pino` + `pino-http`, `dotenv` | ORIGINAL + RECOMMENDATION |
| Database | PostgreSQL 16 — local for development/tests; **Supabase-hosted in production (D-18)**, used as a plain database | ORIGINAL (PostgreSQL) |
| Testing | Jest + Supertest (backend); Playwright `@playwright/test` (browser tests, dev only, pinned 1.66.1; approved by owner 2026-12-21, A-07) | ORIGINAL + owner approval |
| Code style (dev only) | ESLint, Prettier (approved by owner 2026-12-21, T5.2) | ORIGINAL (Plan W6) + owner approval |
| API docs (dev only) | `swagger-ui-express` 5.0.1 (devDependency, loaded only outside production; serves `docs/openapi.yaml` at `/api/docs`) — approved by owner 2026-12-21, A-01. CI lints the contract with `npx @redocly/cli@2.98.0` (not a project dependency) | ADVANCED A-01 + owner approval |
| Containers | Docker (multi-stage, non-root), docker-compose | ORIGINAL |
| Proxy | Nginx | ORIGINAL |
| CI/CD | GitHub Actions, GHCR (or Docker Hub) | ORIGINAL |
| Cloud | AWS: EC2, S3, IAM, CloudWatch, SSM (database on Supabase instead of RDS, D-18) | ORIGINAL (RDS replaced by owner decision D-18) |
| Metrics | `prom-client` 15.1.3 (`GET /metrics`, Prometheus text format) — approved by owner 2026-12-21, A-08. Load tests use k6 (a separate program on the tester's machine, not a project dependency) | ADVANCED A-08 + owner approval |
| Phase-gated extras | `multer` + `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (E-04) | RECOMMENDATION |

**Approved dependency list = the table above.** Anything else needs owner approval. Pin exact versions via `package-lock.json`; use `npm ci` in CI/Docker.

## 2. System context

```
                      ┌──────────────── AWS (ap-south-1 recommended) ────────────────┐
Browser ──HTTP(S)──▶  │  EC2 (Docker Compose)                                        │
                      │   ┌────────┐   /            ┌───────────────┐                │
                      │   │ Nginx  │──static───────▶│ React build   │                │
                      │   │ :80/443│   /api         └───────────────┘                │
                      │   │        │──proxy────────▶┌───────────────┐   ┌─────────┐  │
                      │   └────────┘                │ Express API   │──▶│ RDS     │  │
                      │                             │ :4000 (intern)│   │ Postgres│  │
                      │                             └──────┬────────┘   └─────────┘  │
                      │                                    │ IAM role   ┌─────────┐  │
                      │                                    └──────────▶ │ S3      │  │
                      │   container logs ──────────────────────────────▶ CloudWatch │
                      └──────────────────────────────────────────────────────────────┘
Local/dev: Vite dev server :5173 (proxies /api) ▶ Express :4000 ▶ Postgres (compose service)
```

Only Nginx is exposed. In production the `db` compose service is replaced by the Supabase-hosted database (D-18; the diagram's "RDS" box now means Supabase).

## 3. Repository structure

Single repo `shiptrack` `[ORIGINAL]`.

```
shiptrack/
├─ CHANGELOG.md  README.md
├─ .gitignore  .nvmrc  docker-compose.yml  docker-compose.prod.yml
├─ .github/workflows/ci.yml  (+ deploy.yml in Week 8)
├─ docs/
│  ├─ IMPLEMENTATION.md  ARCHITECTURE.md  ADVANCED_TRACK.md  ROADMAP.md  openapi.yaml
│  ├─ design/ShipTrack_UI_mockup.html     # reference only, never imported
│  ├─ diagrams/  perf/  postman/  weekly/
├─ scripts/                                # week-1 CLI + ops scripts
│  ├─ status-counts.js  backup-db.sh
├─ data/shipments.sample.csv
├─ backend/
│  ├─ package.json  Dockerfile  jest.config.js  .eslintrc / eslint.config.js
│  ├─ migrations/                          # node-pg-migrate SQL/JS files, ordered
│  ├─ seeds/                               # hubs.js, admin.js, demo.js
│  ├─ src/
│  │  ├─ server.js                         # starts HTTP server only
│  │  ├─ app.js                            # builds Express app (testable)
│  │  ├─ config/env.js                     # the ONLY place process.env is read
│  │  ├─ db/pool.js  db/transaction.js
│  │  ├─ middleware/ authenticate.js authorize.js validate.js errorHandler.js notFound.js requestId.js rateLimit.js
│  │  ├─ modules/
│  │  │  ├─ auth/       routes.js controller.js service.js schema.js
│  │  │  ├─ users/      routes.js controller.js service.js repository.js schema.js
│  │  │  ├─ hubs/       …
│  │  │  ├─ shipments/  routes.js controller.js service.js repository.js schema.js transitions.js
│  │  │  ├─ dashboard/  …
│  │  │  ├─ documents/  … (E-04)  storage/{local.js,s3.js}
│  │  │  └─ health/     routes.js
│  │  └─ utils/ AppError.js logger.js asyncHandler.js dates.js
│  └─ tests/  (mirrors src/modules; helpers/ for db + auth tokens)
└─ frontend/
   ├─ package.json  Dockerfile  nginx.conf  vite.config.js  index.html
   └─ src/
      ├─ main.jsx  App.jsx  routes.jsx
      ├─ api/        client.js auth.js shipments.js users.js dashboard.js hubs.js
      ├─ auth/       AuthContext.jsx RequireAuth.jsx RequireRole.jsx
      ├─ theme/      ThemeContext.jsx
      ├─ components/ (see IMPLEMENTATION §7.4)
      ├─ features/   shipments/ dashboard/ users/ (page components + feature-local parts)
      ├─ pages/      LoginPage NotFoundPage ForbiddenPage
      ├─ hooks/      useApi.js useDebounce.js useQueryParams.js
      ├─ styles/     tokens.css base.css components.css
      └─ utils/      format.js status.js map.js
```

Create files only when needed by the current task; do not scaffold empty modules.

## 4. Backend architecture

### 4.1 Layering (strict)
`routes → controller → service → repository → db`

| Layer | Responsibility | Must not |
|---|---|---|
| routes | HTTP path + method, attaches `authenticate`, `authorize(...)`, `validate(schema)` | contain logic |
| controller | Reads validated `req`, calls service, shapes `{data,meta}` response | query the DB |
| service | Business rules (transition matrix, permissions beyond role, orchestration, transactions) | know about `req`/`res` |
| repository | **All SQL**, parameterised, maps `snake_case` rows → `camelCase` objects | contain business rules |

### 4.2 Conventions
- File names `kebab-case` or `camelCase` consistently within backend (use `camelCase.js` as in §3). Functions `camelCase`; constants `UPPER_SNAKE`.
- Async route handlers wrapped by `asyncHandler`; throw `AppError(status, code, message, details?)` — never send error responses by hand.
- `app.js` exports the app without listening so Supertest can import it.
- Config: `config/env.js` validates env with Zod at start-up and exits with a clear message when invalid. No `process.env` elsewhere.
- Logging: `pino` JSON to stdout, `pino-http` with a request id (`X-Request-Id`, generated if absent). Redact `req.headers.authorization` and any `password` field. No `console.log` in committed code.
- DB: single `pg.Pool` (max 10). `numeric` columns are cast in SQL (`weight_kg::float8 AS "weightKg"`) so JSON gets numbers. Multi-statement writes use `withTransaction(fn)` (BEGIN/COMMIT/ROLLBACK, always releases the client).
- Dates: stored `timestamptz` (UTC); API returns ISO-8601 strings; date-only fields as `YYYY-MM-DD`.
- Graceful shutdown on `SIGTERM` (close server, end pool).

### 4.3 Authentication and authorisation
`authenticate`: parse `Authorization: Bearer`, verify JWT (HS256), load `{id,name,email,role,is_active}` from DB; reject missing/invalid/expired/inactive with `401 UNAUTHENTICATED`; attach `req.user`. `authorize('admin','operator')`: `403 FORBIDDEN` if `req.user.role` not listed. Both exist from **Phase 2** (no stub, no bypass flag); every route except `/api/health` and `/api/auth/login` is protected from the first day. Tests obtain tokens for seeded admin/operator/viewer users through a test helper.

### 4.4 Validation
One Zod schema file per module: `{ body, query, params }`; `validate(schema)` replaces `req.body/query/params` with parsed values. Use `.strict()` on bodies. Query numbers use `z.coerce`. Failures → `400 VALIDATION_ERROR` with `details:[{field, message}]` (field = dotted path, `camelCase`).

## 5. Database design

PostgreSQL 16 locally; the Supabase production project runs PostgreSQL 17 (2026-12-21, migrations unchanged). Migrations are ordered files in `backend/migrations/` (`NNN_description`), each with an `up` and a `down`. Never edit an applied migration — add a new one. Naming: tables plural snake_case; PK `id`; FKs `<entity>_id` / `created_by`; timestamps `timestamptz`.

### 5.1 Entity relationships
```
users 1 ───< shipments (created_by)
users 1 ───< shipment_events (created_by)
shipments 1 ───< shipment_events (shipment_id)
shipments 1 ───< shipment_documents (shipment_id)      -- E-04
users 1 ───< shipment_documents (uploaded_by)          -- E-04
shipments 1 ───< shipment_stops (shipment_id)          -- A-16 planned route
users 1 ───< api_keys (created_by)                     -- A-15 partner keys
api_keys 1 ───< shipment_events / audit_logs (api_key_id, nullable) -- A-15 "via which key"
users 1 ───< webhook_endpoints 1 ───< outbox 1 ───< webhook_deliveries   -- A-14 webhooks
hubs: referenced by NAME (text) from shipments.origin/destination/current_location and events.location
```
`[RECOMMENDATION D-11]` Hub names are stored as text (matches the Brief's columns) and validated against `hubs` in the service layer. Trade-off: simpler SQL and Brief-compatible, no FK integrity — acceptable because hubs are seed-only and never renamed. A rename requires a data migration.

### 5.2 Schema (reference DDL — implement as migrations)

```sql
-- 001_users
CREATE TABLE users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  email          VARCHAR(254) NOT NULL,
  password_hash  TEXT         NOT NULL,
  role           TEXT         NOT NULL CHECK (role IN ('admin','operator','viewer')),
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,          -- [ENHANCEMENT]
  last_login_at  TIMESTAMPTZ,                                  -- [ENHANCEMENT G-1]
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));   -- "email (unique)"

-- 002_hubs   [ENHANCEMENT E-01]
CREATE TABLE hubs (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       VARCHAR(80) NOT NULL UNIQUE,
  state      VARCHAR(80),
  lat        NUMERIC(8,5) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        NUMERIC(8,5) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE
);

-- 003_shipments
CREATE SEQUENCE shipment_no_seq START 1001;
CREATE TABLE shipments (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_no            VARCHAR(20) NOT NULL UNIQUE DEFAULT ('SHP-' || nextval('shipment_no_seq')),
  origin                 VARCHAR(80)  NOT NULL,
  destination            VARCHAR(80)  NOT NULL,
  consignee              VARCHAR(120) NOT NULL,
  weight_kg              NUMERIC(10,2) NOT NULL CHECK (weight_kg > 0),
  status                 TEXT NOT NULL DEFAULT 'created'
                         CHECK (status IN ('created','in_transit','out_for_delivery','delivered','delayed')),
  current_location       VARCHAR(80)  NOT NULL,                 -- [ENHANCEMENT] denormalised: location of latest event
  expected_delivery_date DATE,                                  -- [ENHANCEMENT E-07]
  created_by             BIGINT NOT NULL REFERENCES users(id),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),    -- [ENHANCEMENT]
  CHECK (origin <> destination)
);
CREATE INDEX shipments_status_idx           ON shipments (status);          -- "Index on status and created_at"
CREATE INDEX shipments_created_at_idx       ON shipments (created_at DESC);
CREATE INDEX shipments_status_created_idx   ON shipments (status, created_at DESC);
CREATE INDEX shipments_current_location_idx ON shipments (current_location) WHERE status <> 'delivered';
-- Optional if ILIKE search is slow at 10k rows (check EXPLAIN first):
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CREATE INDEX shipments_search_trgm ON shipments USING gin ((shipment_no||' '||origin||' '||destination||' '||consignee) gin_trgm_ops);

-- 004_shipment_events
CREATE TABLE shipment_events (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id  BIGINT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  status       TEXT NOT NULL CHECK (status IN ('created','in_transit','out_for_delivery','delivered','delayed')),
  location     VARCHAR(80) NOT NULL,
  remarks      VARCHAR(500),
  event_time   TIMESTAMPTZ NOT NULL,
  created_by   BIGINT NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX shipment_events_shipment_time_idx ON shipment_events (shipment_id, event_time DESC);  -- "index on shipment_id and event_time"
CREATE INDEX shipment_events_delivered_time_idx ON shipment_events (event_time) WHERE status = 'delivered'; -- dashboard chart
CREATE INDEX shipment_events_recent_idx ON shipment_events (event_time DESC);                              -- recent activity

-- 005_lock_down_api_roles   [D-18 Supabase, 2026-12-21]
-- RLS on every table (no policies: only the owner, i.e. the app, sees rows) and, where the roles
-- exist (Supabase only), REVOKE ALL on tables/sequences + default privileges from anon, authenticated.
-- Down disables RLS only; the API roles' rights are not restored. New tables need ENABLE ROW LEVEL SECURITY.

-- 006_shipment_documents   [E-04, Week 7]   (was planned as 005)
CREATE TABLE shipment_documents (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id   BIGINT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  file_name     VARCHAR(200) NOT NULL,
  content_type  VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  storage_key   VARCHAR(300) NOT NULL UNIQUE,
  uploaded_by   BIGINT NOT NULL REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX shipment_documents_shipment_idx ON shipment_documents (shipment_id);

-- 007_shipment_version   [ADVANCED_TRACK A-03, 2026-12-21]
ALTER TABLE shipments ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0);
-- +1 on every PUT and every added event; PUT must send the version it started from.

-- 008_idempotency_keys   [ADVANCED_TRACK A-04, 2026-12-21]
CREATE TABLE idempotency_keys (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key VARCHAR(80) NOT NULL,
  method_path VARCHAR(200) NOT NULL, request_hash CHAR(64) NOT NULL,      -- SHA-256 of the validated body
  response_status SMALLINT NOT NULL, response_body JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key));
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);  -- clean-up of keys older than 24 h
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;

-- 009_audit_logs   [ADVANCED_TRACK A-02, 2026-12-21]   as the A-02 sketch, plus:
--   actor_id ... ON DELETE SET NULL (tests delete users), index audit_created_idx (created_at DESC), RLS on.
-- Append-only: code only INSERTs (audit/service.record, inside the change's transaction) and SELECTs.

-- 010_tracking_code   [ADVANCED_TRACK A-05, 2026-12-21]
-- new_tracking_code(): 10 Crockford-base32 chars (no I L O U) from gen_random_uuid() bytes (cryptographic);
-- EXECUTE revoked from PUBLIC.
ALTER TABLE shipments ADD COLUMN tracking_code CHAR(10) NOT NULL DEFAULT new_tracking_code()
  CONSTRAINT shipments_tracking_code_key UNIQUE;   -- volatile default: existing rows got their own codes
-- Differs from the A-05 sketch (crypto.randomBytes in Node): generated in the database so seeds and every
-- insert path get one; same strength. A collision (1 in ~10^15 per pair) would fail that insert (500).

-- 011_lock_down_api_functions   [D-18, 2026-12-21]
-- Like 005 for functions: where anon/authenticated exist (Supabase), REVOKE ALL ON ALL FUNCTIONS + default
-- privileges. Found when 010 was applied: Supabase grants those roles EXECUTE directly. Down: no-op.
-- Differs from the A-04 sketch: response columns NOT NULL (placeholder until the answer is written in the
-- same transaction, so no one sees it half-written); ON DELETE CASCADE with the user; an index for clean-up.

-- 012_proof_of_delivery   [ADVANCED_TRACK A-12, 2026-12-21]
ALTER TABLE shipment_events ADD COLUMN recipient_name VARCHAR(120),
  ADD CONSTRAINT shipment_events_recipient_only_delivered CHECK (recipient_name IS NULL OR status = 'delivered');
ALTER TABLE shipment_documents ADD COLUMN kind TEXT NOT NULL DEFAULT 'general'
  CONSTRAINT shipment_documents_kind_check CHECK (kind IN ('general', 'pod'));
-- The API requires recipient_name on new delivered events; delivered events from before 012 (and seed data) keep NULL.

-- 013_session_hardening   [ADVANCED_TRACK A-11, 2026-12-21]
ALTER TABLE users ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0 CHECK (failed_logins >= 0),
                  ADD COLUMN locked_until TIMESTAMPTZ;
CREATE TABLE refresh_tokens (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   CHAR(64)    NOT NULL UNIQUE,          -- SHA-256 hex; the token itself is never stored
  expires_at   TIMESTAMPTZ NOT NULL,                  -- 7 days after it was issued
  revoked_at   TIMESTAMPTZ,                           -- used (rotated), signed out, or chain revoked
  replaced_by  BIGINT      REFERENCES refresh_tokens(id) ON DELETE SET NULL,  -- the token issued in its place
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
-- The "family" of the spec is the replaced_by chain: a recursive CTE from a reused token revokes what follows it.

-- 014_planned_routes   [ADVANCED_TRACK A-16, 2026-12-21]
CREATE TABLE shipment_stops (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id     BIGINT      NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  seq             SMALLINT    NOT NULL CHECK (seq >= 1),   -- 1 = origin, last = destination (API rule)
  hub             VARCHAR(80) NOT NULL,                     -- hub name, like origin/destination (D-11)
  planned_arrival TIMESTAMPTZ NOT NULL,
  UNIQUE (shipment_id, seq)
);
ALTER TABLE shipment_stops ENABLE ROW LEVEL SECURITY;
-- Progress, predicted arrival and "at risk" are calculated on read from stops + events, never stored.

-- 016_webhooks   [ADVANCED_TRACK A-14, 2026-12-21] (RLS enabled on all three, like 005)
CREATE TABLE webhook_endpoints (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  url         VARCHAR(500) NOT NULL CHECK (url LIKE 'https://%'),
  -- Kept readable: it signs every delivery (HMAC). Shown to the admin once, when created.
  secret      VARCHAR(100) NOT NULL,
  events      TEXT[]       NOT NULL CHECK (cardinality(events) > 0),
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by  BIGINT       NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- One row per (event, endpoint): each endpoint succeeds, retries and gives up on its own.
-- The row id is the delivery id the receiver sees (X-ShipTrack-Delivery-Id), the same on every retry.
CREATE TABLE outbox (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint_id      BIGINT      NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_type       VARCHAR(50) NOT NULL,
  payload          JSONB       NOT NULL,
  status           TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'dead')),
  attempts         INTEGER     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error       TEXT,
  delivered_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The worker's query: due pending rows, oldest first.
CREATE INDEX outbox_due_idx ON outbox (next_attempt_at) WHERE status = 'pending';
-- The admin's deliveries list per endpoint, newest first.
CREATE INDEX outbox_endpoint_idx ON outbox (endpoint_id, created_at DESC);

-- Every HTTP attempt, for the admin to see what the receiver answered.
CREATE TABLE webhook_deliveries (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outbox_id    BIGINT      NOT NULL REFERENCES outbox(id) ON DELETE CASCADE,
  attempt      INTEGER     NOT NULL CHECK (attempt >= 1),
  status_code  INTEGER,                -- null when no HTTP answer (timeout, refused address, TLS error)
  error        TEXT,                   -- null on success
  duration_ms  INTEGER     NOT NULL CHECK (duration_ms >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX webhook_deliveries_outbox_idx ON webhook_deliveries (outbox_id);
-- An outbox row is written by realtime/publisher.js in the transaction of the change (transactional outbox).

-- 015_api_keys   [ADVANCED_TRACK A-15, 2026-12-21]
CREATE TABLE api_keys (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         VARCHAR(80) NOT NULL,
  prefix       CHAR(8)     NOT NULL UNIQUE,     -- visible part of stk_<prefix>_<secret>
  key_hash     CHAR(64)    NOT NULL UNIQUE,     -- SHA-256 hex of the whole key; the key is never stored
  scopes       TEXT[]      NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['shipments:read','events:write']::TEXT[]),
  created_by   BIGINT      NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,                      -- written at most once a minute
  revoked_at   TIMESTAMPTZ                       -- revoked, never deleted
);
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipment_events ADD COLUMN api_key_id BIGINT REFERENCES api_keys(id) ON DELETE SET NULL;
ALTER TABLE audit_logs ADD COLUMN api_key_id BIGINT REFERENCES api_keys(id) ON DELETE SET NULL;
```

Invariants (enforced in the service layer, tested):
1. `shipments.status` and `current_location` always equal the latest event's `status` and `location`.
2. Every shipment has ≥1 event; the first has `status='created'`.
3. `shipment_events` rows are never updated or deleted by the app (append-only).
4. Users are never hard-deleted (deactivate instead) because events/shipments reference them.

### 5.3 Brief ↔ schema traceability
`users` (id, name, email unique, password_hash, role, created_at) ✔ + `is_active`, `last_login_at`. `shipments` (id, shipment_no unique, origin, destination, consignee, weight_kg, status, created_by FK, created_at; index status & created_at) ✔ + `current_location`, `expected_delivery_date`, `updated_at`. `shipment_events` (id, shipment_id FK, status, location, remarks, event_time, created_by FK; index shipment_id & event_time) ✔ unchanged.

### 5.4 Hub seed (from the mockup's `CITY` constant — `name, lat, lng`)
Bengaluru 12.97 77.59 · Hyderabad 17.38 78.48 · Nagpur 21.15 79.09 · Jaipur 26.91 75.79 · Mumbai 19.08 72.88 · Vadodara 22.31 73.18 · Delhi 28.61 77.21 · Chennai 13.08 80.27 · Vijayawada 16.51 80.65 · Bhubaneswar 20.30 85.82 · Kolkata 22.57 88.36 · Pune 18.52 73.86 · Nashik 20.00 73.79 · Surat 21.17 72.83 · Ahmedabad 23.02 72.57 · Agra 27.18 78.01 · Lucknow 26.85 80.95 · Nellore 14.44 79.99 · Kochi 9.93 76.27 · Coimbatore 11.02 76.96 · Udaipur 24.59 73.71 · Siliguri 26.72 88.43 · Guwahati 26.14 91.74 · Mandya 12.52 76.90 · Mysuru 12.30 76.64.
Major hubs always labelled on the map: Delhi, Mumbai, Kolkata, Chennai, Bengaluru, Hyderabad. Seeding is idempotent (`ON CONFLICT (name) DO NOTHING`).

### 5.5 Performance
Target: `GET /api/shipments` (default filters) < 500 ms with 10,000 shipments. Procedure: `npm run db:seed:demo -- --count=10000`, run the list query with `EXPLAIN (ANALYZE, BUFFERS)`, save output to `docs/perf/list-explain.md`; add `pg_trgm` only if the search query shows a sequential scan above budget. Count query and page query share the same `WHERE`.

## 6. API specification

### 6.1 Conventions
- Base path `/api`; JSON only (`Content-Type: application/json`) except uploads/CSV.
- JSON keys `camelCase`. IDs are numbers. Timestamps ISO-8601 UTC.
- Success single: `{ "data": { … } }`. List: `{ "data": [ … ], "meta": { "page": 1, "pageSize": 20, "total": 134, "totalPages": 7 } }`. `201` for creates. No bare arrays.
- Error (all failures, including 404 for unknown routes and 500):
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Weight must be a positive number",
             "details": [ { "field": "weightKg", "message": "Weight must be a positive number" } ],
             "requestId": "b6c1…" } }
```
`409 STALE_VERSION` also carries `"current": <Shipment>`, the latest saved version (A-03).
| HTTP | `code` |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT`, `INVALID_STATUS_TRANSITION`, `LOCKED_FIELD`, `STALE_VERSION` |
| 422 | `IDEMPOTENCY_KEY_REUSED` (A-04) |
| 423 | `ACCOUNT_LOCKED` (A-11: 5 failed sign-ins in a row, 15 minutes) |
| 413 | `PAYLOAD_TOO_LARGE` (JSON body over 100 kb, or an uploaded document over 5 MB) |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |
| 503 | `SERVICE_UNAVAILABLE` |
- Status values in JSON: `created`, `in_transit`, `out_for_delivery`, `delivered`, `delayed`. UI labels: Created, In transit, Out for delivery, Delivered, Delayed.

### 6.2 Endpoint table
| Method & path | Purpose | Access | Source | Week |
|---|---|---|---|---|
| `GET /api/health` | Liveness + DB check | Public | ORIGINAL | 1/5 |
| `GET /api/docs/` | Swagger UI for `docs/openapi.yaml` (+ `GET /api/docs/openapi.yaml`, the file itself). Not mounted when `NODE_ENV=production` | Public (dev/test only) | ADVANCED A-01 | — |
| `GET /metrics` | Prometheus metrics: `http_request_duration_seconds{method,route,status}` (route pattern, `unmatched` for 404s; live streams excluded), `http_requests_in_flight`, `db_pool_connections{state}`, `live_streams_open`, `shipments_created_total{source=single\|import}`, `events_added_total{status}` (counted after commit, not for idempotent replays), default `process_*`/`nodejs_*`. Outside `/api`, so Nginx never proxies it; answers only when the **socket** address is loopback or private (10/8, 172.16/12, 192.168/16, fc00::/7), otherwise the normal 404. Not in the OpenAPI contract (not part of the `/api` surface) | Internal (localhost / compose network) | ADVANCED A-08 | — |
| `POST /api/auth/login` | Return JWT | Public | ORIGINAL | 4 |
| `POST /api/auth/refresh` | Swap the refresh cookie for a new access token + cookie (rotation; reuse revokes the chain) | Public (cookie) | ADVANCED A-11 | — |
| `POST /api/auth/logout` | Revoke the refresh token, clear the cookie → 204 | Public (cookie) | ADVANCED A-11 | — |
| `POST /api/auth/change-password` | `{ currentPassword, newPassword }` → 204; other sessions signed out | All | ADVANCED A-11 | — |
| `GET /api/auth/me` | Current user | All | ENH (G-3) | 4 |
| `GET /api/users` | List users | Admin | ENH (G-2) | 4 |
| `POST /api/users` | Create user | Admin | ORIGINAL | 4 |
| `PATCH /api/users/:id` | Change role/active/name | Admin | ENH | 4 |
| `POST /api/shipments/import?dryRun=true\|false` | CSV bulk import (multipart `file`, ≤ 1 MB, ≤ 1,000 rows); dry run saves nothing | Admin, Operator | ADVANCED A-06 | — |
| `GET /api/public/track/:code` | Public tracking view (no sign-in; 30/min/IP) | Public | ADVANCED A-05 | — |
| `GET /api/audit-logs` | Audit log (filters: entityType, entityId, actorId, action, from, to, page) | Admin | ADVANCED A-02 | — |
| `GET /api/hubs` | Hub list with coordinates | All | ENH | 3 |
| `GET /api/shipments` | List: pagination, search, status, date filters | All | ORIGINAL | 1→3 |
| `POST /api/shipments` | Create | Admin, Operator | ORIGINAL | 1→3 |
| `GET /api/shipments/:id` | Shipment + timeline | All | ORIGINAL | 3 |
| `PUT /api/shipments/:id` | Update details | Admin, Operator | ORIGINAL | 3 |
| `POST /api/shipments/:id/events` | Add event + update status | Admin, Operator | ORIGINAL | 3 |
| `PUT /api/shipments/:id/route` | Save the planned route (whole list of stops); returns the shipment detail | Admin, Operator | ADVANCED A-16 | — |
| `DELETE /api/shipments/:id/route` | Remove the planned route (204, also when none) | Admin, Operator | ADVANCED A-16 | — |
| `GET /api/api-keys` | List partner API keys (never the key or hash) | Admin | ADVANCED A-15 | — |
| `POST /api/api-keys` | Create a key `{ name, scopes }`; the full key is in this answer only (`Cache-Control: no-store`) | Admin | ADVANCED A-15 | — |
| `DELETE /api/api-keys/:id` | Revoke a key at once (204, also when already revoked) | Admin | ADVANCED A-15 | — |
| `GET /api/webhooks` | List webhook endpoints with queued/failed counts (never the secret) | Admin | ADVANCED A-14 | — |
| `POST /api/webhooks` | Add an endpoint `{ url, events }` (https, public address); the signing secret is in this answer only | Admin | ADVANCED A-14 | — |
| `PATCH /api/webhooks/:id` | Change `{ isActive?, events? }` | Admin | ADVANCED A-14 | — |
| `DELETE /api/webhooks/:id` | Delete an endpoint with its queue and history | Admin | ADVANCED A-14 | — |
| `GET /api/webhooks/:id/deliveries` | Deliveries to one endpoint, newest first (paged) | Admin | ADVANCED A-14 | — |
| `POST /api/webhooks/deliveries/:id/redeliver` | Queue a delivered or failed delivery again (409 while queued) | Admin | ADVANCED A-14 | — |
| `GET /api/partner/shipments` | Partner: list shipments (same filters/answer as the list) | `X-API-Key` with `shipments:read` | ADVANCED A-15 | — |
| `GET /api/partner/shipments/:id` | Partner: one shipment with timeline | `X-API-Key` with `shipments:read` | ADVANCED A-15 | — |
| `POST /api/partner/shipments/:id/events` | Partner: add an event (same F-07 rules, Idempotency-Key) | `X-API-Key` with `events:write` | ADVANCED A-15 | — |
| `GET /api/dashboard/summary` | Counts, deliveries/day, panels | All | ORIGINAL | 4 |
| `GET /api/dashboard/map` | Active shipments for map | All | ENH | 4 |
| `GET /api/dashboard/hub-activity` | Per hub: events today, shipments there now (map hub heat) | All | ENH (owner request 2026-12-24) | post |
| `POST /api/stream/ticket` | Single-use stream ticket, 30 s (in-memory, per API process) | All | ADVANCED A-10 | — |
| `GET /api/stream?ticket=` | `text/event-stream` of live updates (ticket is the permission) | Public (ticket) | ADVANCED A-10 | — |
| `GET /api/insights?from&to` | On-time %, lane transit times, hub dwell, weekly delay rate (docs/sql/insights.md) | All | ADVANCED A-09 | — |
| `GET /api/shipments/export.csv` | CSV of filtered list | Admin | ORIGINAL (stretch) | 8 |
| `GET /api/shipments/:id/documents` | List documents | All | ENH | 7 |
| `POST /api/shipments/:id/documents` | Upload (multipart `file`; `?kind=general\|pod`, pod only on a delivered shipment → else 409, A-12) | Admin, Operator | ENH | 7 |
| `GET /api/documents/:id/download-url` | 5-min presigned URL (local storage: signed link to the route below) | All | ENH | 7 |
| `GET /api/documents/:id/file?expires=&signature=` | File download through a signed link; **no token** (the HMAC signature is the permission; key derived from `JWT_SECRET`); 403 if invalid/expired. Local storage only (owner decision 2026-12-21) | Public (signed) | ENH | 7 |
| `DELETE /api/documents/:id` | Delete document | Admin, Operator | ENH | 7 |

Route order: declare `/export.csv` **before** `/:id`.

### 6.3 Payloads

**`POST /api/auth/login`** — body `{ "email": "a@b.com", "password": "…" }`
→ `200 { "data": { "token": "<jwt>", "expiresAt": "2026-12-17T08:00:00.000Z", "user": { "id": 1, "name": "…", "email": "…", "role": "admin" } } }`

**Live updates (A-10).** Create, edit, add event and CSV import call `pg_notify('shiptrack_events', json)` with their own transaction client (`realtime/publisher.js`): Postgres delivers it only on commit, so refused/rolled-back changes and idempotent replays announce nothing. Each API process holds one pooled connection that `LISTEN`s (started by the first stream, reconnects with back-off) and writes `event: <type>\ndata: <json>\n\n` to every open stream (`realtime/hub.js`); `: ping` every 25 s; `: connected` once listening. Payload `{ type, shipmentId, shipmentNo, status, actorId, actorName }` (import: `{ type, count, actorId, actorName }`) — `actorId` and the `shipments.imported` type are additions to the A-10 list (own-change toasts are skipped; one event per import instead of one per row). Tickets live in process memory, which suits one API instance; several instances would need a shared ticket store. Supabase: the session pooler (port 5432) supports LISTEN; the transaction pooler (6543) would not. Nginx (when deployed) needs for `/api/stream`: `proxy_buffering off; proxy_read_timeout 1h;`. Frontend: `live/LiveUpdatesContext.jsx` (one `EventSource` per tab in `AppShell`, new ticket per reconnect, back-off 1–30 s), `useLiveReload(reload, matches)` on the dashboard, map, list, shipment panel and bell; a toast for other people's changes.

**Sessions (A-11, replaces the core D-05 approach).** The access JWT lasts 15 minutes (`JWT_EXPIRES_IN`) and the frontend keeps it in memory only. Login and refresh also set `shiptrack_refresh=<32 random bytes, base64url>; Max-Age=604800; Path=/api/auth; HttpOnly; Secure; SameSite=Lax`; only its SHA-256 hash is stored. `POST /api/auth/refresh` revokes the used token, issues a new one (`replaced_by` links them) and answers like login; an already used token → 401, the rest of its chain revoked, audit `auth.refresh_reuse`; every 401 clears the cookie. Two refreshes with the same cookie at the same moment: one wins, the other is treated as reuse (the frontend sends one at a time). Lockout: the 5th failed sign-in in a row sets `locked_until = now() + 15 min` (audit `auth.account_locked`); while locked every sign-in gets `423 ACCOUNT_LOCKED`, even with the right password; a successful sign-in resets the count. Unknown emails are never locked (401 as before). CSRF (`middleware/checkOrigin.js`): POST/PUT/PATCH/DELETE with an `Origin` whose host is not the request's `Host` → `403 FORBIDDEN`; no `Origin` (curl, Postman) → allowed; together with SameSite=Lax and JSON-only bodies. Proxies must pass the browser's `Host` (Vite `changeOrigin: false`; Nginx `proxy_set_header Host $host`).

**`GET /api/auth/me`** → `{ "data": { "id", "name", "email", "role" } }`

**User object** → `{ "id", "name", "email", "role", "isActive", "lastLoginAt": null|iso, "createdAt" }`
**`POST /api/users`** body `{ "name", "email", "password", "role" }` → `201 { "data": <User> }`
**CSV import (A-06).** `POST /api/shipments/import?dryRun=true|false`, multipart `file`. Dry run (default) → `200 { data: { total, valid, errors: [{ row, field, message }], rows: [{ row, values }] } }`, nothing saved. `dryRun=false` → `201 { data: { created, shipments: [{ id, shipmentNo }] } }`, all rows in one transaction (one `INSERT … SELECT FROM unnest()` for shipments and their created events); any bad row → `422 IMPORT_INVALID` with the errors in `details`. Whole-file problems (not UTF-8, wrong header, no rows, > 1,000 rows) → 400 on field `file`; > 1 MB → 413. Row numbers count the header as row 1; `field` is the CSV column name. One `shipment.import` audit entry per file (`entity_id` NULL; after = fileName, count, first/last shipment number). Optional Idempotency-Key keyed on the file's SHA-256. Differences from the A-06 sketch: no `csv-parse` dependency (a 40-line RFC 4180 reader in `utils/csv.js`); the dry run also returns `rows` for the preview; `dryRun` defaults to `true`; results are wrapped in `data` like every other endpoint.

**Public tracking (A-05).** `GET /api/public/track/:code` → `{ "data": { shipmentNo, status, origin, destination, expectedDeliveryDate, proofOfDelivery, events: [{ status, location, eventTime }], places: [{ name, lat, lng }] } }`. The SQL selects only these fields. Code normalised (upper case, O→0, I/L→1); unknown or malformed → the same `404 NOT_FOUND`. `Cache-Control: no-store`, `X-Robots-Tag: noindex` on every answer; `429 RATE_LIMITED` after 30/min/IP. `places` (hub coordinates for the map) is an addition to the A-05 field list; hub positions are public reference data. The signed-in Shipment object carries `trackingCode`.

**Audit log (A-02).** Every change writes one `audit_logs` row in its own transaction (rolled back → no row): `user.create`, `user.update` (name), `user.role_change`, `user.deactivate`, `user.reactivate`, `auth.login_failed` (reason only; typed email/password never stored), `shipment.create`, `shipment.update` (changed fields + version), `event.add`, `document.upload`, `document.delete`. Events and documents use `entity_type = 'shipment'` so one filter shows a shipment's story (the A-02 sketch listed `event` as a type). Keys matching password/hash/token/secret/storageKey are stripped. An idempotent replay writes nothing. `GET /api/audit-logs` → list of `{ id, action, entityType, entityId, actor: {id,name}|null, before, after, requestId, ip, createdAt }` + `meta`, newest first.

**`PATCH /api/users/:id`** body: any of `{ "name", "role", "isActive" }` (strict, ≥1 key). Rules: cannot change own `role`/`isActive`; cannot leave zero active admins → `409 CONFLICT`.

**Hub object** → `{ "id", "name", "state", "lat": 12.97, "lng": 77.59 }` (`is_active=true` only)

**Shipment object**
```json
{ "id": 42, "shipmentNo": "SHP-1042", "origin": "Bengaluru", "destination": "Jaipur",
  "consignee": "Rajesh Textiles", "weightKg": 420, "status": "in_transit",
  "currentLocation": "Hyderabad", "expectedDeliveryDate": "2026-12-12",
  "createdBy": { "id": 1, "name": "Moulik Gupta" },
  "createdAt": "…", "updatedAt": "…", "version": 3 }
```
**Event object** → `{ "id", "status", "location", "remarks": null|string, "recipientName": null|string, "eventTime", "createdBy": { "id", "name" } }`

**Partner API keys (A-15).** Keys look like `stk_<prefix>_<secret>`: 8 hex characters stored in clear (lookup and display), then 32 random bytes (base64url). Only SHA-256 of the whole key is stored (a fast hash is enough for a 256-bit random secret) and compared in constant time. `/api/partner/*` accepts **only** `X-API-Key` (every other route still needs a person's JWT, and a JWT does not open partner routes): missing/malformed/unknown/revoked key or deactivated creator → one 401 `Invalid or revoked API key`; missing scope → 403; then a 60-requests-per-minute limit per key (429). The request runs as the key's creator (`req.user`) with `apiKeyId`, so the normal controllers and F-07 rules apply unchanged; `shipment_events.api_key_id`, `audit_logs.api_key_id` and the live event's `apiKeyId` record which key acted. Admin actions `api_key.create` / `api_key.revoke` (entity type `api_key`) never contain the key or hash.

**Webhooks (A-14).** Every change that publishes a live event (A-10: `shipment.created`, `shipment.updated`, `event.added`, `shipments.imported`) also inserts one `outbox` row per active endpoint that wants that event, with the same transaction client, so a webhook exists if and only if the change committed. A worker in the API process (`webhooks/worker.js`, started by `server.js`, every 5 s) claims up to 10 due rows with `FOR UPDATE SKIP LOCKED` and pushes their `next_attempt_at` forward by a 20 s lease in the same statement, so several API containers never send the same row at once. It POSTs `{ id, type, createdAt, data }` with `X-ShipTrack-Event`, `X-ShipTrack-Delivery-Id` (the outbox id, the same on every retry, so receivers can drop duplicates) and `X-ShipTrack-Signature: sha256=<HMAC-SHA256(secret, body)>`. 2xx within 5 s = delivered; anything else is logged in `webhook_deliveries` and retried after 30 s, 1, 2 … 32 min; after 8 attempts the row is `dead` and an admin can redeliver it. **SSRF:** https only, no credentials in the URL, IP literals and `localhost` refused when the endpoint is created; at send time the host name is resolved and the connection refused if *any* address is private, loopback, link-local (incl. 169.254.169.254), CGNAT or multicast, and the socket connects to the address that was checked (custom `lookup`), so DNS rebinding cannot slip through. Redirects are never followed and only 4 KB of the answer is read. Delivery is at least once: a crash after sending but before recording sends it again.

**Planned routes (A-16).** `PUT /api/shipments/:id/route` body `{ stops: [{ hub, plannedArrival }] }`: 2–12 stops, first = origin, last = destination, active hubs, no hub twice, planned arrivals strictly increasing (ISO with offset). Replaces the whole plan under the shipment row lock (last save wins); delivered → 409 `CONFLICT` (also for DELETE). A new origin or destination (`PUT /api/shipments/:id`) removes the plan. The shipment detail (`GET /api/shipments/:id`, and the PUT answers) carries `route: null | { stops: [{ seq, hub, plannedArrival, actualArrival, reached }], currentStop, predictedArrival, lateMinutes, atRisk }`: events (oldest first) move the shipment to the next matching planned hub further along (skipped stops count as passed, events off the plan are ignored); lateness = how late the last reached stop was reached, or how far past an overdue next stop it is now; predicted arrival = planned destination arrival + lateness (delivered: the real time); `atRisk` = not delivered, has an ETA, and the predicted day in `APP_TIMEZONE` is after it. Audit actions `shipment.route_plan` / `shipment.route_clear` (before/after = the stops); a live `shipment.updated` goes out. **At risk outside the detail:** `routePlan/atRisk.js` runs the same rule over every open shipment that has a plan and an ETA (one query with the stops and events aggregated per shipment) and feeds the list `atRisk` flag and `?atRisk=true` filter, the CSV export filter, the dashboard `atRisk` block and the map `atRisk` flag. Cost grows with the number of planned open shipments; storing a flag on each event would be the next step if plans become common.

**Proof of delivery (A-12).** `POST /api/shipments/:id/events` with `status: "delivered"` requires `recipientName` (trimmed, 2–120); any other status with `recipientName` → 400. It is stored on the event, shown in the timeline and kept in the `event.add` audit entry. A document uploaded with `?kind=pod` is proof of delivery (photo or signature); every Document object carries `kind` (`general` | `pod`). The public view only gets `proofOfDelivery: true|false` (recipient name present on an event, or a `pod` document) — never the name or the files.

**`GET /api/shipments`** query: `page=1` `pageSize=20` `q` `status` `from=YYYY-MM-DD` `to=YYYY-MM-DD` `sortBy=createdAt|shipmentNo|origin|consignee|weightKg|status|expectedDeliveryDate` `sortDir=asc|desc` `atRisk=true|false` (A-16). → list of Shipment objects, each with `atRisk` (boolean), + `meta`. The export (`/export.csv`) takes the same filters.
Whitelist map in code, e.g. `{ createdAt: 's.created_at', status: statusOrderExpr, … }` — never interpolate raw query values into SQL.

**`POST /api/shipments`** body `{ "origin", "destination", "consignee", "weightKg", "expectedDeliveryDate"? }` → `201 { "data": <Shipment with events:[created] > }`

**Idempotency (A-04)** on `POST /api/shipments` and `POST /api/shipments/:id/events`: optional header `Idempotency-Key: <UUID>` (other value → 400). The key is claimed in the write's own transaction (`idempotency/service.runOnce`); a repeat with the same body returns the stored `201` answer with `Idempotency-Replayed: true` (a parallel repeat waits for the first); same key with a different body or path → `422 IDEMPOTENCY_KEY_REUSED`. Failed requests store nothing. Keys are per user, live 24 h, removed at start-up and daily. The frontend keeps one key per open form.

**`GET /api/shipments/:id`** → `{ "data": { …Shipment, "events": [ <Event> … newest first ] } }`

**`PUT /api/shipments/:id`** body same keys as create (all optional, ≥1, strict) plus required `version` (A-03: the version the edit started from). Old version → `409 STALE_VERSION` with `error.current` = latest Shipment, nothing saved (checked under the row lock, after 404). `origin`/`destination` changes when `status != 'created'` → `409 LOCKED_FIELD`. → `200 { "data": <Shipment> }` with the new version. (`If-Match` from the A-03 spec is not supported; body only.)

**`POST /api/shipments/:id/events`** body `{ "status", "location", "remarks"?, "eventTime"? }` → `201 { "data": { "event": <Event>, "shipment": <Shipment> } }`

**`GET /api/dashboard/summary`**
```json
{ "data": {
  "totals": { "total": 1284, "created": 41, "inTransit": 312, "outForDelivery": 37, "delivered": 871, "delayed": 23 },
  "deliveriesPerDay": [ { "date": "2026-11-24", "count": 41 }, … 14 items, oldest first, zero-filled ],
  "needsAttention": [ { "id", "shipmentNo", "origin", "destination", "remarks" } ],
  "atRisk": { "total": 3, "items": [ { "id", "shipmentNo", "origin", "destination", "expectedDeliveryDate", "predictedArrival", "lateMinutes" } ] },
  "recentActivity": [ { "eventId", "userName", "shipmentId", "shipmentNo", "status", "location", "eventTime" } ],
  "hubLoad": [ { "hub": "Mumbai", "activeShipments": 91 } ] } }
```
`needsAttention`: ≤5 delayed shipments, most recently updated first, `remarks` = latest event's remarks. `recentActivity`: latest 10 events. `hubLoad`: top 5. `atRisk` (A-16): open shipments whose plan predicts arrival after the ETA, ≤5 items, latest-running first; separate from `needsAttention` because the bell reads that as "delayed". Only `totals` and `deliveriesPerDay` are P0; add other keys later without breaking clients.

**`GET /api/dashboard/map`** → `{ "data": [ { "id", "shipmentNo", "origin", "destination", "status", "currentLocation", "expectedDeliveryDate", "atRisk" } ] }` (non-delivered, ≤100, most recently updated).

**`GET /api/dashboard/hub-activity`** → `{ "data": [ { "hub", "eventsToday", "shipmentsHere" } ] }`: only hubs with activity, busiest first; "today" is a calendar day in `APP_TIMEZONE`. Used by the interactive dashboard map (zoom/pan, hover and keyboard cards, status chips, gliding pins, moving dots, hub heat — owner request 2026-12-24, frontend `IndiaMap` with `interactive`; the detail and tracking maps stay static). If it fails the map is shown without heat.

**`GET /api/health`** → `200 {"status":"ok","db":"up","uptimeSeconds":123}` / `503 {"status":"degraded","db":"down"}` (not wrapped in `data`).

### 6.4 Core SQL patterns (reference)
- List: one query with `COUNT(*) OVER()` is allowed but prefer two queries (count + page) sharing a `WHERE` built from whitelisted fragments; parameters `$n` only.
- Date filter: `s.created_at >= ($from::date)::timestamp AT TIME ZONE $tz AND s.created_at < (($to::date)+1)::timestamp AT TIME ZONE $tz`.
- Deliveries/day: `SELECT (event_time AT TIME ZONE $tz)::date AS day, count(*) FROM shipment_events WHERE status='delivered' AND event_time >= … GROUP BY 1` then zero-fill in JS (or `generate_series`).
- Add event: `BEGIN; SELECT … FROM shipments WHERE id=$1 FOR UPDATE; (check transition + time); INSERT INTO shipment_events …; UPDATE shipments SET status, current_location, updated_at; COMMIT;`

## 7. Frontend architecture

### 7.1 Routing (React Router, `BrowserRouter`)
| Path | Element | Guard |
|---|---|---|
| `/login` | `LoginPage` | redirect to `/dashboard` if signed in |
| `/` | redirect → `/dashboard` | |
| `/dashboard` | `DashboardPage` | `RequireAuth` |
| `/insights` | `InsightsPage` (A-09), `?days=30\|90\|365` | `RequireAuth` |
| `/account/password` | `ChangePasswordPage` (A-11), linked from the account menu | `RequireAuth` |
| `/shipments` and `/shipments/:id` | `ShipmentsPage` (same component; panel opens when `:id` present) | `RequireAuth` |
| `/users` | `UsersPage` | `RequireAuth` + `RequireRole('admin')` |
| `/activity` | `ActivityPage` (A-02) | `RequireAuth` + `RequireRole('admin')` |
| `/partner-keys` | `ApiKeysPage` (A-15; not `/api-keys`, which the `/api` proxy rule would catch) | `RequireAuth` + `RequireRole('admin')` |
| `/webhooks` | `WebhooksPage` (A-14): endpoints, signing secret shown once, deliveries, redeliver | `RequireAuth` + `RequireRole('admin')` |
| `/t/:code` | `TrackingPage` (A-05): standalone, no top bar | none (public) |
| `/shipments/import` | `ImportPage` (A-06) | `RequireAuth` + `RequireRole(['admin','operator'])` |
| `*` | `NotFoundPage` | |
Nginx serves `index.html` for unknown non-`/api` paths (`try_files`).

### 7.2 State management (no Redux/Zustand)
- **Server data:** fetched with a small `useApi(fn, deps)` hook returning `{data, loading, error, reload}`; mutations call API functions then `reload()`/navigate.
- **URL state:** list filters, sort, page via `useSearchParams`.
- **Global context only for:** `AuthContext` (token, user, login, logout), `ThemeContext`, `ToastContext`, `HubsContext` (fetched once after login).
- **Local state** for forms and modals.

### 7.3 API client (`src/api/client.js`)
One `request(method, path, {body, query})` function: prefixes `/api`, adds `Authorization` from the access token held in the client module's memory (A-11; set only by `AuthContext`), parses JSON, converts error responses into an `ApiError {status, code, message, details}`. On `401` (except from `/auth/login|refresh|logout`) it asks `AuthContext` to renew the token once from the refresh cookie (one renewal at a time) and repeats the request; if renewal fails the session ends (navigates to `/login?next=…`, shows toast). On page load `AuthContext` calls `/auth/refresh` to restore the session. Feature files (`shipments.js` …) export plain functions (`listShipments(params)`), never `fetch` calls inside components. Dev: Vite `server.proxy['/api'] → http://localhost:4000`; same relative URLs work behind Nginx.

### 7.4 Formatting utilities
`status.js` holds the single status table `{ key, label, color, order }`. `format.js`: date/time (`Intl.DateTimeFormat`, `en-IN`), number (`Intl.NumberFormat`), weight (`420 kg`). `map.js`: projection and arc path helper (`arc(a,b)` quadratic curve, same maths as mockup).

### 7.5 Styling
Plain CSS files + CSS custom properties from `tokens.css` (IMPLEMENTATION §7.3). Class naming BEM-ish (`.card`, `.card__title`). No inline colour values in components or JS except status colours read from `status.js` and applied via CSS variable.

## 8. Environment variables

| Variable | Used by | Example / note |
|---|---|---|
| `NODE_ENV` | api | `development` \| `test` \| `production` |
| `PORT` | api | `4000` |
| `DATABASE_URL` | api | `postgres://shiptrack:CHANGE_ME@localhost:5432/shiptrack`. Supabase: the **Session pooler** string plus `?sslmode=verify-full&sslrootcert=<path to Supabase CA .crt>` — node-postgres reads the CA from these parameters (checked 2026-12-21: without the CA the connection is refused with `SELF_SIGNED_CERT_IN_CHAIN`) |
| `DATABASE_URL_TEST` | api (tests) | `postgres://shiptrack:CHANGE_ME@localhost:5432/shiptrack_test`; used instead of `DATABASE_URL` when `NODE_ENV=test`; the database name must end in `_test` or config refuses to load (owner decision 2026-12-17) |
| `DATABASE_SSL` | api | `false` locally, `true` for Supabase (D-18) |
| `JWT_SECRET` | api | ≥32 random chars; generate with `openssl rand -base64 48` |
| `JWT_EXPIRES_IN` | api | `15m` (access token, A-11; the refresh cookie lasts 7 days) |
| `BCRYPT_COST` | api | `12` (use `4` in tests only) |
| `APP_TIMEZONE` | api | `Asia/Kolkata` |
| `LOG_LEVEL` | api | `info` |
| `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | seeds | first admin |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | compose db | |
| `STORAGE_DRIVER` | api (E-04) | `local` \| `s3` (default `local`; `s3` not built yet — start-up fails with a clear message) |
| `S3_BUCKET`, `AWS_REGION` | api (E-04) | credentials come from the IAM role, never env |
| `UPLOAD_DIR` | api (E-04, local) | `/data/uploads` in Docker; default `backend/uploads` (git-ignored); tests use a folder in the OS temp dir |

## 9. Docker, Nginx, Compose (Week 5)

- **Backend Dockerfile:** multi-stage — `deps` (`npm ci --omit=dev`), final `node:<lts>-alpine`; copies `src`, `migrations`, `seeds`; runs as `USER node`; `HEALTHCHECK` calls `/api/health`; `CMD ["node","src/server.js"]`; `.dockerignore` excludes `node_modules`, `.env`, tests. Record image size in the weekly report.
- **Frontend Dockerfile:** stage 1 `node` builds with `npm ci && npm run build`; stage 2 `nginx:alpine` copies `dist` and `nginx.conf`.
- **`nginx.conf`:** `location / { try_files $uri /index.html; }` · `location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }` · `location /api/ { proxy_pass http://api:4000; proxy_set_header Host $host; X-Real-IP; X-Forwarded-For; X-Forwarded-Proto }` · `location /api/stream { same proxy settings + proxy_buffering off; proxy_read_timeout 1h; }` (A-10) · `client_max_body_size 6m` · gzip on · security headers (§10 of IMPLEMENTATION) · `server_tokens off`.
- **`docker-compose.yml`:** services `db` (postgres:16-alpine, named volume `pgdata`, `pg_isready` healthcheck), `api` (build `./backend`, env from `.env`, `depends_on: db: condition: service_healthy`, runs `npm run migrate` then server via an entrypoint script), `web` (build `./frontend`, ports `80:80`, depends on `api`). Only `web` publishes a port.
- **`docker-compose.prod.yml`:** override removing `db`, setting `DATABASE_URL` to the Supabase connection string and `DATABASE_SSL=true`, pulling images from the registry by tag.
- Acceptance (Plan): fresh clone + `.env` from §8 + `docker compose up` → app usable at `http://localhost`; seed admin via `docker compose exec api npm run db:seed`.

## 10. CI/CD (Weeks 6 and 8)

`.github/workflows/ci.yml` — triggers: `pull_request`, `push` to `main`.
1. **backend:** service container `postgres:16`; `npm ci`; `npm run lint`; `npm run migrate`; `npm test -- --coverage` (fail under 60 % lines); upload coverage artifact.
2. **frontend:** `npm ci`; lint; `npm test`; `npm run build`.
3. **docker:** build both images (buildx cache) on every PR.
4. **publish** (only `push` to `main`, needs 1–3): log in to GHCR with `GITHUB_TOKEN`, push `:<sha>` and `:latest`.
5. **deploy** (Week 8, only `main`): assume an AWS role via **GitHub OIDC** (no stored keys), run an **SSM Run Command** on the EC2 instance: `docker compose pull && docker compose up -d`, then curl `/api/health`.
Branch protection on `main`: PR required, status checks (backend, frontend, docker) required, no force pushes. README gets the CI badge. Test report = coverage summary + Jest JUnit artifact.

## 11. AWS deployment (Week 7)

| Resource | Setting |
|---|---|
| Account | MFA on root, no root use, IAM admin user, **USD 5 billing alarm before creating anything**, verify current free-tier terms |
| Network | **Custom VPC** `10.0.0.0/16`: 2 public subnets (EC2 in one), 2 private subnets in different AZs (RDS subnet group), Internet Gateway, **no NAT gateway**; Elastic IP on the instance. Diagram must show all of it. Terraform for this is A-13 |
| EC2 | t3.micro (or t2 per free-tier eligibility), Amazon Linux 2023, Docker + compose plugin, instance profile with SSM + S3 + CloudWatch permissions |
| SG `web-sg` | inbound 80, 443 from `0.0.0.0/0`; **no 22** (SSM) |
| Database (D-18) | **Supabase** project (set up 2026-12-21: region **Tokyo `ap-northeast-1`** — the new-project screen offered only broad regions; put EC2 in the same region so each query stays local; PostgreSQL 17; Data API off; SSL enforced; migration 005 locks out the API roles), instead of RDS. Connect through the Supabase **connection pooler in session mode** (the direct connection may be IPv6-only); `DATABASE_SSL=true` with certificate verification (add Supabase's CA certificate if verification fails — never disable it); strong database password stored only in the server's `.env`/SSM; free projects pause after a period of inactivity — wake before demos. The RDS-specific items in this section (private subnets for RDS, `db-sg`) no longer apply. Verify all Supabase details against its current docs when setting up. |
| S3 | private bucket, Block Public Access on, SSE-S3, versioning optional; bucket policy limited to the instance role |
| IAM | instance role least-privilege (S3 object read/write on the bucket prefix, CloudWatch logs, SSM core); GitHub OIDC deploy role limited to SSM `SendCommand` on the instance |
| HTTPS | Nginx + Let's Encrypt (certbot, `--nginx`) for a domain or `<ip>.sslip.io` hostname; HTTP→HTTPS redirect; HSTS after a successful test; `certbot renew --dry-run` documented and a cron/systemd timer for renewal |
| Deploy access | SSM Session Manager for shell; **no inbound 22**; deploys via GitHub OIDC role + SSM Run Command |
Smoke test after deploy: `/api/health` 200, login works, create shipment, DB port unreachable from the internet (verify with an external port check).

## 12. Observability and operations (Week 8)

- Logs: pino JSON to stdout → Docker `awslogs` driver (or CloudWatch agent) → log group `/shiptrack/api` (retention 14 days).
- Alarms: EC2 CPU > 80 % for 10 min; API 5xx count (metric filter on logs) ≥ 5 in 5 min; billing alarm.
- Backups: Supabase's own backups (check what the plan includes) + `scripts/backup-db.sh` (`pg_dump` → gzip → S3, daily cron/systemd timer on EC2); restore procedure documented in README.
- Stretch: Terraform for EC2 + security group; Metabase on ShipTrack data (read-only DB user).

## 13. Decision log (technology rationale)

| Decision | Why |
|---|---|
| No ORM (`pg` + SQL) | Week 3 explicitly requires writing joins, GROUP BY, window functions and reading `EXPLAIN`; raw SQL keeps those skills visible and queries easy to inspect. |
| CommonJS backend | Jest works without experimental flags; fewer moving parts for an 8-week schedule. |
| Plain JS | Lower setup and cognitive cost; Zod schemas document shapes at runtime. |
| `bcryptjs` | Pure JS, no native build step in multi-stage Alpine images; adequate speed for this load. |
| No state library | The app has little shared state; URL + a few contexts suffice and are easier to explain in review. |
| Event-sourced status | Single source of truth for history; status is derived/denormalised in one transaction, giving fast list queries and a trustworthy timeline. |
| Hubs as text names | Matches Brief's columns, avoids joins in list queries; integrity enforced in service layer. |
| SSM for deploy | Honours "only 80/443 public"; no SSH keys to manage. |
| Supabase instead of RDS (D-18) | Free tier, no VPC/subnet/security-group setup, no surprise AWS bill, web dashboard for SQL. Used only as hosted PostgreSQL so the app's own auth, API and migrations (the reviewed learning goals) stay unchanged; switching is a `DATABASE_URL` change. Trade-off: the database is reachable over the internet (protected by password + TLS) instead of a private subnet. |
