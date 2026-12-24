# API test matrix (T2.15)

Which status codes each endpoint is tested for (IMPLEMENTATION.md §11: happy path, 400, 401, 403, 404, 409).
Tests run with Jest + Supertest against the real `shiptrack_test` database (`cd backend && npm test`).

Legend: file name = where the test is · `matrix` = `tests/authMatrix.test.js`, which calls **every** registered
route without a token (401) and with each role (403 or allowed) and fails if a new route is missing from it ·
`n/a` = the endpoint cannot return this code.

| Endpoint | 2xx | 400 | 401 | 403 | 404 | 409 |
|---|---|---|---|---|---|---|
| `GET /api/health` | app | n/a | n/a (public) | n/a | n/a | n/a |
| `GET /api/docs/` (+ `/openapi.yaml`) | apiDocs | n/a | n/a (public, dev/test only) | n/a | apiDocs (not mounted in production) | n/a |
| `GET /metrics` | metrics | n/a | n/a (internal) | n/a (non-private socket address → 404: metrics, `isInternalAddress` cases) | metrics | n/a |
| `POST /api/auth/login` | auth, sessions (cookie flags) | auth | auth | sessions (other Origin) | n/a | n/a (423 lockout: sessions) |
| `POST /api/auth/refresh` | sessions (rotation) | n/a (no body) | sessions (missing, malformed, unknown, expired, reused, deactivated, same-moment) | sessions (other Origin, `null` Origin) | n/a | n/a |
| `POST /api/auth/logout` | sessions (204 with and without cookie) | n/a | n/a (public) | sessions | n/a | n/a |
| `POST /api/auth/change-password` | sessions | sessions (wrong current, same, weak) | sessions, matrix | n/a (all roles) | n/a | n/a |
| `GET /api/auth/me` | auth | n/a | auth, matrix | n/a | n/a | n/a |
| `GET /api/hubs` | hubs | n/a | hubs, matrix | n/a (all roles) | n/a | n/a |
| `GET /api/dashboard/summary` | dashboard | n/a | dashboard, matrix | n/a (all roles) | n/a | n/a |
| `GET /api/dashboard/map` | dashboard | n/a | matrix | n/a (all roles) | n/a | n/a |
| `GET /api/shipments` | shipments | shipments | shipments, matrix | n/a (all roles) | n/a | n/a |
| `POST /api/shipments` | shipments, idempotency (replay ×5, parallel ×5) | shipments, idempotency (bad key) | matrix | shipments, matrix | n/a | n/a (422 key reused: idempotency) |
| `GET /api/shipments/export.csv` | exportCsv | exportCsv | exportCsv, matrix | exportCsv, matrix | n/a | n/a |
| `GET /api/shipments/:id` | shipments | shipments | matrix | n/a (all roles) | shipments | n/a |
| `PUT /api/shipments/:id` | updateShipment | updateShipment | updateShipment, matrix | updateShipment, matrix | updateShipment | updateShipment (locked origin; stale version, incl. two simultaneous edits) |
| `PUT /api/shipments/:id/route` | routePlan (+ progress: routeProgress) | routePlan (not origin/destination, unknown hub, hub twice, time order, 1 stop, no offset, unknown field) | matrix | routePlan, matrix | routePlan | routePlan (delivered) |
| `DELETE /api/shipments/:id/route` | routePlan (204 twice) | n/a | matrix | routePlan, matrix | routePlan | routePlan (delivered) |
| `GET /api/api-keys` | apiKeys (no key or hash in the answer) | n/a | matrix | matrix | n/a | n/a |
| `POST /api/api-keys` | apiKeys (shown once, hash stored, audit without key) | apiKeys (name, scopes, unknown field) | matrix | apiKeys, matrix | n/a | n/a |
| `DELETE /api/api-keys/:id` | apiKeys (204 twice, one audit entry) | apiKeys (bad id) | matrix | matrix | apiKeys | n/a |
| `GET /api/webhooks` | webhooks (secret never listed) | n/a | matrix | matrix | n/a | n/a |
| `POST /api/webhooks` | webhooks (secret once, `no-store`); signing and SSRF rules: webhookGuard | webhooks (http, private IP, localhost, no events, unknown event) | matrix | webhooks, matrix | n/a | n/a |
| `PATCH /api/webhooks/:id` | webhooks (turn off, events; audit only changed fields) | n/a | matrix | matrix | n/a | n/a |
| `DELETE /api/webhooks/:id` | webhooks (queue deleted too) | n/a | matrix | matrix | webhooks | n/a |
| `GET /api/webhooks/:id/deliveries` | webhooks | n/a | matrix | matrix | webhooks | n/a |
| `POST /api/webhooks/deliveries/:id/redeliver` | webhooks | n/a | matrix | matrix | webhooks | webhooks (still queued) |
| `GET /api/partner/shipments` | partnerApi | n/a | partnerApi (no key, malformed, wrong secret, revoked, deactivated creator), matrix (any person's token → 401) | partnerApi (missing scope) | n/a | n/a (429: partnerApi rate limit) |
| `GET /api/partner/shipments/:id` | partnerApi | n/a | matrix | partnerApi | n/a | n/a |
| `POST /api/partner/shipments/:id/events` | partnerApi (+ idempotent retry) | partnerApi (delay without remarks) | matrix | partnerApi (missing scope) | n/a | partnerApi (forbidden transition) |
| `POST /api/shipments/:id/events` | events, idempotency (replay ×3), proofOfDelivery | events, proofOfDelivery (recipient missing, too short, on a non-delivered event) | events, matrix | events, matrix | events | events (forbidden transition, same-moment race); 422 key reused on another path: idempotency |
| `GET /api/users` | users | n/a | users, matrix | users, matrix | n/a | n/a |
| `POST /api/users` | users | users | matrix | users, matrix | n/a | users (duplicate email, same-moment race) |
| `PATCH /api/users/:id` | users | users | matrix | users, matrix | users | users (own role / own deactivation) |
| `GET /api/audit-logs` | audit | audit (unknown action/type, reversed dates, unknown param) | matrix | audit, matrix | n/a | n/a |
| `GET /api/insights` | insights (fixture values) | insights (dates, order, span, unknown key) | insights, authMatrix | n/a (all roles) | n/a | — |
| `POST /api/shipments/import` | shipmentImport | shipmentImport (file, header, rows, dryRun) | shipmentImport, authMatrix | shipmentImport, authMatrix | n/a | 413, 422 IMPORT_INVALID, 422 key reused: shipmentImport |
| `POST /api/stream/ticket` | realtime | n/a | realtime, matrix | n/a (all roles) | n/a | n/a |
| `GET /api/stream` | realtime (events for create/edit/event, viewer too; none for 409 or replay) | realtime (missing, malformed) | realtime (unknown, reused, expired ticket; deactivated user) | n/a | n/a | n/a |
| `GET /api/public/track/:code` | tracking, proofOfDelivery (flag only, no name or file) | n/a (bad codes → 404 by design) | n/a (public) | n/a | tracking (unknown, malformed, guessed) | n/a (429: tracking) |

Documents (E-04, not in the table): `documents` covers 201/400/401/403/404/409/413; `proofOfDelivery` adds `?kind=pod` 201 after delivery, 409 before it, 400 for an unknown kind, 403 for a viewer.

Other codes: 413 body too large and 429 login rate limit in `security`. No test forces a 500 (unexpected error) response.

**Unit tests:** status transition matrix — every from/to pair of F-07 (`transitions`); seed functions (`seeds`);
database pool, transactions and the test-database guard (`db`). The ETA/overdue and date helpers are only tested
through the API tests, not on their own.

**Known gap:** the "at least one active admin must remain" 409 in `users/service.js` cannot be reached through
the API today (an admin cannot change their own role, so another active admin always exists); it is a safety net.
The two-admins race that it guards against is tested (one request wins, the other gets 403).

Last checked: 2026-12-21, `npm test` → 243 passed (export added in T7.4).
