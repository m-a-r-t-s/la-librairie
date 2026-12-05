# API documentation

Each REST service keeps its own OpenAPI 3.1 file next to its code and serves it with Swagger UI
at `/api-docs`. The GraphQL service is documented by its schema instead. How the services call
each other (names, ports, tokens, errors, timeouts) is in [`../contracts.md`](../contracts.md).

With the stack running (`docker compose up --build` in `code/`), open a Swagger UI below and use
**Try it out**. For endpoints that need a token, log in first (`POST /api/auth/login` in the
monolith's Swagger UI), then click **Authorize** and paste the token.

| Service | Owner | Specification | Swagger UI (Docker Compose) |
|---|---|---|---|
| Monolith: auth, shelves, history, admin moderation | Martha | [`code/backend/monolith/openapi.yaml`](../../code/backend/monolith/openapi.yaml) | http://localhost:3000/api-docs |
| Catalog: book search and details | Faiz | [`code/backend/services/catalog-service/openapi.yaml`](../../code/backend/services/catalog-service/openapi.yaml) | http://localhost:3002/api-docs |
| Reading Stats: statistics and My Reading Year | Faiz | [`code/backend/services/reading-stats-service/openapi.yaml`](../../code/backend/services/reading-stats-service/openapi.yaml) | http://localhost:3004/api-docs |
| Metrics: request and AI usage (admin) | Faiz | [`code/backend/services/metrics-service/openapi.yaml`](../../code/backend/services/metrics-service/openapi.yaml) | http://localhost:3005/api-docs |
| AI service: AI Reading Concierge and My Reading Year | Jacob | [`code/backend/services/ai-service/openapi.yaml`](../../code/backend/services/ai-service/openapi.yaml) | http://localhost:3001/api-docs |
| Recommendation: AI picks and the user's decisions | Jacob | [`code/backend/services/recommendation-service/openapi.yaml`](../../code/backend/services/recommendation-service/openapi.yaml) | http://localhost:3003/api-docs |
| GraphQL (not REST) | Martha | [`docs/graphql/schema.graphql`](../graphql/schema.graphql), [example queries](../graphql/example-queries.md) | GraphiQL: http://localhost:8080/graphql |

The host ports are for testing a service directly; the app and other clients go through the API
gateway on port 8080 (routes in [`../contracts.md`](../contracts.md), section 4).

**Owners:** when your service gets an OpenAPI file, add it to this table.