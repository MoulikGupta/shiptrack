# ShipTrack — Master Product Requirements & Implementation Specification

| | |
|---|---|
| **Document status** | `APPROVED v0.2` (owner, 2026-12-16) |
| **Owner** | Moulik Gupta |
| **Mentor** | Sumit Gupta |
| **Last updated** | 2026-12-16 |
| **Companion docs** | `ARCHITECTURE.md` (DB, API, structure, infra) · `ADVANCED_TRACK.md` (production-grade extras) · `ROADMAP.md` (phases) · `../CHANGELOG.md` |

> **GATE:** No application code is written until the owner changes the status above to `APPROVED` and records it in `CHANGELOG.md`. Until then, only documentation is edited.

---

## 0. How to read this document

**Source labels** — every requirement carries one:

| Label | Meaning |
|---|---|
| `[ORIGINAL]` | Stated in the Internship Plan or Project Brief. Must not be removed or altered. |
| `[MOCKUP]` | Shown in `design/ShipTrack_UI_mockup.html` but absent from the Brief. Treated as intended UX. |
| `[ENHANCEMENT]` | Proposed here. Optional, prioritised, can be rejected by the owner. |
| `[RECOMMENDATION]` | A technical choice where the originals were silent. Recorded in §14 as an open decision until approved. |

**Priorities**

| Priority | Meaning |
|---|---|
| **P0** | Required by the Brief or the weekly acceptance criteria. The MVP. |
| **P1** | Small effort, high value, already in the mockup. Do after the week's P0 work is green. |
| **P2** | Nice to have. Only after P0 and P1 of that phase are done. |
| **P3** | Stretch. Only in Week 8 or later. |

**Rule of precedence:** each week's acceptance criteria in the Internship Plan (graded by the mentor) outrank every enhancement in this document. Never trade a P0 for a P1/P2.

---

## 1. Product overview

**Purpose** `[ORIGINAL]` — ShipTrack is a web app where logistics staff create shipments, record tracking events that update shipment status, and view reports. It is also the vehicle for an 8-week internship that teaches the full path from code to cloud: React frontend, Express API, PostgreSQL, Docker, CI/CD, AWS.

**Problem solved** — shipment status lives in spreadsheets and messages, so nobody can quickly answer "where is shipment X?", "what is delayed?" or "how many were delivered this week?". ShipTrack gives one searchable source of truth with an event history per shipment.

**Success definition** — the Brief's Definition of Done (§12) plus the mentor's final demo (15 minutes, live on AWS).

**Guiding principle** `[ORIGINAL]` — "a working, deployed app that teaches the full path from code to cloud, not a perfect product. Keep scope small and finish each layer before adding extras."

**Also a learning project.** Weekly scoring includes "working demo and understanding (answers in review)" (20%) and code quality (25%). Therefore all code must be readable by a BCA student: simple, conventional, no clever abstractions, every non-trivial decision explained in the PR description.

---

## 2. Source reconciliation (conflicts and gaps found)

Analysis of the Plan, Brief, UI mockup HTML and UI PDF. (The PDF contains only the text "Mock ui – ShipTrack"; it is unusable, the HTML mockup is the UI reference.)

### 2.1 Conflicts between sources — resolutions

| # | Conflict | Resolution |
|---|---|---|
| C-1 | Plan Week 4 says roles "admin and viewer"; Brief defines **three** roles incl. operator; mockup has a role switcher with all three. | **Three roles** (`admin`, `operator`, `viewer`). |
| C-2 | Plan Week 2 table says "React UI with mock data"; Week 2 task list says "fetch data from the Week 1 API". | **No mock adapter.** The Week 1 mini API already serves the **final** endpoint paths and response shapes from a pre-loaded in-memory store (≈30 sample shipments with events), so "mock data" is satisfied by real HTTP calls. The frontend talks only to `src/api/*`, and the contract is `docs/openapi.yaml` (A-01). Week 3 swaps the store for PostgreSQL without frontend changes. |
| C-3 | Brief: Viewer has "read-only access to shipments and the dashboard"; user-story table says *Admin* sees the dashboard; API says `/dashboard/summary` is "All roles". | Dashboard is visible to **all roles** (`D-10`). |
| C-4 | Brief has Operators creating shipments in Week 3, but auth arrives in Week 4 and `shipments.created_by` is a required FK. | **Real auth is pulled forward into Week 3; there is no auth stub.** Login, JWT, `authenticate`/`authorize` and seeded admin/operator/viewer users ship in Phase 2, so every Week 3 endpoint is protected from the start. Week 4 adds user management, rate limiting, the full role-based UI, dashboard and hardening. (A dev-only bypass is a security hazard and is not allowed.) |
| C-5 | Brief: "only ports 80 and 443 are open publicly"; Plan Week 8: deploy "over SSH or SSM". | **SSM only.** No inbound port 22 at any time; shell access via SSM Session Manager; CI deploys with GitHub OIDC + SSM Run Command (`D-13` resolved). |
| C-6 | Brief: HTTPS at Nginx; Plan: Let's Encrypt "or a load balancer, and an optional domain". Both need a domain. | **HTTPS is required for the production demo.** Use a domain (or a free `sslip.io` hostname if no domain is bought) pointing to an Elastic IP, Nginx + Let's Encrypt (certbot) with auto-renewal, HTTP→HTTPS redirect, then HSTS (`D-06` resolved). Local/dev stays HTTP. |
| C-7 | Brief: events have `status` "(picked up, in transit, delivered)"; mockup uses five statuses and labels like "Picked up", "Departed hub". | Five-value status enum shared by shipments and events (§6 F-07, `D-04`). |
| C-8 | Plan Week 6 introduces tests; tests written only then will be rushed. | `[RECOMMENDATION]` write service/API tests alongside each feature from Phase 2. Week 6 adds CI and coverage enforcement. |

### 2.2 Gaps — features implied but not specified

| # | Gap | Resolution |
|---|---|---|
| G-1 | Mockup Users page shows "Last sign-in"; schema has no such column. | Add `users.last_login_at`. |
| G-2 | Users page needs a list endpoint; Brief has only `POST /api/users`. | Add `GET /api/users`. |
| G-3 | Frontend needs to restore session and role after refresh. | Add `GET /api/auth/me`. |
| G-4 | Mockup "Create user" form has no password field. | Admin sets an initial password (`D-08`). |
| G-5 | Mockup shows ETA; schema has none. | Add nullable `shipments.expected_delivery_date` (E-07). |
| G-6 | Mockup draws maps and routes from city names; no coordinates exist. | Add `hubs` reference table with lat/lng (E-01). |
| G-7 | Mockup draws planned multi-stop routes and a segmented progress bar from a "stops" array that has no backing data. | Route = origin → event locations in order → destination (planned stops are **not** modelled). Progress bar becomes a status stepper (§7.4). |
| G-8 | Brief says "Uploads go to S3" and mockup has a Documents tab, but no upload feature or table exists. | Specified as E-04 (P2). |
| G-9 | No rule says how shipment status relates to events. | Shipment status = status of its latest event; enforced transition matrix (F-07). |
| G-10 | Mockup "Hub load %" has no capacity data. | Replace with "Active shipments by hub" (a real count). |
| G-11 | Mockup notification bell shows hard-coded "23". | Derived from the real delayed count (E-03). |
| G-12 | No bootstrap path for the first admin. | Seed script creates an admin from env vars; there is no public sign-up. |
| G-13 | No pagination/sort/response envelope or error format defined (Brief only says "consistent JSON errors"). | Defined in `ARCHITECTURE.md §6.1`. |

### 2.3 Prototype-only behaviour that must NOT be copied

The mockup is a design reference, not code to port. Do not carry over: hash routing (`#dashboard`), the role-switcher dropdown, pre-filled credentials (`password123`), hard-coded KPI numbers, hard-coded date ("Monday, 7 December 2026"), the fake barcode generator (not a valid symbology), global mutable variables, inline `onclick` handlers, and `innerHTML` string templating (XSS risk).

---

## 3. Users, roles and permissions

| Role | Description |
|---|---|
| **Admin** `[ORIGINAL]` | Manages users, creates/edits shipments, sees all reports. |
| **Operator** `[ORIGINAL]` | Creates shipments and adds tracking events. |
| **Viewer** `[ORIGINAL]` | Read-only access to shipments and the dashboard. |

### Permission matrix (backend enforcement is authoritative; UI hiding is cosmetic)

| Capability | Public | Viewer | Operator | Admin |
|---|:-:|:-:|:-:|:-:|
| Log in | ✔ | | | |
| View own profile (`/auth/me`) | | ✔ | ✔ | ✔ |
| List/search/view shipments and timelines | | ✔ | ✔ | ✔ |
| View dashboard, hubs, map | | ✔ | ✔ | ✔ |
| Create / edit shipment | | ✘ | ✔ | ✔ |
| Add tracking event | | ✘ | ✔ | ✔ |
| Upload / delete shipment documents (E-04) | | ✘ | ✔ | ✔ |
| Download documents | | ✔ | ✔ | ✔ |
| List users, create user, change role / deactivate | | ✘ | ✘ | ✔ |
| Export CSV (E-05) | | ✘ | ✘ | ✔ |
| `GET /api/health` | ✔ | ✔ | ✔ | ✔ |

Unauthenticated → `401`. Authenticated but not permitted → `403`.

---

## 4. Scope

**In scope** `[ORIGINAL]` — login, shipment CRUD, status timeline, search and filters, dashboard with counts, Docker, CI/CD, AWS deployment.
**Out of scope** `[ORIGINAL]` — payments, live GPS, mobile app, email/SMS notifications (stretch only).
**Not in scope either** `[RECOMMENDATION]` — shipment deletion (not in Brief; cancelling is out of scope), password reset by email, multi-tenancy, i18n, real-time websockets.

> The map shows a shipment's **last reported hub**, not GPS. It is consistent with "no live GPS".

### Feature index

| ID | Feature | Source | Priority | Week |
|---|---|---|---|---|
| F-01 | Authentication (login, session, logout) | ORIGINAL | P0 | 4 |
| F-02 | User management | ORIGINAL (+G-1,2) | P0 create · P1 list/role/deactivate | 4 |
| F-03 | Shipment list: search, filter, sort, paginate | ORIGINAL + MOCKUP | P0 | 2–3 |
| F-04 | Create shipment | ORIGINAL | P0 | 3 |
| F-05 | Shipment detail and timeline | ORIGINAL | P0 | 2–3 |
| F-06 | Edit shipment | ORIGINAL | P0 | 3 |
| F-07 | Add tracking event | ORIGINAL | P0 | 3 |
| F-08 | Dashboard | ORIGINAL + MOCKUP | P0 counts + chart · P1 rest | 4 |
| F-09 | Health check and app shell | ORIGINAL | P0 | 1, 5 |
| F-10 | Role-based UI and route guards | ORIGINAL | P0 | 4 |
| E-01 | Hubs reference data and city validation | ENHANCEMENT | P1 | 3 |
| E-02 | Network map (dashboard + detail) | MOCKUP | P1 | 4 |
| E-03 | Needs-attention panel and notification bell | MOCKUP | P1 panel · P2 bell | 4 |
| E-04 | Shipment documents (S3) | MOCKUP + Brief arch. | P2 | 7 |
| E-05 | CSV export | ORIGINAL (stretch) | P3 | 8 |
| E-06 | Light/dark theme with persistence | MOCKUP | P1 | 2 |
| E-07 | Expected delivery date (ETA) | MOCKUP | P1 | 3 |
| E-08 | Security hardening (rate limit, headers) | ENHANCEMENT | P0 | 4 |
| E-09 | Seed scripts incl. 10,000-row demo dataset | ORIGINAL NFR | P0 | 3 |
| E-10 | `/` keyboard shortcut for search | MOCKUP | P2 | 4 |
| E-11 | Real barcode on detail panel | MOCKUP | P3 | — |

### Advanced track

Production-grade extras (OpenAPI contract, audit log, optimistic concurrency, idempotency, public tracking page, bulk import, Playwright e2e, metrics/load tests, insights, SSE live updates, session hardening, proof of delivery, Terraform, webhooks, partner API keys, planned routes) are specified in **`ADVANCED_TRACK.md`** as items A-01…A-17. They never outrank a week's graded acceptance criteria and need mentor approval (`D-17`).

### Why each enhancement exists

| ID | Practical benefit | Cost |
|---|---|---|
| E-01 | Makes city input consistent (no "Bangalore"/"Bengaluru" variants), enables the map, and makes hub reports possible. | One small table + seed. |
| E-02 | The mockup's strongest visual and a good demo piece; shows where things are at a glance. | One SVG component reused twice. |
| E-03 | Surfaces delayed shipments, the most action-needing data, without extra tables. | One query. |
| E-04 | Gives the Brief's S3 requirement a real user-facing reason. | New table, multipart upload, presigned URLs. |
| E-06 | Mockup already has it; costs a context and CSS variables. | Tiny. |
| E-07 | Lets the list show ETA and flag overdue shipments. | One nullable column. |
| E-08 | Login endpoints are the most attacked surface; required for an honest "secure login". | Two small packages. |
| E-09 | The Brief's 500 ms target is untestable without 10k rows. | One script. |

---

## 5. User journeys

**J-1 Operator logs a new shipment.** Login → Shipments → *New shipment* → fills origin, destination, consignee, weight (optional ETA) → Save → list refreshes, toast "Shipment created", new row `SHP-xxxx` at top with status *Created* and a first timeline event.

**J-2 Operator updates progress.** Shipments → search "SHP-1042" → row opens the detail panel → Timeline tab → picks status "In transit", picks location, optional remarks → *Add event* → timeline gains an entry, status badge and stepper update, list row updates.

**J-3 Viewer investigates a late delivery.** Login → Dashboard → "Needs attention" shows a delayed shipment with its reason → click → detail panel with route map and timeline → reads remarks.

**J-4 Admin onboards a colleague.** Users → *Create user* → name, email, role, initial password → Save → user appears; colleague logs in; "Last sign-in" updates.

**J-5 Admin reports.** Dashboard → status counts and 14-day deliveries chart → Shipments → filter status *Delivered*, last 7 days → *(P3)* Export CSV.

**J-6 Session expiry.** Token expires while the user is on a page → next API call returns 401 → app clears the session, redirects to `/login?next=<path>` with toast "Session expired, please sign in again" → after login the user returns to that page.

---

## 6. Detailed feature specifications

Conventions used below: field rules are enforced **twice** — in the UI (for immediacy) and in the API with Zod (for truth). The API is authoritative. JSON uses `camelCase`; the database uses `snake_case`. Endpoint payloads are in `ARCHITECTURE.md §6`.

### F-01 Authentication — `[ORIGINAL]` P0 (Week 4)

1. **Purpose:** secure access; keep the user signed in until the token expires.
2. **Roles:** public (login); all signed-in roles (me, logout).
3. **Interaction:** Login page with Email, Password, *Sign in*. Enter submits. Button shows a spinner and is disabled while submitting. Failure shows an inline error above the button. Success stores the token, redirects to `next` (if a safe same-origin path) else `/dashboard`. *Sign out* is in the user menu: discards the token and goes to `/login`.
4. **Fields:** `email` — required, trimmed, lowercased, valid format, ≤254 chars. `password` — required, 1–128 chars, **not** trimmed. No pre-filled values. No "show password" is required (P2 optional).
5. **Logic:** look up `lower(email)`; reject if missing, inactive, or bcrypt mismatch with the **same** generic message `Invalid email or password`. When the user is missing, still run a bcrypt compare against a dummy hash (equalises timing). On success update `last_login_at`, sign JWT (HS256, claims `sub`, `role`, expiry from `JWT_EXPIRES_IN`, default 8h).
6. **API:** `POST /api/auth/login`, `GET /api/auth/me`. Every other protected route requires `Authorization: Bearer <jwt>`.
7. **DB:** `users`.
8. **Success/failure:** 200 + token · 400 invalid body · 401 bad credentials · 429 too many attempts (E-08).
9. **Edge cases:** deactivated user holding a valid token → next request returns 401 (middleware checks `is_active` in DB each request); email case differences; token tampered/expired → 401 `UNAUTHENTICATED`; `next` param pointing off-site is ignored; user opens `/login` while signed in → redirect to dashboard.
10. **Acceptance:** valid login reaches dashboard; wrong password and unknown email return identical responses; protected endpoints without a token return 401; viewer calling `POST /api/shipments` returns 403; password hash in DB starts with `$2` and no endpoint ever returns it; refresh keeps the user signed in; expired token redirects with the toast.

### F-02 User management — `[ORIGINAL]` P0 create, P1 the rest (Week 4)

1. **Purpose:** admins control who can use the app and with what role.
2. **Roles:** admin only.
3. **Interaction:** Users page: table (Name, Email, Role badge, Status, Last sign-in) + *Create user* modal. Row actions (P1): change role, deactivate/reactivate. Admin cannot deactivate or demote **themselves** and cannot remove the last active admin.
4. **Fields:** `name` required 2–100; `email` required, valid, unique case-insensitively; `password` required 8–72 chars (bcrypt limit), at least one letter and one digit; `role` one of admin/operator/viewer.
5. **Logic:** hash with bcrypt cost 12 (`bcryptjs`); `is_active` defaults true; duplicate email → 409 `CONFLICT` with field detail on `email`.
6. **API:** `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id`.
7. **DB:** `users`.
8. **Success/failure:** 201 created · 400 validation · 409 duplicate email · 403 non-admin.
9. **Edge cases:** double-click on Save must create one user (button disabled during request); duplicate email differing only by case; deactivated users cannot log in but remain referenced by shipments/events they created.
10. **Acceptance:** admin creates an operator who can log in and create shipments; non-admins get 403 and no *Users* nav link; duplicate email shows inline error under the email field; self-demotion is rejected.

### F-03 Shipment list, search, filters, sort, pagination — `[ORIGINAL]` + `[MOCKUP]` P0 (Weeks 2–3)

1. **Purpose:** find shipments quickly. Brief: "search by number, status or date range".
2. **Roles:** all.
3. **Interaction:** Shipments page. Tabs: **All / Delayed / Created today** `[MOCKUP]` (shortcuts that set filters). Filter bar: text search (number, origin, destination, consignee), status select, date-range preset select (Last 7 days / Last 3 days / Today; P1 custom range), result count "N of TOTAL shipments". Sortable column headers (Shipment, Route, Consignee, Weight, Status, ETA) toggling asc/desc with an `aria-sort` indicator. Table columns: Shipment no · Route ("Origin to Destination") · Consignee · Weight kg · Status badge · ETA. Clicking a row opens `/shipments/:id`. Pagination controls below the table (page size 20). Filters, sort and page live in the **URL query string** so refresh and links preserve them; text input is debounced 300 ms.
4. **Fields:** `q` ≤100 chars; `status` enum; `from`/`to` dates `YYYY-MM-DD`, `from ≤ to`; `page` ≥1; `pageSize` 1–100; `sortBy`, `sortDir` whitelisted.
5. **Logic:** `q` matches `ILIKE` on shipment_no, origin, destination, consignee (escape `%` and `_` in user input). Date filter applies to `created_at` interpreted in `APP_TIMEZONE`, inclusive of both days. Status sort follows lifecycle order, not alphabetical. ETA sort: delivered first (value "Done"), then by `expected_delivery_date` ascending, nulls last. Default sort `createdAt desc`.
6. **API:** `GET /api/shipments`.
7. **DB:** `shipments` (+ `users` for `createdBy` name). Indexes on `status`, `created_at` (Brief) and a composite for the common filter.
8. **Success/failure:** 200 with `data` + `meta{page,pageSize,total,totalPages}`; 400 on bad params.
9. **Edge cases:** empty results (empty state with "Clear filters" link); page beyond last page → empty `data`, correct `meta`; search with SQL wildcards; 10,000 rows (must stay under 500 ms server time, see §9); very long consignee names truncated with ellipsis and `title` tooltip; list loading → skeleton rows; API failure → error state with Retry.
10. **Acceptance:** all filters combine; refresh keeps state; sort toggles correctly; response ≤500 ms on 10k seeded rows (measured, with `EXPLAIN` output stored in `docs/perf/`); viewer sees list without create button.

### F-04 Create shipment — `[ORIGINAL]` P0 (Week 3)

1. **Purpose:** register a new consignment.
2. **Roles:** admin, operator.
3. **Interaction:** *New shipment* button (Shipments and Dashboard headers) opens a modal: Origin, Destination (type-ahead select from hubs — E-01), Consignee, Weight (kg), Expected delivery date (optional, E-07). Save / Cancel. Errors appear under each field. Success: modal closes, toast "Shipment SHP-xxxx created", list refreshes, new shipment opens in the panel.
4. **Fields:** `origin`, `destination` required, must exist in active hubs, must differ ("Destination must differ from origin"); `consignee` required 2–120, trimmed; `weightKg` required, number >0 and ≤100000, max 2 decimals; `expectedDeliveryDate` optional, ≥ today.
5. **Logic:** in one transaction: insert shipment (`shipment_no` from sequence → `SHP-1001`, `SHP-1002`…; initial `status='created'`, `current_location=origin`, `created_by` = caller) and insert the first event (`status='created'`, `location=origin`, `event_time=now()`).
6. **API:** `POST /api/shipments`.
7. **DB:** `shipments`, `shipment_events`, sequence `shipment_no_seq`.
8. **Success/failure:** 201 with created shipment · 400 · 403 for viewer.
9. **Edge cases:** double submit; two concurrent creates must never share a number (sequence guarantees); weight `0`, negative, `abc`, `1e3` → rejected; consignee containing HTML renders escaped.
10. **Acceptance:** shipment appears in list with status Created and one timeline event; viewer cannot see button and gets 403 from API; numbers are unique and increasing.

### F-05 Shipment detail and timeline — `[ORIGINAL]` P0 (Weeks 2–3)

1. **Purpose:** show everything about one shipment and its history.
2. **Roles:** all.
3. **Interaction:** Route `/shipments/:id`. Desktop: list left, detail panel right (≥900 px); mobile: panel is a full-screen view with a Back/Close button. Panel header: shipment number, status badge, Close. Body: route map (E-02), summary line ("Origin to Destination for Consignee, N kg"), status stepper, then tabs **Timeline / Details / Documents** (`[MOCKUP]`). Timeline: newest first, each entry shows status label, location, date-time, remarks. Operators/admins also see the *Add event* form at the top of the Timeline (F-07). Details tab: origin, destination, consignee, weight, created by, created on, ETA. Documents tab: E-04 (hidden until E-04 is built).
4. **Fields:** none (read-only).
5. **Logic:** timeline ordered by `event_time desc, id desc`. Times shown in the browser's local timezone with the timezone abbreviation omitted but a `title` containing ISO value.
6. **API:** `GET /api/shipments/:id` returns the shipment plus `events[]`.
7. **DB:** `shipments`, `shipment_events`, `users`, `hubs` (for map).
8. **Success/failure:** 200 · 404 `NOT_FOUND` (UI shows "Shipment not found" with a link to the list) · 400 for non-numeric id.
9. **Edge cases:** shipment with one event; invalid id in URL; deep link opened cold (must work without the list being loaded); delivered shipment (no Add-event form, a "Delivered" notice instead).
10. **Acceptance:** deep link works after hard refresh; timeline order correct; viewers have no event form.

### F-06 Edit shipment — `[ORIGINAL]` P0 (Week 3)

1. **Purpose:** correct shipment details.
2. **Roles:** admin, operator.
3. **Interaction:** *Edit* button on the Details tab turns it into a form (same fields and validation as F-04). Save/Cancel. Toast "Shipment updated".
4. **Fields:** same as F-04. **`status` and `shipmentNo` are not editable** (status changes only through events). Origin/destination cannot be changed once status is not `created` (otherwise history becomes inconsistent) — `[RECOMMENDATION]`.
5. **Logic:** partial update allowed (`PUT` accepts the full editable set; unspecified optional fields keep value); set `updated_at=now()`.
6. **API:** `PUT /api/shipments/:id`.
7. **DB:** `shipments`.
8. **Success/failure:** 200 · 400 · 403 · 404 · 409 when trying to change a locked field.
9. **Edge cases:** two users editing simultaneously — the API requires the `version` from A-03 and rejects a stale edit with `409 STALE_VERSION` (if A-03 is not yet built, last write wins and this is logged as a known limitation); attempting to send `status` in body → rejected with 400 (unknown key).
10. **Acceptance:** edits persist and show in list and detail; viewers get 403.

### F-07 Add tracking event — `[ORIGINAL]` P0 (Week 3)

1. **Purpose:** record progress; this is the only way status changes.
2. **Roles:** admin, operator.
3. **Interaction:** form in the Timeline tab: Status select, Location select (hubs), Remarks (optional; required for Delayed), *Add event*. Only statuses valid for the shipment's current status are offered. Success: timeline entry appears at top, stepper/badge update, toast "Event added to SHP-xxxx".
4. **Fields:** `status` ∈ {`in_transit`, `out_for_delivery`, `delivered`, `delayed`} (`created` is system-only); `location` must be an active hub; `remarks` ≤500 chars, **required (≥3 chars) when status is `delayed`** (the mockup shows reasons like "Awaiting replacement vehicle"); `eventTime` optional ISO timestamp, defaults to server now, must not be in the future by more than 5 minutes and must be ≥ the latest existing event time.
5. **Logic (single DB transaction):** `SELECT … FOR UPDATE` the shipment → validate transition → insert event → set `shipments.status`, `current_location`, `updated_at`. Transition matrix:

| From \ To | in_transit | out_for_delivery | delayed | delivered |
|---|:-:|:-:|:-:|:-:|
| created | ✔ | ✘ | ✘ | ✘ |
| in_transit | ✔ | ✔ | ✔ | ✔ |
| out_for_delivery | ✘ | ✘ | ✔ | ✔ |
| delayed | ✔ | ✔ | ✘ | ✘ |
| delivered | ✘ | ✘ | ✘ | ✘ |

   "Picked up" is expressed as `in_transit` with remarks (e.g. "Picked up") — `D-04`.
6. **API:** `POST /api/shipments/:id/events`.
7. **DB:** `shipment_events`, `shipments`.
8. **Success/failure:** 201 with event and updated shipment status · 400 · 403 · 404 · 409 `INVALID_STATUS_TRANSITION` (message names both statuses).
9. **Edge cases:** two operators adding events at once (row lock serialises them; the second may then fail the transition check and gets 409); event on delivered shipment; unknown hub; `eventTime` earlier than last event.
10. **Acceptance:** each valid transition works; each invalid one returns 409 and leaves data unchanged; list, detail, dashboard counts all reflect the new status; `delayed` without remarks returns 400.

### F-08 Dashboard — `[ORIGINAL]` + `[MOCKUP]` (Week 4)

1. **Purpose:** at-a-glance operational overview.
2. **Roles:** all.
3. **Interaction:** page "Network overview" with today's date (from the browser). Layout (desktop, matches mockup):
   - Header with *New shipment* (admin/operator).
   - Row 1: **Live network map** with KPI overlay (Total / In transit / Delivered / Delayed) — E-02; right column: **Needs attention** (delayed, up to 5, "View all N" → list filtered to delayed) and **Recent activity** (last 10 events) — E-03.
   - Row 2: **Deliveries, last 14 days** (area/line chart, `[ORIGINAL]` P0), **Shipments by status** (stacked bar + legend with counts, `[ORIGINAL]` P0), **Active shipments by hub** (top 5 bars, P1).
   - **P0 minimum (Plan Week 4):** status counts + one simple chart. Build these two first.
4. **Fields:** none.
5. **Logic:** counts computed in SQL (`GROUP BY status`); deliveries per day = count of `delivered` events per calendar day in `APP_TIMEZONE` for the last 14 days, zero-filled; hub load = count of non-delivered shipments grouped by `current_location`, top 5.
6. **API:** `GET /api/dashboard/summary`, `GET /api/dashboard/map` (E-02).
7. **DB:** `shipments`, `shipment_events`, `users`, `hubs`.
8. **Success/failure:** 200; any panel failure shows an inline error with Retry without breaking others (panels load from one summary call, so failure is whole-page — show a single error state).
9. **Edge cases:** no shipments (all zeros, empty chart message "No deliveries yet"); a day with zero deliveries plots as zero; very large counts use thousands separators.
10. **Acceptance:** numbers equal the sum shown in the list's status filter counts; chart has accessible text alternative (`role="img"` + `aria-label` summarising the data) and a visually hidden table or description; works in dark mode.

### F-09 Health check and app shell — `[ORIGINAL]` P0

- `GET /api/health` public → `200 {"status":"ok","db":"up","uptimeSeconds":n}`; `503` with `"db":"down"` if a `SELECT 1` fails (timeout 2s). Used by Docker `HEALTHCHECK` and the load balancer. Never exposes versions, env or stack traces.
- App shell: top bar (brand, nav: Dashboard · Shipments · Users (admin), global search, theme toggle, notification bell (E-03), user menu with name, role badge and *Sign out*), page container (max-width 1360 px). Unknown routes → NotFound page.
- **Acceptance:** `docker compose ps` shows services healthy; stopping Postgres turns the API unhealthy.

### F-10 Role-based UI and route guards — `[ORIGINAL]` P0 (Week 4)

- `RequireAuth` wrapper redirects unauthenticated users to `/login?next=…`. `RequireRole("admin")` shows a 403 page (not a blank screen) when a non-admin types `/users`.
- Buttons/forms for actions a role cannot perform are **hidden**, never merely disabled without explanation.
- The role comes from `/auth/me` response, never from anything the user can edit in storage.
- **Acceptance:** each role sees exactly the matrix in §3; direct URL access to forbidden pages is handled.

### E-01 Hubs reference data — P1 (Week 3)
Table `hubs` (name, state, lat, lng, is_active) seeded with the 25 cities from the mockup (`ARCHITECTURE.md §5.4`). `GET /api/hubs` (all roles). Origin, destination and event location values must equal an active hub name (case-sensitive match after trim). Frontend caches the list for the session and uses it for selects and map coordinates. Adding hubs via UI is out of scope (insert via migration/seed).
**Acceptance:** creating a shipment with "Bangalore" fails with a clear message; "Bengaluru" succeeds.

### E-02 Network map — P1 (Week 4)
Reusable `IndiaMap` SVG component (viewBox `0 0 460 505`, dotted-grid background, India outline path copied from `design/ShipTrack_UI_mockup.html` constant `MP`, **not retyped**). Projection: `x = (lng − 68) × 14 + 20`, `y = (37.5 − lat) × 15 + 20`. Pins coloured by status with a pulsing halo (respect `prefers-reduced-motion`); labelled major hubs always shown, others only when used.
- **Dashboard map:** up to 100 most-recently-updated non-delivered shipments; for each, solid amber line origin→current location, dashed grey line current→destination, only when ≤30 shipments are shown (otherwise pins only). Pin click → `/shipments/:id`. Tooltip: number, route, status.
- **Detail map:** full path origin → each distinct event location in time order → destination; completed segments solid amber, remaining dashed.
- Provide an `aria-label` and ensure information is also available in the list (the map is never the only way to reach data).
- API: `GET /api/dashboard/map` → `[{ id, shipmentNo, origin, destination, status, currentLocation }]`.

### E-03 Needs attention and notification bell — P1 panel, P2 bell
Needs attention = latest 5 `delayed` shipments with their latest remarks. Bell badge = count of delayed shipments (real number, hidden when 0); dropdown lists up to 5 with "View all N". No email/SMS (out of scope). Dropdown closes on Escape/outside click, is keyboard operable.

### E-04 Documents — P2 (Week 7, with S3)
- Operators/admins attach files to a shipment (invoice, proof of pickup). Allowed: PDF, JPEG, PNG; max 5 MB; max 20 per shipment. Validate MIME **and** magic bytes; sanitise file name; store under random key `shipments/<id>/<uuid>`.
- Dev: local Docker volume via a storage adapter. Prod: private S3 bucket (block public access, SSE), EC2 IAM role (no keys in env), downloads via 5-minute presigned URL.
- API: `GET /api/shipments/:id/documents`, `POST /api/shipments/:id/documents` (multipart field `file`), `GET /api/documents/:id/download-url`, `DELETE /api/documents/:id`.
- UI: Documents tab list (name, size, uploaded by/date), *Upload file* (non-viewers), delete with confirm dialog.
- Hide the tab until built. The mockup's hard-coded invoice names are placeholders.

### E-05 CSV export — P3 (Week 8)
`GET /api/shipments/export.csv` (admin), same filters as F-03 (no pagination), streamed. Columns: shipment_no, origin, destination, consignee, weight_kg, status, expected_delivery_date, created_by, created_at. Neutralise CSV injection: prefix cells starting with `=`, `+`, `-`, `@` with `'`. UI: *Export CSV* button on the list. Route must be declared before `/:id`.

### E-06 Theme — P1 (Week 2)
Light/dark via CSS variables on `:root` with `[data-theme]` override. Initial value: stored choice (`localStorage` key `shiptrack.theme`), else OS preference. Toggle in top bar. Never hard-code colours in components.

### E-07 Expected delivery date — P1 (Week 3)
Nullable `shipments.expected_delivery_date` (date). List "ETA" column: `Done` if delivered, otherwise formatted date or `—`. A non-delivered shipment past its ETA shows the date in the delayed colour with text "overdue" (not colour-only).

### E-08 Security hardening — P0 (Week 4)
`helmet`, `express-rate-limit` on login (e.g. 10 attempts / 15 min / IP+email), body size limit 100 kb (JSON), strict Zod validation with `.strict()` objects, generic auth errors, CORS disabled (same-origin via Nginx / Vite proxy). Full list in §10.

### E-09 Seed scripts — P0 (Week 3)
`npm run db:seed` (idempotent): hubs + first admin from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. `npm run db:seed:demo -- --count=10000` (refuses to run when `NODE_ENV=production`): demo operator and viewer, N shipments with plausible event histories across hubs, spread over the last 60 days, ~5% delayed, ~60% delivered. Deterministic with `--seed=<n>`.

### E-10 `/` shortcut — P2
Pressing `/` focuses the global search unless a field is focused; Escape closes panels/modals.

### E-11 Barcode — P3
The mockup's barcode is an invented pattern and is **not scannable**. Either omit, or render a real Code 128 with the small `jsbarcode` library (needs approval). Not required.

---

## 7. UI/UX implementation guidelines

Foundation: `design/ShipTrack_UI_mockup.html` (commit it unchanged to the repo). Replicate its look and structure in React; fix the issues listed in §2.3 and §7.9.

### 7.1 Layout and navigation
Fixed-height top bar (56 px, background `--ink`): brand mark + "ShipTrack", nav links (Dashboard, Shipments, Users[admin]) with a 3 px amber underline on the active link, flexible spacer, global search (260 px), theme toggle, bell, avatar circle with initials. Content: centred container `max-width: 1360px`, padding `20px 22px 30px`. Breakpoint **900 px**: single column, detail panel becomes a full-screen view, secondary table columns (Consignee, Weight) hidden, top-bar search and brand text hidden, KPI overlay becomes a horizontal strip under the map, login hero side hidden.

### 7.2 Pages
| Route | Page | Access |
|---|---|---|
| `/login` | Split screen: left hero ("Every consignment, from pickup to doorstep." + map, hidden on mobile), right sign-in form | public |
| `/dashboard` | See F-08 | all |
| `/shipments` | List + filter bar + tabs | all |
| `/shipments/:id` | List + detail panel (full screen on mobile) | all |
| `/users` | Users table + Create user modal | admin |
| `*` | Not found | all |

### 7.3 Design tokens (from the mockup — define once in `src/styles/tokens.css`)
| Token | Light | Dark |
|---|---|---|
| `--ink` (top bar) | `#1B2140` | `#1B2140` |
| `--bg` | `#ECEEF3` | `#0E1222` |
| `--sf` (surface) | `#FFFFFF` | `#171C33` |
| `--bd` (border) | `#DCE0E8` | `#2A3150` |
| `--tx` (text) | `#1B2140` | `#E8EBF5` |
| `--mu` (muted) | `#68718A` | `#98A1BC` |
| `--ac` (accent) | `#F2A100` | `#F2A100` |
| `--acs` (accent soft) | `#FFF3D6` | `#3A2F10` |
| `--hv` (hover) | `#F5F6F9` | `#121730` |

Rename to readable names in code (`--color-text`, `--color-surface` …); keep this mapping in a comment.

Status colours (same in both themes): Created `#7A8499` · In transit `#2F6FDB` · Out for delivery `#8A4FD0` · Delivered `#16946F` · Delayed `#D6402B`. Always pair colour with the text label.

Typography: **Schibsted Grotesk** 400/500/600/700, fallback `system-ui, -apple-system, 'Segoe UI', sans-serif` (self-host through `@fontsource/schibsted-grotesk` so the app works with a strict CSP and offline). Base 14 px / 1.45; page title 22 px/700; section title 15 px/600; detail panel shipment number 24 px; `font-variant-numeric: tabular-nums` everywhere.
Spacing: cards padding 16–18 px, grid gaps 16 px, controls 7 px radius, cards 10 px radius, focus ring `2px solid var(--ac)` offset 2 px. Buttons: primary = amber fill/dark text; secondary = surface fill/border.

### 7.4 Component inventory
`AppShell`, `TopBar`, `ThemeToggle`, `NotificationBell`, `UserMenu`, `StatusBadge`, `StatusStepper` (Created → In transit → Out for delivery → Delivered; Delayed shown as a flagged variant at the current step), `DataTable` (sortable headers as `<button>` with `aria-sort`), `Pagination`, `FilterBar`, `Tabs`, `Modal` (focus trap, Escape closes, `role="dialog" aria-modal="true"`, returns focus), `FormField` (label, control, error with `aria-describedby`), `Toast` (`role="status"`), `EmptyState`, `ErrorState`, `Skeleton`, `ConfirmDialog`, `IndiaMap`, `Timeline`, `KpiCard`, `AreaChart`, `StackedStatusBar`, `HorizontalBars`. Check the folder before creating anything similar.

### 7.5 States (required for every data view)
| State | Treatment |
|---|---|
| Loading | Skeletons shaped like the final content; never a blank page; no layout jump |
| Empty | Icon-less text explaining why and what to do + action (e.g. "No shipments match these filters. Clear filters") |
| Error | Plain-language message, *Retry* button, technical detail only in console |
| Success | Toast, 2.6 s, `role="status"` |
| Validation | Field-level message under the field; focus moves to first invalid field on submit |
| Forbidden / Not found | Dedicated pages with a link back |

### 7.6 Forms
Labels always visible (no placeholder-only), `autocomplete` attributes on auth fields, numeric weight uses `inputmode="decimal"`, hub fields are `<select>` or combobox over the hub list, Enter submits, submit buttons disabled and show progress while pending.

### 7.7 Responsive
Table scrolls horizontally inside its own container (`overflow-x:auto`), body never scrolls sideways. Touch targets ≥ 40 px on mobile. Map scales via `viewBox`.

### 7.8 Accessibility (WCAG 2.1 AA target)
Keyboard operable everywhere; visible focus; table rows are reachable (row contains a real link/button to open the shipment, not only `onClick` on `<tr>`); skip-to-content link; semantic landmarks (`header`, `nav`, `main`); contrast ≥ 4.5:1 for text (verify muted text and amber on white in both themes); status never conveyed by colour alone; charts have text alternatives; `prefers-reduced-motion` disables the map pulse; page `<title>` updates per route; `lang="en"`.

### 7.9 Mockup defects to fix when porting
Rows clickable but not keyboard-focusable; sortable headers are `<a>` without `href`; no focus trap in modal; theme toggle not persisted; pre-filled credentials; hash routing; role switcher; fake barcode; hard-coded numbers/dates; `innerHTML` with unescaped data; bell with fake count; "Hub load" percentages without data.

---

## 8. Technical architecture (summary)

Full detail in `ARCHITECTURE.md`. Decisions respected from the Plan: React (Vite) · Node.js + Express · PostgreSQL · Git/GitHub · Docker + docker-compose · Nginx reverse proxy · GitHub Actions · AWS free tier (EC2, RDS, S3, IAM, CloudWatch).
Recommendations added (`§14`): plain JavaScript; backend CommonJS; `pg` + SQL migrations (no ORM) so Week 3's SQL/EXPLAIN tasks are done by hand; Zod validation; Jest + Supertest backend tests; Vitest + React Testing Library frontend tests; plain CSS with design tokens (no Tailwind, no UI kit); no global state library.

Request path `[ORIGINAL]`: Browser → Nginx (HTTPS) → React static files; `/api` → Express container → PostgreSQL (Supabase-hosted in production, D-18). Uploads → S3. Logs → CloudWatch.

---

## 9. Non-functional requirements

| Area | Requirement | Source |
|---|---|---|
| Passwords | bcrypt, secrets only in environment variables | ORIGINAL |
| Validation | Every endpoint validates input; consistent JSON errors | ORIGINAL |
| Performance | `GET /api/shipments` < 500 ms with 10,000 shipments; verify with `EXPLAIN (ANALYZE)` and indexes; store evidence | ORIGINAL |
| Network | DB not reachable from the internet; only 80 and 443 public | ORIGINAL |
| Reproducibility | `docker compose up` from a fresh clone starts everything | ORIGINAL |
| Quality | CI on every PR: lint, test, build images; ≥ 60 % coverage target on backend | ORIGINAL |
| Browser support | Latest 2 versions of Chrome, Edge, Firefox, Safari | RECOMMENDATION |
| Frontend bundle | Initial JS ≤ 250 kB gzipped; route-level code splitting if exceeded | RECOMMENDATION |
| Availability | Single instance; documented as a known limitation | RECOMMENDATION |
| Time | Store UTC (`timestamptz`); display local; day bucketing uses `APP_TIMEZONE` (default `Asia/Kolkata`) | RECOMMENDATION |

## 10. Security requirements

1. Passwords: `bcryptjs`, cost 12; never logged, never returned.
2. JWT: HS256, secret from env ≥ 32 random chars, 8 h expiry, claims `sub` + `role` only; middleware re-reads the user (role, active) from the DB on each request so role changes and deactivation apply immediately.
3. All SQL parameterised (`$1…`); string-built SQL is forbidden. Dynamic `ORDER BY` columns come from a whitelist map.
4. Input: Zod `.strict()` schemas on body, query and params; reject unknown keys; trim strings.
5. Output: React escapes by default; **never** use `dangerouslySetInnerHTML`.
6. Headers: `helmet` on API; Nginx adds `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, and a CSP allowing only self (+ nothing external if the font is self-hosted).
7. Rate limiting on `/api/auth/login`; JSON body limit 100 kb; upload limit 5 MB.
8. Errors: stack traces only in non-production logs; clients get `code`, `message`, `requestId`.
9. Secrets: `.env` is git-ignored; no secrets in Docker images or CI logs; AWS access via IAM roles/OIDC, no long-lived keys in the repo.
10. Authorisation checked server-side on every route using the matrix in §3.
11. Token storage `[RECOMMENDATION D-05]`: core uses `localStorage` + Bearer header (matches the Plan); XSS mitigated by React escaping, CSP and no inline scripts. A-11 replaces it with an in-memory access token plus rotating httpOnly refresh cookie.
12. Dependencies: `npm audit` in CI (report-only at first); Dependabot enabled.
13. AWS: MFA, no root usage, IAM user/role least privilege, billing alarm USD 5, security groups per `ARCHITECTURE.md §11`.

## 11. Testing strategy

| Level | Tool | What | When |
|---|---|---|---|
| Unit | Jest | Services (transition matrix, validators, pagination maths) | alongside each feature |
| API | Jest + Supertest against a real test Postgres | Each endpoint: happy path, 400, 401, 403, 404, 409 | alongside each feature |
| Frontend | Vitest + React Testing Library | Forms (validation messages), role-based rendering, filters → URL | key components only |
| Manual | Postman collection + checklist per week | Exported collection committed to `docs/postman/` | each Friday |
| Performance | seed 10k rows + `EXPLAIN ANALYZE` | `docs/perf/list-explain.md` | Week 3 and 7 |
| CI | GitHub Actions | lint + tests + image build | Week 6 onward (earlier if easy) |

Tests use a separate database (`shiptrack_test`) that is migrated and truncated between suites; never run tests against the dev DB.

## 12. Definition of done

**Project** `[ORIGINAL]`: all user stories work on the public URL · tests pass in GitHub Actions on every PR · `docker compose up` starts the full app from a fresh clone · README covers setup, environment variables, API list and architecture diagram · final demo given to the team.

**Per task** (all must be true to mark a task `DONE`): code merged via PR · lint passes · relevant tests written and passing (command + result recorded) · feature manually exercised in the browser/Postman for happy path and one failure path · docs updated (`CHANGELOG.md`, API tables if changed) · no new console errors · no secrets committed.

## 13. Delivery plan

Phases map one-to-one onto the 8 weeks. See `ROADMAP.md`. Weekly Friday 5 PM submission: PR link + report (done, blocked, learned, next).

## 14. Open decisions register

Each is a `[RECOMMENDATION]` unless noted. The owner approves or changes it; record the outcome in `CHANGELOG.md` and update this table. The recommended option is implemented unless the owner has changed it.

| ID | Decision | Recommended | Alternative | Status |
|---|---|---|---|---|
| D-01 | Language | Plain JavaScript (+JSDoc where useful) | TypeScript | APPROVED (2026-12-16) |
| D-02 | Backend module system | CommonJS (simplest with Jest) | ESM | APPROVED (2026-12-16) |
| D-03 | DB access | `pg` + SQL migrations (`node-pg-migrate`) | Prisma | APPROVED (2026-12-16) |
| D-04 | "Picked up" event | `in_transit` + remarks | separate `picked_up` status | APPROVED (2026-12-16) |
| D-05 | Token storage | Core: `localStorage` + Bearer (matches Plan). **Upgrade:** A-11 (15-min in-memory access token + rotating httpOnly refresh cookie) once the mentor approves | httpOnly cookie only | APPROVED (2026-12-16) |
| D-06 | HTTPS/domain | **RESOLVED:** domain or `sslip.io` hostname + Elastic IP + Nginx + Let's Encrypt; owner supplies the hostname by Week 5 | ALB + ACM (A-17) | RESOLVED (v0.2) |
| D-07 | AWS runtime | EC2 + Docker Compose in a **custom VPC** (public subnet for EC2, private subnets for RDS, no NAT) | ECS Fargate + ALB (A-17, cost risk) | APPROVED (2026-12-16) |
| D-08 | New-user password | Admin enters initial password | server-generated temporary password | APPROVED (2026-12-16) |
| D-09 | Event strictness | Strict transition matrix, no back-dating, delivered is terminal | free-form status changes | APPROVED (2026-12-16) |
| D-10 | Dashboard visibility | All roles | admin only | APPROVED (2026-12-16) |
| D-11 | Cities | Validated hub list | free text | APPROVED (2026-12-16) |
| D-12 | Styling | Plain CSS + tokens | Tailwind | APPROVED (2026-12-16) |
| D-13 | Deploy channel | **RESOLVED:** SSM only, no port 22 | — | RESOLVED (v0.2) |
| D-14 | Timezone | `APP_TIMEZONE=Asia/Kolkata` | UTC | APPROVED (2026-12-16) |
| D-15 | Frontend test runner | Vitest | Jest | APPROVED (2026-12-16) |
| D-16 | Scope confirmation | Mentor (Sumit) confirms map, documents, notification bell are acceptable extras | cut E-02…E-04 | APPROVED (2026-12-16, mentor confirmed) |
| D-18 | Production database host | **Supabase (hosted PostgreSQL 16), used as a plain database only** — no Supabase Auth, auto-generated APIs or row-level security; the app keeps its own JWT auth, Express API and `node-pg-migrate` migrations. Development and tests stay on local PostgreSQL. Account set up later by the owner. | AWS RDS (previous plan) | APPROVED (owner, 2026-12-17) |
| D-17 | Advanced track (`ADVANCED_TRACK.md`) | Mentor approves Tier A (and which of Tier B); Tier C is post-internship | core only | APPROVED Tier A (2026-12-16); Tier B choices still open |

**Missing information the owner must supply before/while Phase 0:** (1) exact Node LTS version for `.nvmrc`; (2) the hostname to use for HTTPS (a bought domain, or accept `sslip.io`) — needed by Week 5; (3) AWS region (recommend `ap-south-1`) and a confirmation that current free-tier/credit terms were checked, since they change; (4) whether the repo already contains code; (5) mentor answers for D-16 and D-17; (6) preferred package manager (recommend `npm`).

## 15. Glossary

**Hub** — a named city location used for origin, destination and event locations. **Event** — one row in `shipment_events`; one per status change. **Current location** — location of the latest event. **Operator / Viewer / Admin** — roles in §3. **PR** — GitHub pull request, one per task.
