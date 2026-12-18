# Performance evidence: 10,000 shipments (T2.12)

**Requirement** (IMPLEMENTATION.md §9): `GET /api/shipments` answers in under 500 ms with 10,000 shipments, checked with `EXPLAIN (ANALYZE)`.
**Result: met.** The slowest list request took 52 ms (ETA sort, worst of 20 runs). Typical list requests take 5–7 ms. No new indexes were needed.

Measured 2026-12-17 on the developer laptop (Windows 11, local PostgreSQL 16, Node 26), data from `npm run db:seed:demo -- --count=10000 --seed=42`.

## Results

Data: 10,000 shipments, 43,841 events. PostgreSQL 16.16. 20 runs per timing after one warm-up; times are median / max.

| Case | Database time | HTTP time (API incl. auth) |
|---|---|---|
| List: default (newest first, page 1) | 1.7 ms / 2.4 ms | 6.4 ms / 7.8 ms |
| List: search "raj" | 31.9 ms / 34.3 ms | 34.9 ms / 37.4 ms |
| List: status = delayed | 1.0 ms / 1.5 ms | 4.7 ms / 9.2 ms |
| List: last 7 days | 1.4 ms / 1.7 ms | 4.9 ms / 6.7 ms |
| List: sort by ETA ascending | 41.9 ms / 49.3 ms | 44.9 ms / 46.3 ms |
| List: last page (page 500) | 39.1 ms / 41.9 ms | 41.8 ms / 44.6 ms |
| Detail: shipment + events | 0.7 ms / 1.1 ms | 4.0 ms / 6.0 ms |
| Dashboard summary (5 queries) | 5.5 ms / 7.8 ms | 5.9 ms / 13.7 ms |

- *Database time* = the repository function only (both list queries: count + page).
- *HTTP time* = a full `GET` through the Express app with Supertest, including the token check, which reads the user from the database.

## What the plans show

| Case | Plan | Why it costs what it costs | If data grows 10× |
|---|---|---|---|
| Default list, status filter, last 7 days | Index scans on `shipments_created_at_idx` / `shipments_status_idx`; count is an index-only scan | Only 20 rows are read for the page; the indexes from migration 003 are used as intended | Stays fast |
| Search `q` | Sequential scan with 4 × `ILIKE '%raj%'` (~29 ms for the count) | A pattern with a leading `%` cannot use a B-tree index, so every row is checked | Add a `pg_trgm` GIN index on the searched columns (needs the `pg_trgm` extension; Supabase supports it) and re-measure |
| Sort by ETA, last page (page 500) | Sequential scan + hash join + sort of all 10,000 rows (~40 ms) | To return 20 rows PostgreSQL must sort all of them, and it first builds the output columns (`json_build_object` for `createdBy`, `to_char` for the date) for every row: the join step takes ~36 ms of the 44 ms | Sort only ids first, then join the 20 winners ("deferred join"), or use keyset pagination for deep pages |
| Detail | Primary key + `shipment_events_shipment_time_idx` | 1 row + ~4 events | Stays fast |
| Dashboard | Index-only/partial indexes (`shipment_events_delivered_time_idx`, `shipment_events_recent_idx`, `shipments_current_location_idx`) | All five queries together ≈ 6 ms | Stays fast |

**Decision:** no index or query changes now; everything is at least 10× under the target. The two "if data grows" items are recorded as follow-ups, not built (project rule: add indexes only with EXPLAIN evidence that they are needed).

## How to reproduce

The development role cannot create databases, so this run used the test database and emptied it afterwards (`DELETE FROM shipments`, then the seeded users), leaving only the 25 hubs, as before.

```bash
cd backend
export DATABASE_URL=postgres://shiptrack@localhost:5432/shiptrack_test   # password from pgpass
npm run db:seed
npm run db:seed:demo -- --count=10000 --seed=42
LOG_LEVEL=silent node scripts/explainQueries.js > ../docs/perf/report.md
```

`scripts/explainQueries.js` is read-only: it calls the real repository functions, records the exact SQL and parameters they send, runs `EXPLAIN (ANALYZE, BUFFERS)` on each, and times real HTTP requests. It refuses to run with `NODE_ENV=production`. Do not run it against the shared development database while someone is demoing: it does not change data, but it adds load.

## Query plans (EXPLAIN (ANALYZE, BUFFERS)), as captured


### List: default (newest first, page 1) (1 of 2)

```sql
SELECT count(*)::int AS total FROM shipments s
-- params: []
```

```
Aggregate  (cost=219.28..219.30 rows=1 width=4) (actual time=0.862..0.863 rows=1 loops=1)
  Buffers: shared hit=11
  ->  Index Only Scan using shipments_status_idx on shipments s  (cost=0.29..194.28 rows=10000 width=0) (actual time=0.012..0.495 rows=10000 loops=1)
        Heap Fetches: 0
        Buffers: shared hit=11
Planning Time: 0.091 ms
Execution Time: 0.880 ms
```

### List: default (newest first, page 1) (2 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by ORDER BY s.created_at DESC, s.id DESC LIMIT $1 OFFSET $2
-- params: [20,0]
```

```
Limit  (cost=0.38..2.93 rows=20 width=159) (actual time=0.142..0.145 rows=20 loops=1)
  Buffers: shared hit=5
  ->  Incremental Sort  (cost=0.38..1276.29 rows=10000 width=159) (actual time=0.142..0.143 rows=20 loops=1)
        Sort Key: s.created_at DESC, s.id DESC
        Presorted Key: s.created_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=5
        ->  Nested Loop  (cost=0.29..826.29 rows=10000 width=159) (actual time=0.046..0.122 rows=21 loops=1)
              Join Filter: (u.id = s.created_by)
              Rows Removed by Join Filter: 14
              Buffers: shared hit=5
              ->  Index Scan using shipments_created_at_idx on shipments s  (cost=0.29..525.29 rows=10000 width=101) (actual time=0.012..0.020 rows=21 loops=1)
                    Buffers: shared hit=4
              ->  Materialize  (cost=0.00..1.00 rows=1 width=226) (actual time=0.001..0.001 rows=2 loops=21)
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.011..0.012 rows=2 loops=1)
                          Buffers: shared hit=1
Planning Time: 0.206 ms
Execution Time: 0.181 ms
```

### List: search "raj" (1 of 2)

```sql
SELECT count(*)::int AS total FROM shipments s WHERE (s.shipment_no ILIKE $1 OR s.origin ILIKE $1 OR s.destination ILIKE $1 OR s.consignee ILIKE $1)
-- params: ["%raj%"]
```

```
Aggregate  (cost=369.67..369.68 rows=1 width=4) (actual time=28.636..28.636 rows=1 loops=1)
  Buffers: shared hit=168
  ->  Seq Scan on shipments s  (cost=0.00..368.00 rows=666 width=0) (actual time=0.006..28.568 rows=665 loops=1)
        Filter: (((shipment_no)::text ~~* '%raj%'::text) OR ((origin)::text ~~* '%raj%'::text) OR ((destination)::text ~~* '%raj%'::text) OR ((consignee)::text ~~* '%raj%'::text))
        Rows Removed by Filter: 9335
        Buffers: shared hit=168
Planning Time: 0.118 ms
Execution Time: 28.650 ms
```

### List: search "raj" (2 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by WHERE (s.shipment_no ILIKE $1 OR s.origin ILIKE $1 OR s.destination ILIKE $1 OR s.consignee ILIKE $1) ORDER BY s.created_at DESC, s.id DESC LIMIT $2 OFFSET $3
-- params: ["%raj%",20,0]
```

```
Limit  (cost=1.26..21.53 rows=20 width=159) (actual time=0.774..0.777 rows=20 loops=1)
  Buffers: shared hit=8
  ->  Incremental Sort  (cost=1.26..676.24 rows=666 width=159) (actual time=0.773..0.775 rows=20 loops=1)
        Sort Key: s.created_at DESC, s.id DESC
        Presorted Key: s.created_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=8
        ->  Nested Loop  (cost=0.29..646.27 rows=666 width=159) (actual time=0.098..0.755 rows=21 loops=1)
              Join Filter: (u.id = s.created_by)
              Rows Removed by Join Filter: 11
              Buffers: shared hit=8
              ->  Index Scan using shipments_created_at_idx on shipments s  (cost=0.29..625.29 rows=666 width=101) (actual time=0.065..0.654 rows=21 loops=1)
                    Filter: (((shipment_no)::text ~~* '%raj%'::text) OR ((origin)::text ~~* '%raj%'::text) OR ((destination)::text ~~* '%raj%'::text) OR ((consignee)::text ~~* '%raj%'::text))
                    Rows Removed by Filter: 211
                    Buffers: shared hit=7
              ->  Materialize  (cost=0.00..1.00 rows=1 width=226) (actual time=0.001..0.001 rows=2 loops=21)
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.011..0.011 rows=2 loops=1)
                          Buffers: shared hit=1
Planning Time: 0.337 ms
Execution Time: 0.812 ms
```

### List: status = delayed (1 of 2)

```sql
SELECT count(*)::int AS total FROM shipments s WHERE s.status = $1
-- params: ["delayed"]
```

```
Aggregate  (cost=13.87..13.88 rows=1 width=4) (actual time=0.084..0.084 rows=1 loops=1)
  Buffers: shared hit=3
  ->  Index Only Scan using shipments_status_idx on shipments s  (cost=0.29..12.67 rows=479 width=0) (actual time=0.021..0.056 rows=479 loops=1)
        Index Cond: (status = 'delayed'::text)
        Heap Fetches: 0
        Buffers: shared hit=3
Planning Time: 0.110 ms
Execution Time: 0.113 ms
```

### List: status = delayed (2 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by WHERE s.status = $1 ORDER BY s.created_at DESC, s.id DESC LIMIT $2 OFFSET $3
-- params: ["delayed",20,0]
```

```
Limit  (cost=1.48..25.93 rows=20 width=159) (actual time=0.113..0.115 rows=20 loops=1)
  Buffers: shared hit=10
  ->  Incremental Sort  (cost=1.48..587.21 rows=479 width=159) (actual time=0.113..0.114 rows=20 loops=1)
        Sort Key: s.created_at DESC, s.id DESC
        Presorted Key: s.created_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=10
        ->  Nested Loop  (cost=0.29..565.66 rows=479 width=159) (actual time=0.049..0.103 rows=21 loops=1)
              Join Filter: (u.id = s.created_by)
              Rows Removed by Join Filter: 16
              Buffers: shared hit=10
              ->  Index Scan using shipments_created_at_idx on shipments s  (cost=0.29..550.29 rows=479 width=101) (actual time=0.027..0.051 rows=21 loops=1)
                    Filter: (status = 'delayed'::text)
                    Rows Removed by Filter: 323
                    Buffers: shared hit=9
              ->  Materialize  (cost=0.00..1.00 rows=1 width=226) (actual time=0.000..0.000 rows=2 loops=21)
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.007..0.007 rows=2 loops=1)
                          Buffers: shared hit=1
Planning Time: 0.138 ms
Execution Time: 0.135 ms
```

### List: last 7 days (1 of 2)

```sql
SELECT count(*)::int AS total FROM shipments s WHERE s.created_at >= ($2::date)::timestamp AT TIME ZONE $1 AND s.created_at < (($3::date) + 1)::timestamp AT TIME ZONE $1
-- params: ["Asia/Kolkata","2026-12-11","2026-12-17"]
```

```
Aggregate  (cost=49.55..49.56 rows=1 width=4) (actual time=0.193..0.193 rows=1 loops=1)
  Buffers: shared hit=7
  ->  Index Only Scan using shipments_created_at_idx on shipments s  (cost=0.29..46.75 rows=1123 width=0) (actual time=0.019..0.130 rows=1122 loops=1)
        Index Cond: ((created_at >= '2026-12-11 00:00:00+05:30'::timestamp with time zone) AND (created_at < '2026-12-18 00:00:00+05:30'::timestamp with time zone))
        Heap Fetches: 0
        Buffers: shared hit=7
Planning:
  Buffers: shared hit=3
Planning Time: 0.231 ms
Execution Time: 0.215 ms
```

### List: last 7 days (2 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by WHERE s.created_at >= ($2::date)::timestamp AT TIME ZONE $1 AND s.created_at < (($3::date) + 1)::timestamp AT TIME ZONE $1 ORDER BY s.created_at DESC, s.id DESC LIMIT $4 OFFSET $5
-- params: ["Asia/Kolkata","2026-12-11","2026-12-17",20,0]
```

```
Limit  (cost=0.39..3.12 rows=20 width=159) (actual time=0.188..0.190 rows=20 loops=1)
  Buffers: shared hit=5
  ->  Incremental Sort  (cost=0.39..153.97 rows=1123 width=159) (actual time=0.187..0.189 rows=20 loops=1)
        Sort Key: s.created_at DESC, s.id DESC
        Presorted Key: s.created_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=5
        ->  Nested Loop  (cost=0.29..103.44 rows=1123 width=159) (actual time=0.140..0.176 rows=21 loops=1)
              Join Filter: (u.id = s.created_by)
              Rows Removed by Join Filter: 14
              Buffers: shared hit=5
              ->  Index Scan using shipments_created_at_idx on shipments s  (cost=0.29..68.75 rows=1123 width=101) (actual time=0.010..0.015 rows=21 loops=1)
                    Index Cond: ((created_at >= '2026-12-11 00:00:00+05:30'::timestamp with time zone) AND (created_at < '2026-12-18 00:00:00+05:30'::timestamp with time zone))
                    Buffers: shared hit=4
              ->  Materialize  (cost=0.00..1.00 rows=1 width=226) (actual time=0.005..0.006 rows=2 loops=21)
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.111..0.112 rows=2 loops=1)
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=3
Planning Time: 0.144 ms
Execution Time: 0.212 ms
```

### List: sort by ETA ascending (1 of 2)

```sql
SELECT count(*)::int AS total FROM shipments s
-- params: []
```

```
Aggregate  (cost=219.28..219.30 rows=1 width=4) (actual time=1.276..1.277 rows=1 loops=1)
  Buffers: shared hit=11
  ->  Index Only Scan using shipments_status_idx on shipments s  (cost=0.29..194.28 rows=10000 width=0) (actual time=0.010..0.774 rows=10000 loops=1)
        Heap Fetches: 0
        Buffers: shared hit=11
Planning Time: 0.089 ms
Execution Time: 1.296 ms
```

### List: sort by ETA ascending (2 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by ORDER BY CASE WHEN s.status = 'delivered' THEN 0 WHEN s.expected_delivery_date IS NOT NULL THEN 1 ELSE 2 END ASC, s.expected_delivery_date ASC, s.id ASC LIMIT $1 OFFSET $2
-- params: [20,0]
```

```
Limit  (cost=736.92..736.97 rows=20 width=167) (actual time=44.423..44.427 rows=20 loops=1)
  Buffers: shared hit=169
  ->  Sort  (cost=736.92..761.92 rows=10000 width=167) (actual time=44.421..44.424 rows=20 loops=1)
        Sort Key: (CASE WHEN (s.status = 'delivered'::text) THEN 0 WHEN (s.expected_delivery_date IS NOT NULL) THEN 1 ELSE 2 END), s.expected_delivery_date, s.id
        Sort Method: top-N heapsort  Memory: 34kB
        Buffers: shared hit=169
        ->  Hash Join  (cost=1.01..470.82 rows=10000 width=167) (actual time=0.037..36.531 rows=10000 loops=1)
              Hash Cond: (s.created_by = u.id)
              Buffers: shared hit=169
              ->  Seq Scan on shipments s  (cost=0.00..268.00 rows=10000 width=101) (actual time=0.006..1.895 rows=10000 loops=1)
                    Buffers: shared hit=168
              ->  Hash  (cost=1.00..1.00 rows=1 width=226) (actual time=0.008..0.008 rows=3 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.005..0.006 rows=3 loops=1)
                          Buffers: shared hit=1
Planning Time: 0.134 ms
Execution Time: 44.457 ms
```

### List: last page (page 500) (1 of 2)

```sql
SELECT count(*)::int AS total FROM shipments s
-- params: []
```

```
Aggregate  (cost=219.28..219.30 rows=1 width=4) (actual time=1.162..1.163 rows=1 loops=1)
  Buffers: shared hit=11
  ->  Index Only Scan using shipments_status_idx on shipments s  (cost=0.29..194.28 rows=10000 width=0) (actual time=0.019..0.687 rows=10000 loops=1)
        Heap Fetches: 0
        Buffers: shared hit=11
Planning Time: 0.120 ms
Execution Time: 1.188 ms
```

### List: last page (page 500) (2 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by ORDER BY s.created_at DESC, s.id DESC LIMIT $1 OFFSET $2
-- params: [20,9980]
```

```
Limit  (cost=1135.15..1135.20 rows=20 width=159) (actual time=40.552..40.557 rows=20 loops=1)
  Buffers: shared hit=169
  ->  Sort  (cost=1110.20..1135.20 rows=10000 width=159) (actual time=39.739..40.190 rows=10000 loops=1)
        Sort Key: s.created_at DESC, s.id DESC
        Sort Method: quicksort  Memory: 2920kB
        Buffers: shared hit=169
        ->  Hash Join  (cost=1.01..445.82 rows=10000 width=159) (actual time=0.036..32.740 rows=10000 loops=1)
              Hash Cond: (s.created_by = u.id)
              Buffers: shared hit=169
              ->  Seq Scan on shipments s  (cost=0.00..268.00 rows=10000 width=101) (actual time=0.006..1.470 rows=10000 loops=1)
                    Buffers: shared hit=168
              ->  Hash  (cost=1.00..1.00 rows=1 width=226) (actual time=0.008..0.009 rows=3 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.005..0.005 rows=3 loops=1)
                          Buffers: shared hit=1
Planning Time: 0.136 ms
Execution Time: 40.942 ms
```

### Detail: shipment + events (1 of 2)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.consignee, s.weight_kg::float8 AS "weightKg", s.status, s.current_location AS "currentLocation", to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", s.created_at AS "createdAt", s.updated_at AS "updatedAt" FROM shipments s JOIN users u ON u.id = s.created_by WHERE s.id = $1
-- params: [10487]
```

```
Nested Loop  (cost=0.29..9.33 rows=1 width=151) (actual time=0.024..0.025 rows=1 loops=1)
  Join Filter: (u.id = s.created_by)
  Rows Removed by Join Filter: 1
  Buffers: shared hit=4
  ->  Index Scan using shipments_pkey on shipments s  (cost=0.29..8.30 rows=1 width=101) (actual time=0.007..0.008 rows=1 loops=1)
        Index Cond: (id = '10487'::bigint)
        Buffers: shared hit=3
  ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.004..0.004 rows=2 loops=1)
        Buffers: shared hit=1
Planning Time: 0.103 ms
Execution Time: 0.038 ms
```

### Detail: shipment + events (2 of 2)

```sql
SELECT e.id::int AS id, e.status, e.location, e.remarks, e.event_time AS "eventTime", json_build_object('id', u.id::int, 'name', u.name) AS "createdBy" FROM shipment_events e JOIN users u ON u.id = e.created_by WHERE e.shipment_id = $1 ORDER BY e.event_time DESC, e.id DESC
-- params: [10487]
```

```
Incremental Sort  (cost=3.90..14.88 rows=4 width=86) (actual time=0.025..0.025 rows=1 loops=1)
  Sort Key: e.event_time DESC, e.id DESC
  Presorted Key: e.event_time
  Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 25kB  Peak Memory: 25kB
  Buffers: shared hit=4
  ->  Nested Loop  (cost=0.29..14.70 rows=4 width=86) (actual time=0.020..0.021 rows=1 loops=1)
        Join Filter: (u.id = e.created_by)
        Rows Removed by Join Filter: 1
        Buffers: shared hit=4
        ->  Index Scan using shipment_events_shipment_time_idx on shipment_events e  (cost=0.29..13.61 rows=4 width=58) (actual time=0.010..0.010 rows=1 loops=1)
              Index Cond: (shipment_id = '10487'::bigint)
              Buffers: shared hit=3
        ->  Materialize  (cost=0.00..1.00 rows=1 width=226) (actual time=0.005..0.006 rows=2 loops=1)
              Buffers: shared hit=1
              ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.004..0.005 rows=2 loops=1)
                    Buffers: shared hit=1
Planning Time: 0.088 ms
Execution Time: 0.039 ms
```

### Dashboard summary (5 queries) (1 of 5)

```sql
SELECT status, count(*)::int AS count FROM shipments GROUP BY status
-- params: []
```

```
GroupAggregate  (cost=0.29..244.35 rows=5 width=14) (actual time=0.027..1.667 rows=5 loops=1)
  Group Key: status
  Buffers: shared hit=11
  ->  Index Only Scan using shipments_status_idx on shipments  (cost=0.29..194.28 rows=10000 width=10) (actual time=0.011..0.757 rows=10000 loops=1)
        Heap Fetches: 0
        Buffers: shared hit=11
Planning Time: 0.095 ms
Execution Time: 1.685 ms
```

### Dashboard summary (5 queries) (2 of 5)

```sql
WITH days AS ( SELECT generate_series( (now() AT TIME ZONE $1)::date - ($2::int - 1), (now() AT TIME ZONE $1)::date, interval '1 day' )::date AS day ) SELECT to_char(d.day, 'YYYY-MM-DD') AS date, count(e.id)::int AS count FROM days d LEFT JOIN shipment_events e ON e.status = $3 AND e.event_time >= d.day::timestamp AT TIME ZONE $1 AND e.event_time < (d.day + 1)::timestamp AT TIME ZONE $1 GROUP BY d.day ORDER BY d.day
-- params: ["Asia/Kolkata",14,"delivered"]
```

```
Sort  (cost=26660.90..26661.40 rows=200 width=40) (actual time=0.598..0.599 rows=14 loops=1)
  Sort Key: (((generate_series(((((now() AT TIME ZONE 'Asia/Kolkata'::text))::date - 13))::timestamp with time zone, (((now() AT TIME ZONE 'Asia/Kolkata'::text))::date)::timestamp with time zone, '1 day'::interval)))::date)
  Sort Method: quicksort  Memory: 25kB
  Buffers: shared hit=184
  ->  HashAggregate  (cost=26649.76..26653.26 rows=200 width=40) (actual time=0.583..0.590 rows=14 loops=1)
        Group Key: (((generate_series(((((now() AT TIME ZONE 'Asia/Kolkata'::text))::date - 13))::timestamp with time zone, (((now() AT TIME ZONE 'Asia/Kolkata'::text))::date)::timestamp with time zone, '1 day'::interval)))::date)
        Batches: 1  Memory Usage: 40kB
        Buffers: shared hit=184
        ->  Nested Loop Left Join  (cost=0.29..23197.54 rows=690444 width=12) (actual time=0.022..0.418 rows=1560 loops=1)
              Buffers: shared hit=184
              ->  Result  (cost=0.00..42.54 rows=1000 width=4) (actual time=0.008..0.013 rows=14 loops=1)
                    ->  ProjectSet  (cost=0.00..5.04 rows=1000 width=8) (actual time=0.007..0.010 rows=14 loops=1)
                          ->  Result  (cost=0.00..0.01 rows=1 width=0) (actual time=0.000..0.000 rows=1 loops=1)
              ->  Index Scan using shipment_events_delivered_time_idx on shipment_events e  (cost=0.29..16.26 rows=690 width=16) (actual time=0.003..0.020 rows=111 loops=14)
                    Index Cond: ((event_time >= (((((generate_series(((((now() AT TIME ZONE 'Asia/Kolkata'::text))::date - 13))::timestamp with time zone, (((now() AT TIME ZONE 'Asia/Kolkata'::text))::date)::timestamp with time zone, '1 day'::interval)))::date))::timestamp without time zone AT TIME ZONE 'Asia/Kolkata'::text)) AND (event_time < ((((((generate_series(((((now() AT TIME ZONE 'Asia/Kolkata'::text))::date - 13))::timestamp with time zone, (((now() AT TIME ZONE 'Asia/Kolkata'::text))::date)::timestamp with time zone, '1 day'::interval)))::date) + 1))::timestamp without time zone AT TIME ZONE 'Asia/Kolkata'::text)))
                    Buffers: shared hit=184
Planning Time: 0.164 ms
Execution Time: 0.633 ms
```

### Dashboard summary (5 queries) (3 of 5)

```sql
SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, (SELECT e.remarks FROM shipment_events e WHERE e.shipment_id = s.id ORDER BY e.event_time DESC, e.id DESC LIMIT 1) AS remarks FROM shipments s WHERE s.status = $1 ORDER BY s.updated_at DESC, s.id DESC LIMIT $2
-- params: ["delayed",5]
```

```
Limit  (cost=191.14..222.06 rows=5 width=561) (actual time=0.449..0.470 rows=5 loops=1)
  Buffers: shared hit=175
  ->  Result  (cost=191.14..3153.75 rows=479 width=561) (actual time=0.448..0.469 rows=5 loops=1)
        Buffers: shared hit=175
        ->  Sort  (cost=191.14..192.34 rows=479 width=45) (actual time=0.431..0.432 rows=5 loops=1)
              Sort Key: s.updated_at DESC, s.id DESC
              Sort Method: top-N heapsort  Memory: 25kB
              Buffers: shared hit=160
              ->  Bitmap Heap Scan on shipments s  (cost=8.00..183.18 rows=479 width=45) (actual time=0.058..0.296 rows=479 loops=1)
                    Recheck Cond: (status = 'delayed'::text)
                    Heap Blocks: exact=158
                    Buffers: shared hit=160
                    ->  Bitmap Index Scan on shipments_status_idx  (cost=0.00..7.88 rows=479 width=0) (actual time=0.037..0.037 rows=479 loops=1)
                          Index Cond: (status = 'delayed'::text)
                          Buffers: shared hit=2
        SubPlan 1
          ->  Limit  (cost=3.63..6.17 rows=1 width=31) (actual time=0.006..0.006 rows=1 loops=5)
                Buffers: shared hit=15
                ->  Incremental Sort  (cost=3.63..13.79 rows=4 width=31) (actual time=0.006..0.006 rows=1 loops=5)
                      Sort Key: e.event_time DESC, e.id DESC
                      Presorted Key: e.event_time
                      Full-sort Groups: 5  Sort Method: quicksort  Average Memory: 25kB  Peak Memory: 25kB
                      Buffers: shared hit=15
                      ->  Index Scan using shipment_events_shipment_time_idx on shipment_events e  (cost=0.29..13.61 rows=4 width=31) (actual time=0.003..0.004 rows=2 loops=5)
                            Index Cond: (shipment_id = s.id)
                            Buffers: shared hit=15
Planning Time: 0.225 ms
Execution Time: 0.507 ms
```

### Dashboard summary (5 queries) (4 of 5)

```sql
SELECT e.id::int AS "eventId", u.name AS "userName", s.id::int AS "shipmentId", s.shipment_no AS "shipmentNo", e.status, e.location, e.event_time AS "eventTime" FROM shipment_events e JOIN shipments s ON s.id = e.shipment_id JOIN users u ON u.id = e.created_by ORDER BY e.event_time DESC, e.id DESC LIMIT $1
-- params: [10]
```

```
Limit  (cost=0.75..2.78 rows=10 width=270) (actual time=1.123..1.126 rows=10 loops=1)
  Buffers: shared hit=565
  ->  Incremental Sort  (cost=0.75..8901.96 rows=43841 width=270) (actual time=1.122..1.124 rows=10 loops=1)
        Sort Key: e.event_time DESC, e.id DESC
        Presorted Key: e.event_time
        Full-sort Groups: 1  Sort Method: top-N heapsort  Average Memory: 27kB  Peak Memory: 27kB
        Pre-sorted Groups: 1  Sort Method: top-N heapsort  Average Memory: 27kB  Peak Memory: 27kB
        Buffers: shared hit=565
        ->  Nested Loop  (cost=0.58..6938.08 rows=43841 width=270) (actual time=0.023..0.967 rows=182 loops=1)
              Join Filter: (u.id = e.created_by)
              Rows Removed by Join Filter: 102
              Buffers: shared hit=565
              ->  Nested Loop  (cost=0.58..6060.25 rows=43841 width=60) (actual time=0.014..0.875 rows=182 loops=1)
                    Buffers: shared hit=564
                    ->  Index Scan using shipment_events_recent_idx on shipment_events e  (cost=0.29..1776.06 rows=43841 width=51) (actual time=0.007..0.070 rows=182 loops=1)
                          Buffers: shared hit=18
                    ->  Memoize  (cost=0.30..0.33 rows=1 width=17) (actual time=0.004..0.004 rows=1 loops=182)
                          Cache Key: e.shipment_id
                          Cache Mode: logical
                          Hits: 0  Misses: 182  Evictions: 0  Overflows: 0  Memory Usage: 22kB
                          Buffers: shared hit=546
                          ->  Index Scan using shipments_pkey on shipments s  (cost=0.29..0.32 rows=1 width=17) (actual time=0.002..0.002 rows=1 loops=182)
                                Index Cond: (id = e.shipment_id)
                                Buffers: shared hit=546
              ->  Materialize  (cost=0.00..1.00 rows=1 width=226) (actual time=0.000..0.000 rows=2 loops=182)
                    Buffers: shared hit=1
                    ->  Seq Scan on users u  (cost=0.00..1.00 rows=1 width=226) (actual time=0.007..0.008 rows=2 loops=1)
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=12
Planning Time: 0.195 ms
Execution Time: 1.365 ms
```

### Dashboard summary (5 queries) (5 of 5)

```sql
SELECT current_location AS hub, count(*)::int AS "activeShipments" FROM shipments WHERE status <> $1 GROUP BY current_location ORDER BY count(*) DESC, current_location LIMIT $2
-- params: ["delivered",5]
```

```
Limit  (cost=103.91..103.92 rows=5 width=20) (actual time=0.468..0.469 rows=5 loops=1)
  Buffers: shared hit=7
  ->  Sort  (cost=103.91..103.97 rows=25 width=20) (actual time=0.468..0.468 rows=5 loops=1)
        Sort Key: (count(*)) DESC, current_location
        Sort Method: top-N heapsort  Memory: 25kB
        Buffers: shared hit=7
        ->  GroupAggregate  (cost=0.28..103.49 rows=25 width=20) (actual time=0.032..0.460 rows=25 loops=1)
              Group Key: current_location
              Buffers: shared hit=7
              ->  Index Only Scan using shipments_current_location_idx on shipments  (cost=0.28..84.46 rows=3745 width=8) (actual time=0.013..0.198 rows=3745 loops=1)
                    Heap Fetches: 0
                    Buffers: shared hit=7
Planning Time: 0.097 ms
Execution Time: 0.487 ms
```
