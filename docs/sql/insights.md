# Insights queries (ADVANCED_TRACK A-09)

The four SQL statements behind `GET /api/insights?from&to` live in `backend/src/modules/insights/repository.js`.
Each takes the period as two calendar dates in `APP_TIMEZONE` (default Asia/Kolkata), inclusive:
`event_time >= from 00:00 IST AND event_time < (to + 1 day) 00:00 IST`.

| Figure | Definition | SQL technique |
|---|---|---|
| On-time delivery % | Shipments whose *delivered* event falls in the period; of those with an ETA, the share delivered on or before it (delivery date in IST ≤ `expected_delivery_date`). | `count(*) FILTER (WHERE …)` |
| Lane transit time | Same delivered shipments; hours from the **first** *in transit* event to *delivered*, per origin → destination; median and 90th percentile; 10 busiest lanes. | CTEs, `min()`, `percentile_cont(0.5 / 0.9) WITHIN GROUP` |
| Hub dwell time | When two consecutive events of a shipment are at the same hub, the time between them is time spent there (created → in transit at the origin; out for delivery → delivered). Counted in the period of the later event; median per hub; 10 slowest hubs. | Window function `lag() OVER (PARTITION BY shipment_id ORDER BY event_time, id)` |
| Weekly delay rate | For each week (Monday start, IST) of the period: shipments with any event that week ("active"), and how many of them reported a delay that week. Weeks without events show 0. | `generate_series` of weeks + `LEFT JOIN`, `bool_or()` |

Percentages are computed in `insights/service.js` (one decimal; `null` when there is nothing to divide by).
The first and last week can be partial (they are cut at the period's edges).

Correctness: `backend/tests/insights.test.js` builds a 5-shipment fixture in March 2020 and checks every
figure against values worked out by hand (written in the test's comments).

## Measurements (10,000 shipments)

Measured 2026-12-21 on the developer laptop (Windows 11, local PostgreSQL 16.16, Node 26) with
`npm run db:seed:demo -- --count=10000 --seed=42` in `shiptrack_test` (emptied again afterwards; the role
cannot create a separate database), via `LOG_LEVEL=silent node scripts/explainQueries.js`. Data: 10,000
shipments, 43,841 events; period = last 90 days (covers almost all demo data, the worst case).

| Case | Database time (4 queries one after another) | HTTP time (queries run in parallel) |
|---|---|---|
| Insights, last 90 days | 146.7 ms median / 172.6 ms max | 49.5 ms median / 64.3 ms max |

Per query (`Execution Time` from the plans below): on-time 4.9 ms, lanes 25.7 ms, hub dwell 65.0 ms,
weekly delays 46.4 ms. Target in IMPLEMENTATION.md §9 is 500 ms: met with a wide margin.

**No new index.** The delivered-event queries use the existing partial index
`shipment_events_delivered_time_idx`. Hub dwell reads every event once in `(shipment_id, event_time)` order
through `shipment_events_shipment_time_idx`, because `lag()` needs each shipment's previous event even when it
lies before the period; the weekly query scans `shipment_events` because 90 days is nearly the whole table.
Follow-ups if the data grows 10×: limit the hub-dwell window to shipments that have an event in the period;
consider a summary table refreshed nightly.

## Query plans (EXPLAIN (ANALYZE, BUFFERS)), as captured

Note: the weekly-delay plan (4 of 4) was captured just before its week calculation was changed from
`date_trunc('week', <date>)` to `date_trunc('week', <timestamp>)` (so the connection's TimeZone setting cannot
matter). The change does not alter which rows are read; re-run the script to refresh the plan.

### (1 of 4)

```sql
SELECT count(*)::int AS delivered, count(*) FILTER (WHERE s.expected_delivery_date IS NOT NULL)::int AS "withEta", count(*) FILTER (WHERE (d.event_time AT TIME ZONE $1)::date <= s.expected_delivery_date)::int AS "onTime" FROM shipment_events d JOIN shipments s ON s.id = d.shipment_id WHERE d.status = $4 AND d.event_time >= $2::date::timestamp AT TIME ZONE $1 AND d.event_time < ($3::date + 1)::timestamp AT TIME ZONE $1
-- params: ["Asia/Kolkata","2026-09-23","2026-12-21","delivered"]
```

```
Aggregate  (cost=816.48..816.49 rows=1 width=12) (actual time=4.777..4.778 rows=1 loops=1)
  Buffers: shared hit=736
  ->  Hash Join  (cost=424.28..724.27 rows=6147 width=12) (actual time=1.722..3.525 rows=6255 loops=1)
        Hash Cond: (d.shipment_id = s.id)
        Buffers: shared hit=736
        ->  Index Scan using shipment_events_delivered_time_idx on shipment_events d  (cost=0.28..284.12 rows=6147 width=16) (actual time=0.024..0.968 rows=6255 loops=1)
              Index Cond: ((event_time >= '2026-09-23 00:00:00+05:30'::timestamp with time zone) AND (event_time < '2026-12-22 00:00:00+05:30'::timestamp with time zone))
              Buffers: shared hit=537
        ->  Hash  (cost=299.00..299.00 rows=10000 width=12) (actual time=1.656..1.656 rows=10000 loops=1)
              Buckets: 16384  Batches: 1  Memory Usage: 597kB
              Buffers: shared hit=199
              ->  Seq Scan on shipments s  (cost=0.00..299.00 rows=10000 width=12) (actual time=0.006..0.898 rows=10000 loops=1)
                    Buffers: shared hit=199
Planning:
  Buffers: shared hit=21
Planning Time: 0.252 ms
Execution Time: 4.856 ms
```

### (2 of 4)

```sql
WITH delivered AS ( SELECT s.id, s.origin, s.destination, d.event_time AS delivered_at FROM shipment_events d JOIN shipments s ON s.id = d.shipment_id WHERE d.status = $4 AND d.event_time >= $2::date::timestamp AT TIME ZONE $1 AND d.event_time < ($3::date + 1)::timestamp AT TIME ZONE $1 ), transit AS ( SELECT dl.origin, dl.destination, extract(epoch FROM dl.delivered_at - min(e.event_time)) / 3600 AS hours FROM delivered dl JOIN shipment_events e ON e.shipment_id = dl.id AND e.status = $5 GROUP BY dl.id, dl.origin, dl.destination, dl.delivered_at ) SELECT origin, destination, count(*)::int AS shipments, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::numeric, 1)::float8 AS "medianHours", round(percentile_cont(0.9) WITHIN GROUP (ORDER BY hours)::numeric, 1)::float8 AS "p90Hours" FROM transit GROUP BY origin, destination ORDER BY shipments DESC, origin, destination LIMIT $6
-- params: ["Asia/Kolkata","2026-09-23","2026-12-21","delivered","in_transit",10]
```

```
Limit  (cost=3573.98..3574.00 rows=10 width=36) (actual time=25.313..25.319 rows=10 loops=1)
  Buffers: shared hit=1258
  ->  Sort  (cost=3573.98..3577.03 rows=1222 width=36) (actual time=25.312..25.316 rows=10 loops=1)
        Sort Key: ((count(*))::integer) DESC, transit.origin, transit.destination
        Sort Method: top-N heapsort  Memory: 26kB
        Buffers: shared hit=1258
        ->  GroupAggregate  (cost=3324.62..3547.57 rows=1222 width=36) (actual time=22.558..25.210 rows=600 loops=1)
              Group Key: transit.origin, transit.destination
              Buffers: shared hit=1258
              ->  Sort  (cost=3324.62..3355.16 rows=12216 width=48) (actual time=22.527..22.713 rows=6255 loops=1)
                    Sort Key: transit.origin, transit.destination
                    Sort Method: quicksort  Memory: 490kB
                    Buffers: shared hit=1258
                    ->  Subquery Scan on transit  (cost=2159.42..2495.36 rows=12216 width=48) (actual time=12.544..14.808 rows=6255 loops=1)
                          Buffers: shared hit=1258
                          ->  HashAggregate  (cost=2159.42..2373.20 rows=12216 width=64) (actual time=12.541..14.495 rows=6255 loops=1)
                                Group Key: s.id, d.event_time
                                Batches: 1  Memory Usage: 1169kB
                                Buffers: shared hit=1258
                                ->  Hash Join  (cost=801.11..2067.80 rows=12216 width=40) (actual time=4.760..10.504 rows=12510 loops=1)
                                      Hash Cond: (e.shipment_id = s.id)
                                      Buffers: shared hit=1258
                                      ->  Seq Scan on shipment_events e  (cost=0.00..1070.01 rows=19873 width=16) (actual time=0.008..3.011 rows=19808 loops=1)
                                            Filter: (status = 'in_transit'::text)
                                            Rows Removed by Filter: 24033
                                            Buffers: shared hit=522
                                      ->  Hash  (cost=724.27..724.27 rows=6147 width=40) (actual time=4.727..4.729 rows=6255 loops=1)
                                            Buckets: 8192  Batches: 1  Memory Usage: 525kB
                                            Buffers: shared hit=736
                                            ->  Hash Join  (cost=424.28..724.27 rows=6147 width=40) (actual time=1.766..3.931 rows=6255 loops=1)
                                                  Hash Cond: (d.shipment_id = s.id)
                                                  Buffers: shared hit=736
                                                  ->  Index Scan using shipment_events_delivered_time_idx on shipment_events d  (cost=0.28..284.12 rows=6147 width=16) (actual time=0.010..1.148 rows=6255 loops=1)
                                                        Index Cond: ((event_time >= '2026-09-23 00:00:00+05:30'::timestamp with time zone) AND (event_time < '2026-12-22 00:00:00+05:30'::timestamp with time zone))
                                                        Buffers: shared hit=537
                                                  ->  Hash  (cost=299.00..299.00 rows=10000 width=24) (actual time=1.718..1.719 rows=10000 loops=1)
                                                        Buckets: 16384  Batches: 1  Memory Usage: 709kB
                                                        Buffers: shared hit=199
                                                        ->  Seq Scan on shipments s  (cost=0.00..299.00 rows=10000 width=24) (actual time=0.004..0.669 rows=10000 loops=1)
                                                              Buffers: shared hit=199
Planning:
  Buffers: shared hit=51
Planning Time: 0.362 ms
Execution Time: 25.730 ms
```

### (3 of 4)

```sql
WITH ordered AS ( SELECT e.location, e.event_time, lag(e.event_time) OVER w AS previous_time, lag(e.location) OVER w AS previous_location FROM shipment_events e WINDOW w AS (PARTITION BY e.shipment_id ORDER BY e.event_time, e.id) ), stays AS ( SELECT location AS hub, extract(epoch FROM event_time - previous_time) / 3600 AS hours FROM ordered WHERE previous_location = location AND event_time >= $2::date::timestamp AT TIME ZONE $1 AND event_time < ($3::date + 1)::timestamp AT TIME ZONE $1 ) SELECT hub, count(*)::int AS stays, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::numeric, 1)::float8 AS "medianHours" FROM stays GROUP BY hub ORDER BY "medianHours" DESC, hub LIMIT $4
-- params: ["Asia/Kolkata","2026-09-23","2026-12-21",10]
```

```
Limit  (cost=5546.41..5546.43 rows=10 width=20) (actual time=64.819..64.822 rows=10 loops=1)
  Buffers: shared hit=1491
  ->  Sort  (cost=5546.41..5546.47 rows=25 width=20) (actual time=64.817..64.819 rows=10 loops=1)
        Sort Key: ((round((percentile_cont('0.5'::double precision) WITHIN GROUP (ORDER BY (((EXTRACT(epoch FROM (ordered.event_time - ordered.previous_time)) / '3600'::numeric))::double precision)))::numeric, 1))::double precision) DESC, ordered.location
        Sort Method: top-N heapsort  Memory: 25kB
        Buffers: shared hit=1491
        ->  GroupAggregate  (cost=5540.92..5545.86 rows=25 width=20) (actual time=54.498..64.768 rows=25 loops=1)
              Group Key: ordered.location
              Buffers: shared hit=1491
              ->  Sort  (cost=5540.92..5541.47 rows=219 width=24) (actual time=53.812..54.869 rows=16638 loops=1)
                    Sort Key: ordered.location
                    Sort Method: quicksort  Memory: 1595kB
                    Buffers: shared hit=1491
                    ->  Subquery Scan on ordered  (cost=0.59..5532.41 rows=219 width=24) (actual time=0.032..42.249 rows=16638 loops=1)
                          Filter: ((ordered.event_time >= '2026-09-23 00:00:00+05:30'::timestamp with time zone) AND (ordered.event_time < '2026-12-22 00:00:00+05:30'::timestamp with time zone) AND ((ordered.previous_location)::text = (ordered.location)::text))
                          Rows Removed by Filter: 27203
                          Buffers: shared hit=1491
                          ->  WindowAgg  (cost=0.59..4765.19 rows=43841 width=72) (actual time=0.030..37.772 rows=43841 loops=1)
                                Buffers: shared hit=1491
                                ->  Incremental Sort  (cost=0.59..3778.77 rows=43841 width=32) (actual time=0.026..16.958 rows=43841 loops=1)
                                      Sort Key: e.shipment_id, e.event_time, e.id
                                      Presorted Key: e.shipment_id
                                      Full-sort Groups: 1298  Sort Method: quicksort  Average Memory: 26kB  Peak Memory: 26kB
                                      Buffers: shared hit=1491
                                      ->  Index Scan using shipment_events_shipment_time_idx on shipment_events e  (cost=0.29..2562.72 rows=43841 width=32) (actual time=0.013..7.677 rows=43841 loops=1)
                                            Buffers: shared hit=1491
Planning Time: 0.151 ms
Execution Time: 65.032 ms
```

### (4 of 4)

```sql
WITH weeks AS ( SELECT generate_series(date_trunc('week', $2::date), date_trunc('week', $3::date), interval '1 week')::date AS week ), activity AS ( SELECT date_trunc('week', (e.event_time AT TIME ZONE $1)::date)::date AS week, e.shipment_id, bool_or(e.status = $4) AS delayed FROM shipment_events e WHERE e.event_time >= $2::date::timestamp AT TIME ZONE $1 AND e.event_time < ($3::date + 1)::timestamp AT TIME ZONE $1 GROUP BY 1, 2 ) SELECT to_char(w.week, 'YYYY-MM-DD') AS "weekStart", count(a.shipment_id)::int AS active, count(*) FILTER (WHERE a.delayed)::int AS delayed FROM weeks w LEFT JOIN activity a ON a.week = w.week GROUP BY w.week ORDER BY w.week
-- params: ["Asia/Kolkata","2026-09-23","2026-12-21","delayed"]
```

```
GroupAggregate  (cost=7019.92..11931.22 rows=200 width=44) (actual time=41.865..45.695 rows=14 loops=1)
  Group Key: (((generate_series(date_trunc('week'::text, ('2026-09-23'::date)::timestamp with time zone), date_trunc('week'::text, ('2026-12-21'::date)::timestamp with time zone), '7 days'::interval)))::date)
  Buffers: shared hit=522
  ->  Merge Left Join  (cost=7019.92..10293.12 rows=217880 width=13) (actual time=41.851..44.425 rows=13327 loops=1)
        Merge Cond: ((((generate_series(date_trunc('week'::text, ('2026-09-23'::date)::timestamp with time zone), date_trunc('week'::text, ('2026-12-21'::date)::timestamp with time zone), '7 days'::interval)))::date) = a.week)
        Buffers: shared hit=522
        ->  Sort  (cost=79.86..82.36 rows=1000 width=4) (actual time=0.012..0.016 rows=14 loops=1)
              Sort Key: (((generate_series(date_trunc('week'::text, ('2026-09-23'::date)::timestamp with time zone), date_trunc('week'::text, ('2026-12-21'::date)::timestamp with time zone), '7 days'::interval)))::date)
              Sort Method: quicksort  Memory: 25kB
              ->  Result  (cost=0.00..30.03 rows=1000 width=4) (actual time=0.005..0.009 rows=14 loops=1)
                    ->  ProjectSet  (cost=0.00..5.03 rows=1000 width=8) (actual time=0.005..0.007 rows=14 loops=1)
                          ->  Result  (cost=0.00..0.01 rows=1 width=0) (actual time=0.000..0.001 rows=1 loops=1)
        ->  Sort  (cost=6940.06..7049.00 rows=43576 width=13) (actual time=41.835..42.559 rows=13323 loops=1)
              Sort Key: a.week
              Sort Method: quicksort  Memory: 905kB
              Buffers: shared hit=522
              ->  Subquery Scan on a  (cost=2166.04..3582.26 rows=43576 width=13) (actual time=34.766..39.416 rows=13323 loops=1)
                    Buffers: shared hit=522
                    ->  HashAggregate  (cost=2166.04..3146.50 rows=43576 width=13) (actual time=34.764..37.756 rows=13323 loops=1)
                          Group Key: (date_trunc('week'::text, (((e.event_time AT TIME ZONE 'Asia/Kolkata'::text))::date)::timestamp with time zone))::date, e.shipment_id
                          Batches: 1  Memory Usage: 2577kB
                          Buffers: shared hit=522
                          ->  Seq Scan on shipment_events e  (cost=0.00..1727.63 rows=43841 width=23) (actual time=0.013..25.128 rows=43841 loops=1)
                                Filter: ((event_time >= '2026-09-23 00:00:00+05:30'::timestamp with time zone) AND (event_time < '2026-12-22 00:00:00+05:30'::timestamp with time zone))
                                Buffers: shared hit=522
Planning:
  Buffers: shared hit=7
Planning Time: 0.186 ms
Execution Time: 46.432 ms
```
