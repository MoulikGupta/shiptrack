# ShipTrack — Advanced Track (production-grade features)

Companion to `IMPLEMENTATION.md`. Everything here is `[ENHANCEMENT]`: it raises ShipTrack from "internship app" to something that resembles a real logistics product. **None of it replaces or delays the core.** Labels, priorities and decision IDs follow `IMPLEMENTATION.md §0`.

## 0. Rules for this track

1. **Core first.** Each week's graded acceptance criteria (Internship Plan) are done and green **before** any advanced item starts. Advanced work is capped at roughly one day per week until Week 6, then more in Weeks 7–8 only if AWS is already live.
2. **Always shippable.** Every advanced feature lands as its own PR, behind a finished vertical slice (migration + API + tests + UI + docs). Half-built features are not merged.
3. **Mentor sign-off (D-17).** The Plan says "keep scope small". Ask Sumit to approve this track, and which tier he wants, before Phase 3.
4. **Dependency approvals.** Packages named below are proposals; they still need owner approval.
5. **Realism:** one intern, eight weeks. Expect to deliver the core plus roughly 4–6 items from Tier A/B. Tier C is the post-internship roadmap (valuable for a portfolio and interviews).

## 1. Feature overview

| ID | Feature | Why it is "real world" | Effort | Tier | Slot |
|---|---|---|---|---|---|
| A-01 | OpenAPI contract + Swagger UI + CI lint | Contract-first APIs, partner-ready docs | S | A | W2–3 |
| A-02 | Audit log (who changed what) | Compliance and accountability | M | A | W4 |
| A-03 | Optimistic concurrency (`version`) | Safe concurrent edits (fixes F-06 last-write-wins) | S | A | W3 |
| A-04 | Idempotency keys on create/event | No duplicates on retries/double-clicks | S | A | W3–4 |
| A-05 | Public tracking page (unguessable link) | Customers track without an account | M | A | W5–6 |
| A-06 | CSV bulk import with dry-run validation | Operators load many shipments at once | M | A | W5–6 |
| A-07 | Playwright end-to-end tests in CI | Confidence in critical user flows | M | A | W6 |
| A-08 | Metrics (`/metrics`) + CloudWatch dashboard + k6 load test | Observability and performance evidence | M | A/B | W7–8 |
| A-09 | Analytics and SLA insights | On-time %, lane transit times, hub dwell | M | B | W7–8 |
| A-10 | Real-time updates (SSE) | Live dashboard and list | M | B | W7–8 |
| A-11 | Session hardening (refresh-token rotation, lockout, change password) | Production auth | M | B | W6–8 |
| A-12 | Proof of delivery | Photo/signature + recipient on delivery | M | B | after E-04 |
| A-13 | Infrastructure as code + custom-VPC hardening | Reproducible, reviewable infra | M–L | B | W8 |
| A-14 | Outbound webhooks + transactional outbox | Integrate with customer systems | L | C | post |
| A-15 | Partner API keys with scopes | Carriers push events by API | M | C | post |
| A-16 | Planned routes (multi-leg) and ETA engine | Restores mockup route progress, predicts lateness | L | C | post |
| A-17 | ECS Fargate + ALB + blue/green | Container orchestration | L | C | post |

## 2. Specifications

### A-01 OpenAPI contract — Tier A
- `docs/openapi.yaml` (OpenAPI 3.1) is the **contract**; `ARCHITECTURE.md §6` is its human summary. Any API change updates both in the same PR.
- Serve Swagger UI at `/api/docs` when `NODE_ENV != production` (proposed `swagger-ui-express`). CI runs `npx @redocly/cli lint docs/openapi.yaml` (no dependency added to the project).
- Optional: response-shape assertions in Supertest against the contract.
- **Acceptance:** every endpoint, schema, error code and auth requirement is in the file; lint passes in CI.

### A-02 Audit log — Tier A (W4)
```sql
CREATE TABLE audit_logs (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id     BIGINT REFERENCES users(id),
  action       VARCHAR(50) NOT NULL,        -- user.create, user.role_change, user.deactivate, shipment.create, shipment.update, event.add, auth.login_failed, ...
  entity_type  VARCHAR(30) NOT NULL,        -- user | shipment | event
  entity_id    BIGINT,
  before_data  JSONB, after_data JSONB,     -- redacted: never passwords/hashes/tokens
  request_id   VARCHAR(64), ip INET,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_actor_idx  ON audit_logs (actor_id, created_at DESC);
```
- Written **inside the same transaction** as the change (service layer helper `audit.record(client, …)`); append-only (no UPDATE/DELETE in code).
- `GET /api/audit-logs?entityType&entityId&actorId&from&to&page` (admin). UI: admin "Activity log" page with filters and a before/after diff view.
- **Acceptance:** each action above produces exactly one row; a rolled-back change produces none; passwords never appear; non-admin gets 403.

### A-03 Optimistic concurrency — Tier A (W3)
Add `shipments.version INTEGER NOT NULL DEFAULT 1`, incremented on every `PUT` and on every added event. `PUT /api/shipments/:id` requires `version` in the body (or `If-Match: "<n>"`); mismatch → `409 STALE_VERSION` with the current shipment so the UI can show "This shipment changed; review and retry". Add `version` to the Shipment object. **Acceptance:** two concurrent edits → second gets 409; add-event bumps version.

### A-04 Idempotency keys — Tier A (W3–4)
`Idempotency-Key` header (UUID, optional but sent by the frontend) on `POST /api/shipments` and `POST /api/shipments/:id/events`.
```sql
CREATE TABLE idempotency_keys (
  user_id BIGINT NOT NULL REFERENCES users(id), key VARCHAR(80) NOT NULL,
  method_path VARCHAR(200) NOT NULL, request_hash CHAR(64) NOT NULL,
  response_status SMALLINT, response_body JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key));
```
Same key + same request → return the stored response (no second insert). Same key + different body → `422`. Keys expire after 24 h (cleanup on start-up + daily). Reserve the key row in the same transaction as the write. **Acceptance:** replaying a create 5× yields one shipment.

### A-05 Public tracking page — Tier A (W5–6)
- Add `shipments.tracking_code CHAR(10) NOT NULL UNIQUE` (random, unambiguous base32, generated with `crypto.randomBytes`; **not** the sequential shipment number, to prevent enumeration). Backfill existing rows in the migration.
- `GET /api/public/track/:code` (no auth) returns only: `shipmentNo`, `status`, `origin`, `destination`, `expectedDeliveryDate`, and events `{status, location, eventTime}`. **Never** returns consignee, weight, remarks, user names, ids or documents. Unknown/invalid code → generic `404`. Rate limit 30 req/min/IP; `Cache-Control: no-store`; `X-Robots-Tag: noindex`.
- Frontend: `/t/:code` — branded, standalone page (no nav, no login), status stepper, timeline, route map. Detail panel gets a *Copy tracking link* button for operators/admins.
- **Acceptance:** works in a private window; sequential guessing fails; response contains none of the excluded fields (tested).

### A-06 CSV bulk import — Tier A (W5–6)
- `POST /api/shipments/import?dryRun=true|false` (admin, operator), multipart `file` ≤ 1 MB, ≤ 1,000 rows. Columns `origin,destination,consignee,weight_kg,expected_delivery_date`. Trim, validate every row with the F-04 rules, hubs must exist.
- `dryRun=true` → `200 { total, valid, errors:[{row, field, message}] }` and writes nothing. `dryRun=false` → all-or-nothing transaction; any error → `422` with the same error list. Created shipments get their `created` event; one audit entry per batch (A-02).
- UI wizard: download template → upload → preview table with errors highlighted → confirm. Downloadable error report. Neutralise formula-injection characters on any CSV echoed back.
- Proposed dependency: `csv-parse`. **Acceptance:** 1,000-row valid file imports in one transaction; a file with one bad row imports nothing.

### A-07 End-to-end tests (Playwright) — Tier A (W6)
Run against the Docker Compose stack in CI. Three flows: (1) admin login → create shipment → add events through delivered → dashboard counts change; (2) viewer cannot see create/event controls and gets 403 via API; (3) session expiry redirect. Screenshots/trace uploaded as CI artefacts on failure. Dev dependency `@playwright/test` (needs approval).

### A-08 Observability and load testing — Tier A/B (W7–8)
- `GET /metrics` (Prometheus text format, `prom-client`): HTTP duration histogram by route/status, in-flight requests, DB pool gauges, business counters (`shipments_created_total`, `events_added_total{status}`), default Node metrics. Reachable **only** from localhost/compose network (Nginx does not proxy it).
- CloudWatch: custom dashboard (CPU, 5xx, latency from logs, RDS connections), alarms from ARCHITECTURE §12.
- `k6` script `scripts/loadtest.js` (run from the owner's machine or CI, not on the instance): list endpoint with 10k rows at 20 virtual users for 2 minutes; record p95 in `docs/perf/`. **Target:** p95 < 500 ms. Mind AWS data-transfer and CPU credits.

### A-09 Analytics and SLA insights — Tier B (W7–8)
New "Insights" page (all roles). Endpoint `GET /api/insights?from&to`:
- **On-time delivery %**: delivered shipments with `delivered event_time::date <= expected_delivery_date` ÷ delivered shipments having an ETA.
- **Average transit time per lane** (origin→destination): `first in_transit` → `delivered` interval, `percentile_cont(0.5/0.9)`.
- **Hub dwell time**: time between consecutive events at the same hub using `LAG(event_time) OVER (PARTITION BY shipment_id ORDER BY event_time)`.
- **Delay rate trend** per week.
Charts reuse dashboard chart components. Queries are documented with `EXPLAIN` in `docs/sql/`. **Acceptance:** numbers match hand-computed values on a small fixture dataset (test).

### A-10 Real-time updates (SSE) — Tier B (W7–8)
`GET /api/stream?ticket=…` (`text/event-stream`). Because browsers' `EventSource` cannot send an `Authorization` header, the client first calls `POST /api/stream/ticket` (authenticated) and receives a **single-use ticket valid 30 s**; the stream endpoint exchanges it for the user. Events: `shipment.created`, `shipment.updated`, `event.added` with minimal payload (`shipmentId`, `shipmentNo`, `status`, `actorName`). Multi-instance safe via Postgres `LISTEN/NOTIFY`. Heartbeat comment every 25 s. Nginx location for the stream sets `proxy_buffering off; proxy_read_timeout 1h;`. Frontend hook refreshes affected queries and shows a toast; falls back to manual refresh if the stream drops (auto-reconnect with back-off). Viewers receive the same events (read-only data). **Acceptance:** an event added in one browser appears in another within 2 s without refresh.

### A-11 Session hardening — Tier B (W6–8)
Replaces the core token approach (D-05) when approved: access JWT 15 min kept **in memory**; refresh token (random, 7-day, rotating, one use) in an `httpOnly; Secure; SameSite=Lax; Path=/api/auth` cookie; stored **hashed** in `refresh_tokens(id, user_id, token_hash, expires_at, revoked_at, replaced_by, created_at)`; reuse of a rotated token revokes the whole family. Endpoints: `POST /api/auth/refresh`, `POST /api/auth/logout` (revokes), `POST /api/auth/change-password` (current + new, revokes other sessions). Account lockout: 5 failed logins → 15-minute lock (`failed_logins`, `locked_until` on `users`), audited. CSRF: same-origin + SameSite=Lax + JSON-only + `Origin` header check on state-changing requests. **Acceptance:** stolen/reused refresh token detected and revoked; logout invalidates server-side.

### A-12 Proof of delivery — Tier B (after E-04)
When adding a `delivered` event the operator can supply recipient name (required) and attach a photo/signature (stored as a document with `kind='pod'`). Visible in timeline and on the public page only as "Proof of delivery recorded" (no file exposure). Schema: `shipment_events.recipient_name VARCHAR(120)`; `shipment_documents.kind TEXT DEFAULT 'general'`.

### A-13 Infrastructure as code + network hardening — Tier B (W8)
- Terraform (state in an S3 bucket with locking or local state for solo use) for: VPC (`10.0.0.0/16`, 2 public + 2 private subnets, IGW, **no NAT**), security groups, EC2 + instance profile + SSM, RDS + subnet group, S3 bucket, CloudWatch log group/alarms, budget alarm. `terraform plan` output attached to PRs; `terraform apply` only by the owner.
- Elastic IP for the instance; Route 53 or registrar DNS record; certificate renewal check (`certbot renew --dry-run`) and an alarm on expiry.
- Hardening: IMDSv2 required, EBS encrypted, SSM Session Manager for shell access, unattended security updates, Docker daemon log limits.

### A-14 Outbound webhooks + outbox — Tier C
`webhook_endpoints(id, url, secret, events text[], is_active, created_by)`, `outbox(id, event_type, payload jsonb, status, attempts, next_attempt_at, last_error, created_at)`, `webhook_deliveries` log. Business changes insert an outbox row **in the same transaction** (transactional outbox). A worker (in-process loop using `FOR UPDATE SKIP LOCKED`) delivers over HTTPS with `X-ShipTrack-Signature: sha256=<HMAC(secret, body)>` and `X-ShipTrack-Delivery-Id`, exponential back-off, max 8 attempts, then dead-letter. **SSRF protection:** https only, resolve DNS and block private/link-local/loopback ranges, no redirects, 5 s timeout. Admin UI: manage endpoints, view deliveries, redeliver.

### A-15 Partner API keys — Tier C
`api_keys(id, name, prefix, key_hash (sha256), scopes text[], created_by, last_used_at, revoked_at)`. Key format `stk_<prefix>_<random>`, shown once. Header `X-API-Key`. Scopes e.g. `shipments:read`, `events:write`. Per-key rate limits; audited. A carrier posting events uses the same F-07 rules and transition matrix.

### A-16 Planned routes and ETA — Tier C
`shipment_stops(id, shipment_id, seq, hub, planned_arrival)`; progress = actual events vs planned stops; ETA recalculated from the latest event plus remaining planned legs; "at risk" flag when predicted arrival > ETA. Restores the mockup's segmented route progress and planned-route map.

### A-17 ECS Fargate + ALB — Tier C
Run API and web as ECS services behind an ALB with ACM certificates, RDS in private subnets, blue/green or rolling deploys with health-check rollback. **Cost warning:** ALB and NAT/VPC endpoints are not free; confirm current AWS free-tier/credit terms and keep the USD 5 alarm before attempting.

## 3. Schema and API deltas (summary)

| Change | Where |
|---|---|
| `shipments.version`, `shipments.tracking_code` | new migrations (A-03, A-05) — never edit applied migrations |
| `users.failed_logins`, `users.locked_until`; `refresh_tokens` | A-11 |
| `audit_logs`, `idempotency_keys` | A-02, A-04 |
| `shipment_events.recipient_name`; `shipment_documents.kind` | A-12 |
| Tier C tables | `webhook_endpoints`, `outbox`, `webhook_deliveries`, `api_keys`, `shipment_stops` |
| New endpoints | `/api/docs`, `/api/audit-logs`, `/api/public/track/:code`, `/api/shipments/import`, `/api/insights`, `/api/stream`, `/api/stream/ticket`, `/api/auth/refresh|logout|change-password`, `/metrics` (internal) |

When an advanced feature is started, **add its entries to `ARCHITECTURE.md` (§5/§6), and `docs/openapi.yaml` in the same PR**, and keep the core docs consistent.

## 4. Suggested sequencing

```
W2–3  A-01 OpenAPI, A-03 versions, A-04 idempotency
W4    A-02 audit log
W5–6  A-05 public tracking, A-06 bulk import, A-07 Playwright
W6–8  A-11 session hardening (only if mentor accepts the change to D-05)
W7–8  A-08 metrics + k6, A-09 insights, A-10 SSE, A-13 Terraform/VPC hardening
Post  A-12 → A-14 → A-15 → A-16 → A-17
```

If the core is behind schedule at any Thursday check, skip that week's advanced item and note it in the weekly report.
