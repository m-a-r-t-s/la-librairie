# API gateway

The single entry point of La LibrAIrie (owner: Martha). The frontend's NGINX forwards
`/api/` and `/graphql` here; nothing else is exposed outside the cluster.

For every request the gateway:

1. finds the route (`src/routes.js`); unknown paths get `404`
2. checks the JWT for protected routes with the shared helper (`src/jwtAuth.js`); `401` if missing or invalid
3. forwards the request **unchanged** (same path, body and `Authorization` header) and streams the answer back (`src/proxy.js`)
4. adds an `X-Request-Id` header (kept from the caller if present) to the request and the response
5. reports `{ requestId, service, method, path pattern, status, durationMs }` to Metrics without waiting (`src/metrics.js`)

| Path | Service | Token checked by the gateway |
|---|---|---|
| `/api/auth/*` | monolith | no |
| `/api/shelves/*`, `/api/users/*` | monolith | yes |
| `/api-docs` | monolith (Swagger UI) | no |
| `/api/books/*` | catalog-service (monolith until extracted) | no |
| `/graphql` | graphql-service | no: GraphQL checks it per field |
| `/api/recommendations/*` | recommendation-service | yes |
| `/api/ai/*` | ai-service (30 s timeout) | yes |
| `/api/stats/*` | reading-stats-service | yes |
| `/api/metrics/*` | metrics-service | yes |
| `/health` | the gateway itself | no |

Errors from the gateway itself use the shared format `{ "error": "..." }`: `401` (token), `404` (no route),
`413` (body over 1 MB), `502` (service unavailable), `504` (service did not answer in time, 15 s by default).

## Run

With Docker Compose (from `code/`): `docker compose up --build`, then the gateway is at http://localhost:8080.

Without Docker (from `code/`): `npm run dev -w backend/gateway` (needs `JWT_SECRET`; set the service URLs
to `localhost` ports, see `docker-compose.yml`).

## Environment

`PORT` (3000 in containers), `JWT_SECRET`, `MONOLITH_URL`, `CATALOG_URL`, `GRAPHQL_URL`, `RECOMMENDATION_URL`,
`AI_URL`, `READING_STATS_URL`, `METRICS_URL`, optional `UPSTREAM_TIMEOUT_MS` (15000) and `METRICS_ENABLED` (`false` to turn reporting off).
Until the Metrics service exists, reports fail quietly (one log line a minute); requests are not affected.

## Testing

Both Postman collections in `tests/` go through the gateway on port 8080, so they also test its routing and JWT check.