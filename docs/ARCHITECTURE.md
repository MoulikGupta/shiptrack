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
| Testing | Jest + Supertest (backend) | ORIGINAL |
| Containers | Docker (multi-stage, non-root), docker-compose | ORIGINAL |
| Proxy | Nginx | ORIGINAL |
| CI/CD | GitHub Actions, GHCR (or Docker Hub) | ORIGINAL |
| Cloud | AWS: EC2, S3, IAM, CloudWatch, SSM (database on Supabase instead of RDS, D-18) | ORIGINAL (RDS replaced by owner decision D-18) |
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

PostgreSQL 16. Migrations are ordered files in `backend/migrations/` (`NNN_description`), each with an `up` and a `down`. Never edit an applied migration — add a new one. Naming: tables plural snake_case; PK `id`; FKs `<entity>_id` / `created_by`; timestamps `timestamptz`.

### 5.1 Entity relationships
```
users 1 ───< shipments (created_by)
users 1 ───< shipment_events (created_by)
shipments 1 ───< shipment_events (shipment_id)
shipments 1 ───< shipment_documents (shipment_id)      -- E-04
users 1 ───< shipment_documents (uploaded_by)          -- E-04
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

-- 005_shipment_documents   [E-04, Week 7]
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
| HTTP | `code` |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT`, `INVALID_STATUS_TRANSITION`, `LOCKED_FIELD` |
| 413 | `PAYLOAD_TOO_LARGE` (JSON body over 100 kb) |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |
| 503 | `SERVICE_UNAVAILABLE` |
- Status values in JSON: `created`, `in_transit`, `out_for_delivery`, `delivered`, `delayed`. UI labels: Created, In transit, Out for delivery, Delivered, Delayed.

### 6.2 Endpoint table
| Method & path | Purpose | Access | Source | Week |
|---|---|---|---|---|
| `GET /api/health` | Liveness + DB check | Public | ORIGINAL | 1/5 |
| `POST /api/auth/login` | Return JWT | Public | ORIGINAL | 4 |
| `GET /api/auth/me` | Current user | All | ENH (G-3) | 4 |
| `GET /api/users` | List users | Admin | ENH (G-2) | 4 |
| `POST /api/users` | Create user | Admin | ORIGINAL | 4 |
| `PATCH /api/users/:id` | Change role/active/name | Admin | ENH | 4 |
| `GET /api/hubs` | Hub list with coordinates | All | ENH | 3 |
| `GET /api/shipments` | List: pagination, search, status, date filters | All | ORIGINAL | 1→3 |
| `POST /api/shipments` | Create | Admin, Operator | ORIGINAL | 1→3 |
| `GET /api/shipments/:id` | Shipment + timeline | All | ORIGINAL | 3 |
| `PUT /api/shipments/:id` | Update details | Admin, Operator | ORIGINAL | 3 |
| `POST /api/shipments/:id/events` | Add event + update status | Admin, Operator | ORIGINAL | 3 |
| `GET /api/dashboard/summary` | Counts, deliveries/day, panels | All | ORIGINAL | 4 |
| `GET /api/dashboard/map` | Active shipments for map | All | ENH | 4 |
| `GET /api/shipments/export.csv` | CSV of filtered list | Admin | ORIGINAL (stretch) | 8 |
| `GET /api/shipments/:id/documents` | List documents | All | ENH | 7 |
| `POST /api/shipments/:id/documents` | Upload (multipart `file`) | Admin, Operator | ENH | 7 |
| `GET /api/documents/:id/download-url` | 5-min presigned URL | All | ENH | 7 |
| `DELETE /api/documents/:id` | Delete document | Admin, Operator | ENH | 7 |

Route order: declare `/export.csv` **before** `/:id`.

### 6.3 Payloads

**`POST /api/auth/login`** — body `{ "email": "a@b.com", "password": "…" }`
→ `200 { "data": { "token": "<jwt>", "expiresAt": "2026-12-17T08:00:00.000Z", "user": { "id": 1, "name": "…", "email": "…", "role": "admin" } } }`

**`GET /api/auth/me`** → `{ "data": { "id", "name", "email", "role" } }`

**User object** → `{ "id", "name", "email", "role", "isActive", "lastLoginAt": null|iso, "createdAt" }`
**`POST /api/users`** body `{ "name", "email", "password", "role" }` → `201 { "data": <User> }`
**`PATCH /api/users/:id`** body: any of `{ "name", "role", "isActive" }` (strict, ≥1 key). Rules: cannot change own `role`/`isActive`; cannot leave zero active admins → `409 CONFLICT`.

**Hub object** → `{ "id", "name", "state", "lat": 12.97, "lng": 77.59 }` (`is_active=true` only)

**Shipment object**
```json
{ "id": 42, "shipmentNo": "SHP-1042", "origin": "Bengaluru", "destination": "Jaipur",
  "consignee": "Rajesh Textiles", "weightKg": 420, "status": "in_transit",
  "currentLocation": "Hyderabad", "expectedDeliveryDate": "2026-12-12",
  "createdBy": { "id": 1, "name": "Moulik Gupta" },
  "createdAt": "…", "updatedAt": "…" }
```
**Event object** → `{ "id", "status", "location", "remarks": null|string, "eventTime", "createdBy": { "id", "name" } }`

**`GET /api/shipments`** query: `page=1` `pageSize=20` `q` `status` `from=YYYY-MM-DD` `to=YYYY-MM-DD` `sortBy=createdAt|shipmentNo|origin|consignee|weightKg|status|expectedDeliveryDate` `sortDir=asc|desc`. → list of Shipment objects + `meta`.
Whitelist map in code, e.g. `{ createdAt: 's.created_at', status: statusOrderExpr, … }` — never interpolate raw query values into SQL.

**`POST /api/shipments`** body `{ "origin", "destination", "consignee", "weightKg", "expectedDeliveryDate"? }` → `201 { "data": <Shipment with events:[created] > }`

**`GET /api/shipments/:id`** → `{ "data": { …Shipment, "events": [ <Event> … newest first ] } }`

**`PUT /api/shipments/:id`** body same keys as create (all optional, ≥1, strict). `origin`/`destination` changes when `status != 'created'` → `409 LOCKED_FIELD`. → `200 { "data": <Shipment> }`

**`POST /api/shipments/:id/events`** body `{ "status", "location", "remarks"?, "eventTime"? }` → `201 { "data": { "event": <Event>, "shipment": <Shipment> } }`

**`GET /api/dashboard/summary`**
```json
{ "data": {
  "totals": { "total": 1284, "created": 41, "inTransit": 312, "outForDelivery": 37, "delivered": 871, "delayed": 23 },
  "deliveriesPerDay": [ { "date": "2026-11-24", "count": 41 }, … 14 items, oldest first, zero-filled ],
  "needsAttention": [ { "id", "shipmentNo", "origin", "destination", "remarks" } ],
  "recentActivity": [ { "eventId", "userName", "shipmentId", "shipmentNo", "status", "location", "eventTime" } ],
  "hubLoad": [ { "hub": "Mumbai", "activeShipments": 91 } ] } }
```
`needsAttention`: ≤5 delayed shipments, most recently updated first, `remarks` = latest event's remarks. `recentActivity`: latest 10 events. `hubLoad`: top 5. Only `totals` and `deliveriesPerDay` are P0; add other keys later without breaking clients.

**`GET /api/dashboard/map`** → `{ "data": [ { "id", "shipmentNo", "origin", "destination", "status", "currentLocation" } ] }` (non-delivered, ≤100, most recently updated).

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
| `/shipments` and `/shipments/:id` | `ShipmentsPage` (same component; panel opens when `:id` present) | `RequireAuth` |
| `/users` | `UsersPage` | `RequireAuth` + `RequireRole('admin')` |
| `*` | `NotFoundPage` | |
Nginx serves `index.html` for unknown non-`/api` paths (`try_files`).

### 7.2 State management (no Redux/Zustand)
- **Server data:** fetched with a small `useApi(fn, deps)` hook returning `{data, loading, error, reload}`; mutations call API functions then `reload()`/navigate.
- **URL state:** list filters, sort, page via `useSearchParams`.
- **Global context only for:** `AuthContext` (token, user, login, logout), `ThemeContext`, `ToastContext`, `HubsContext` (fetched once after login).
- **Local state** for forms and modals.

### 7.3 API client (`src/api/client.js`)
One `request(method, path, {body, query})` function: prefixes `/api`, adds `Authorization` from `AuthContext` token (stored in `localStorage['shiptrack.token']`), parses JSON, converts error responses into an `ApiError {status, code, message, details}`, and on `401` (except from `/auth/login`) calls the logout handler (clears token, navigates to `/login?next=…`, shows toast). Feature files (`shipments.js` …) export plain functions (`listShipments(params)`), never `fetch` calls inside components. Dev: Vite `server.proxy['/api'] → http://localhost:4000`; same relative URLs work behind Nginx.

### 7.4 Formatting utilities
`status.js` holds the single status table `{ key, label, color, order }`. `format.js`: date/time (`Intl.DateTimeFormat`, `en-IN`), number (`Intl.NumberFormat`), weight (`420 kg`). `map.js`: projection and arc path helper (`arc(a,b)` quadratic curve, same maths as mockup).

### 7.5 Styling
Plain CSS files + CSS custom properties from `tokens.css` (IMPLEMENTATION §7.3). Class naming BEM-ish (`.card`, `.card__title`). No inline colour values in components or JS except status colours read from `status.js` and applied via CSS variable.

## 8. Environment variables

| Variable | Used by | Example / note |
|---|---|---|
| `NODE_ENV` | api | `development` \| `test` \| `production` |
| `PORT` | api | `4000` |
| `DATABASE_URL` | api | `postgres://shiptrack:CHANGE_ME@localhost:5432/shiptrack` |
| `DATABASE_URL_TEST` | api (tests) | `postgres://shiptrack:CHANGE_ME@localhost:5432/shiptrack_test`; used instead of `DATABASE_URL` when `NODE_ENV=test`; the database name must end in `_test` or config refuses to load (owner decision 2026-12-17) |
| `DATABASE_SSL` | api | `false` locally, `true` for Supabase (D-18) |
| `JWT_SECRET` | api | ≥32 random chars; generate with `openssl rand -base64 48` |
| `JWT_EXPIRES_IN` | api | `8h` |
| `BCRYPT_COST` | api | `12` (use `4` in tests only) |
| `APP_TIMEZONE` | api | `Asia/Kolkata` |
| `LOG_LEVEL` | api | `info` |
| `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | seeds | first admin |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | compose db | |
| `STORAGE_DRIVER` | api (E-04) | `local` \| `s3` |
| `S3_BUCKET`, `AWS_REGION` | api (E-04) | credentials come from the IAM role, never env |
| `UPLOAD_DIR` | api (E-04, local) | `/data/uploads` |

## 9. Docker, Nginx, Compose (Week 5)

- **Backend Dockerfile:** multi-stage — `deps` (`npm ci --omit=dev`), final `node:<lts>-alpine`; copies `src`, `migrations`, `seeds`; runs as `USER node`; `HEALTHCHECK` calls `/api/health`; `CMD ["node","src/server.js"]`; `.dockerignore` excludes `node_modules`, `.env`, tests. Record image size in the weekly report.
- **Frontend Dockerfile:** stage 1 `node` builds with `npm ci && npm run build`; stage 2 `nginx:alpine` copies `dist` and `nginx.conf`.
- **`nginx.conf`:** `location / { try_files $uri /index.html; }` · `location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }` · `location /api/ { proxy_pass http://api:4000; proxy_set_header Host $host; X-Real-IP; X-Forwarded-For; X-Forwarded-Proto }` · `client_max_body_size 6m` · gzip on · security headers (§10 of IMPLEMENTATION) · `server_tokens off`.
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
| Database (D-18) | **Supabase** project, PostgreSQL 16, instead of RDS. Connect through the Supabase **connection pooler in session mode** (the direct connection may be IPv6-only); `DATABASE_SSL=true` with certificate verification (add Supabase's CA certificate if verification fails — never disable it); strong database password stored only in the server's `.env`/SSM; free projects pause after a period of inactivity — wake before demos. The RDS-specific items in this section (private subnets for RDS, `db-sg`) no longer apply. Verify all Supabase details against its current docs when setting up. |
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
