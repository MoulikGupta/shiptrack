# ShipTrack

Shipment tracking and reporting for logistics teams. Operators create shipments and log tracking events, viewers search and follow them, admins manage users and see reports. Customers can check a shipment's status with just its tracking number.

![CI](https://github.com/MoulikGupta/shiptrack/actions/workflows/ci.yml/badge.svg)

## Features

- JWT login with three roles: admin, operator, viewer
- Shipment CRUD with search, status and date filters, pagination
- Status timeline per shipment (one event per status change)
- Enforced status flow: `created → in_transit → out_for_delivery → delivered`, plus `delayed` (with a reason). Pickup is an `in_transit` event with remarks.
- Public tracking page (`/track/:shipment_no`) with no login, no internal data exposed
- Dashboard: shipments by status, deliveries per day
- CSV export of the filtered list (admin)
- Audit trail: every change records who did it and when

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React (Vite), React Router |
| Backend | Node.js, Express, Zod validation, pino logging |
| Database | PostgreSQL |
| Security | bcrypt, JWT, helmet, rate limiting, CORS allowlist |
| DevOps | Docker, docker-compose, Nginx, GitHub Actions |
| Cloud | AWS EC2, S3, CloudWatch; database on Supabase (hosted PostgreSQL) |

## Architecture

```
Browser -> Nginx (HTTPS) -> React static files
                         -> /api -> Express container -> PostgreSQL (Supabase)
                                                      -> S3 (uploads)
                                                      -> CloudWatch (logs)
```

Architecture diagram: `docs/architecture.png` (added in Week 7)

## Getting started

### Current state (Week 1)

Only the backend exists so far. It serves 30 sample shipments from `data/shipments.sample.csv`, kept in memory (PostgreSQL arrives in Week 3, login in Week 3–4).

```bash
cd backend
npm install
# optional: create ../.env with the variables in docs/ARCHITECTURE.md §8 (defaults work locally)
npm run dev                  # http://localhost:4000/api/health
npm test                     # Jest + Supertest
npm run lint
```

Count shipments per status in a CSV (Week 1 CLI):

```bash
node scripts/status-counts.js                      # uses data/shipments.sample.csv
node scripts/status-counts.js path/to/other.csv
```

Postman: import `docs/postman/shiptrack.postman_collection.json` (variable `baseUrl` defaults to `http://localhost:4000/api`).

API docs: with the backend running (`npm run dev`), open http://localhost:4000/api/docs/ — Swagger UI for `docs/openapi.yaml`. Use **Authorize** with a token from `POST /auth/login`. Not served in production.

### Full stack (from Week 5)

Prerequisites: Node LTS, Docker, Git

```bash
git clone git@github.com:MoulikGupta/shiptrack.git
cd shiptrack
# create .env with the variables in docs/ARCHITECTURE.md §8
docker compose up --build
```

- App: http://localhost
- API: http://localhost/api
- Health: http://localhost/api/health

Run without Docker:

```bash
cd backend && npm install && npm run dev
cd frontend && npm install && npm run dev
```

## Environment variables

| Variable | Description | Example |
| --- | --- | --- |
| `PORT` | API port | `4000` |
| `DATABASE_URL` | PostgreSQL connection string | `postgres://user:pass@db:5432/shiptrack` |
| `JWT_SECRET` | Token signing secret | long random string |
| `JWT_EXPIRES_IN` | Access token lifetime (a refresh cookie renews it for 7 days) | `15m` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost` |

Never commit `.env`. The full list of variables is in `docs/ARCHITECTURE.md §8`.

## Roles

| Action | Admin | Operator | Viewer |
| --- | :-: | :-: | :-: |
| View shipments, dashboard | Yes | Yes | Yes |
| Create/edit shipments, add events | Yes | Yes | No |
| Manage users | Yes | No | No |
| Export CSV | Yes | No | No |

## API

| Method and path | Purpose | Access |
| --- | --- | --- |
| POST `/api/auth/login` | Get a JWT | Public |
| POST `/api/users` | Create user | Admin |
| GET `/api/shipments` | List (pagination, search, filters) | All roles |
| POST `/api/shipments` | Create shipment | Admin, operator |
| GET `/api/shipments/:id` | Shipment with timeline | All roles |
| PUT `/api/shipments/:id` | Update details | Admin, operator |
| POST `/api/shipments/:id/events` | Add event, update status | Admin, operator |
| GET `/api/shipments/export.csv` | CSV of filtered list | Admin |
| GET `/api/track/:shipment_no` | Public status lookup | Public |
| GET `/api/dashboard/summary` | Counts and deliveries per day | All roles |
| GET `/api/health` | Health check | Public |

Errors use one format: `{ "error": { "code": "VALIDATION_ERROR", "message": "..." } }`

Postman collection: `docs/postman/shiptrack.postman_collection.json`

## Data model

- `users` (id, name, email, password_hash, role, created_at)
- `shipments` (id, shipment_no, origin, destination, consignee, weight_kg, status, created_by, created_at)
- `shipment_events` (id, shipment_id, status, location, remarks, event_time, created_by)

Indexes: `shipments(status)`, `shipments(created_at)`, `shipment_events(shipment_id, event_time)`.
Schema diagram: `docs/schema.png`

## Testing

```bash
cd backend && npm test
```

Jest for services, Supertest for API routes. Target: 60% coverage. CI runs lint, tests and Docker build on every PR.

## Deployment

CI builds images on every PR and pushes to the container registry on merge to `main`. A merge to `main` auto-deploys to EC2 over SSH. Only ports 80 and 443 are public; the database is hosted on Supabase (TLS + password).

Live URL: _added in Week 7_

## Project structure

```
shiptrack/
  backend/       Express API, migrations, seeds, tests
  frontend/      React app
  nginx/         Reverse proxy config
  docs/          Diagrams, Postman collection, weekly reports
  .github/       CI/CD workflows
  docker-compose.yml
```

## Workflow

One feature branch and one PR per task. Never commit to `main`. Commit style: `feat:`, `fix:`, `chore:`, `docs:`.

## Roadmap

- [ ] Week 1: CLI script, mini REST API
- [ ] Week 2: React UI
- [ ] Week 3: PostgreSQL, full CRUD
- [ ] Week 4: Auth, roles, dashboard
- [ ] Week 5: Docker, Nginx
- [ ] Week 6: Tests, CI/CD
- [ ] Week 7: AWS deployment
- [ ] Week 8: Monitoring, backups, demo
