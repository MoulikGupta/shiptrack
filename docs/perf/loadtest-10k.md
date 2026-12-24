# Load test: shipment list, 10,000 shipments, 20 users (A-08)

**Target** (ADVANCED_TRACK A-08): with 10,000 shipments, 20 virtual users browsing the list for 2 minutes, 95 % of requests are answered within 500 ms.
**Result: met.** p95 = **55.6 ms**, 0 failed requests out of 2,368, all checks passed.

Measured 2026-12-21 on the developer laptop, not on AWS: Windows 11, Intel i5-13500HX (20 threads), 16 GB, Node v26.15.0, local PostgreSQL 16, API started with `NODE_ENV=development` and `LOG_LEVEL=warn` (one process, no Nginx). k6 v2.4.0 ran on the same machine. Data: `npm run db:seed:demo -- --count=10000 --seed=42` in the `shiptrack_test` database, removed again afterwards.

## How to run it

```bash
# API with ~10,000 shipments (a test or demo database, never production):
cd backend && npm run db:seed:demo -- --count=10000 --seed=42 && npm run dev
# Load test (k6 is a separate program: https://grafana.com/docs/k6/latest/set-up/install-k6/):
k6 run -e BASE_URL=http://localhost:4000/api -e EMAIL=<user> -e PASSWORD=<password> scripts/loadtest.js
```

`scripts/loadtest.js`: 20 virtual users for 2 minutes. Each one repeats one list action, then pauses 1 s, like a person reading the page. Over the run each action is picked about equally often:
- **page**: a random page from 1 to 50, 20 rows each.
- **status**: a status filter.
- **search**: a search for a shipment number, consignee or city.
- **sort**: a random sort column on a random page.

The script signs in once in `setup()`; the 15-minute access token outlives the run. k6 fails the run (exit code ≠ 0) if any threshold is missed.

## Results

| | Requests | avg | median | p95 | max |
|---|---|---|---|---|---|
| **All list requests** | 2,368 (19.6 / s) | 16.8 ms | 4.8 ms | **55.6 ms** | 166 ms |
| page | ~590 | 4.9 ms | 3.5 ms | 6.0 ms | 115 ms |
| status filter | ~590 | 3.2 ms | 2.5 ms | 4.5 ms | 104 ms |
| search (`q`) | ~590 | 28.0 ms | 21.5 ms | 56.8 ms | 144 ms |
| sort (random column, deep page) | ~590 | 31.9 ms | 28.7 ms | 69.5 ms | 166 ms |

Failed requests: 0 %. Checks (status 200, a page of rows): 100 %. Per-action request counts are approximate (k6 reports times per tag, not counts).

A first run with the same settings (before the per-action thresholds were added) gave p95 55.1 ms and 0 failures out of 2,365 requests. The two runs agree.

**Server view** (from `/metrics` after the first run): `http_request_duration_seconds` for `GET /api/shipments` 200 counted 2,364 requests, 38.6 s in total, an average of 16.3 ms. That matches k6's average, so the time is spent in the API, not on the network. The database pool used at most 4 of its 10 connections, and 0 requests waited for one.

## What it shows

- Paging and status filters are close to free (single-digit ms): they use the indexes from T2.12 (`docs/perf/shipments-10k.md`).
- Search and sorting by any column cost the most: `ILIKE` over number, consignee and cities, and sorting 10,000 rows on unindexed columns before the `OFFSET`. They are still about 7× under the target, so no new index is justified (project rule: indexes only with `EXPLAIN` evidence of a need).
- 20 users with a 1-second pause is a light load for one Node process. The test proves the list stays fast at the size the brief asks for; it is not a capacity limit.

## Not covered

- The deployed stack (EC2 + Nginx + Supabase in Tokyo) was not tested. Hosting is planned for the end. From India, network time to Tokyo will add to every request (T6.2 measured dashboard 1.3 s from this laptop to Supabase). Re-run against the deployed API from the owner's machine, and mind data-transfer and CPU-credit costs.
- The CloudWatch dashboard and alarms (the second half of A-08) wait for the AWS deployment.
