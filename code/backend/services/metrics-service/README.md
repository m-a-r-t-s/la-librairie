# Metrics service — Request and AI usage metrics for the dashboard. Owner: Faiz

Collects one event per request (from the gateway) and one per AI chain run (from the AI service),
and answers the admin dashboard's questions: how many requests, how many errors, how slow, and how
much AI was used (docs/contracts.md, section 7).

- **In memory, no database.** It keeps the last hour of events; a restart starts from zero, which
  is fine for a live dashboard. In Kubernetes it runs **one replica** for that reason.
- **Never in the way.** Senders don't wait for an answer (500 ms timeout, errors only logged), so
  this service being down never slows down or breaks a request.
- **Ingestion is internal.** Events go to `/internal/metrics/*` by service name. The gateway never
  routes `/internal/*`, so users can't post fake traffic through it.

## Endpoints

Full details in [`openapi.yaml`](openapi.yaml), served with Swagger UI at `/api-docs`.

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/health` | anyone | 200 `{ status, service, events }` |
| POST | `/internal/metrics/requests` | gateway | `{ requestId, service, method, path, status, durationMs, timestamp }` → 202 |
| POST | `/internal/metrics/ai` | ai-service | `{ chain, model, mock, ok, durationMs, promptTokens, completionTokens, timestamp }` → 202 |
| GET | `/api/metrics/summary?window=15m` | admin | Totals: requests, errors (5xx), client errors (4xx), error rate, per minute, average and p95 latency; the same per service; the 10 busiest paths; AI runs, failures, live vs mock, tokens, per chain |
| GET | `/api/metrics/timeseries?window=15m&bucket=10s` | admin | One point per bucket (oldest first) for the real-time chart: requests, errors, latency, AI runs and tokens |

`window` is 1m to 1h (default 15m); `bucket` is 1s to 10m (default 10s), at most 360 points.
Errors use the shared `{ error, details? }` format: 400 invalid body or query, 401 no or bad
token, 403 not an admin.

A sender's `timestamp` is used when it's within 5 minutes of this service's clock, otherwise the
time of arrival is used, so one container with a wrong clock can't scramble the chart.

## Run it

With Docker Compose it starts with the rest of the stack (from `code/`: `docker compose up --build`)
and is reachable at http://localhost:3005. The dashboard reads go through the gateway:
`GET http://localhost:8080/api/metrics/summary` with an admin token.

Without Docker:

```
cd code/backend/services/metrics-service
cp .env.example .env      # JWT_SECRET: same as the other services
npm install
npm start                 # http://localhost:3005
```

Try it:

```
curl -X POST localhost:3005/internal/metrics/requests -H 'Content-Type: application/json' \
  -d '{"service":"catalog-service","method":"GET","path":"/api/books/search","status":200,"durationMs":42}'
```

## Tests

`npm test` (Node's built-in test runner; no database or other services needed): ingestion and
validation, admin-only reads, totals per service and chain, the time window, zero-filled time
buckets, and percentiles.
