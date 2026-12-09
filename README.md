# La LibrAIrie

**TCSS 559 – Group Project.** A book discovery and reading-tracking application.
Readers search for books, organize them on shelves with a status, rating and notes, and get AI
help choosing what to read next.

Phase III turns the Phase II monolith into a **hybrid system**: a monolithic core (authentication,
shelves, reading history, admin moderation) surrounded by microservices, an API gateway, a GraphQL
service for the My Shelves page, and AI compositions. Everything runs with Docker Compose and on
Kubernetes (minikube), and one managed service runs on Google Cloud. How the services talk to each
other is agreed in [`docs/contracts.md`](docs/contracts.md).

## Services

Each service has its own folder and README with its setup, configuration, and tests.

| Service | Folder | What it does | Owner | Status |
|---|---|---|---|---|
| Monolith (core backend) | [`monolith/`](code/backend/monolith/) | JWT auth with roles, shelves, reading history, admin moderation | Martha | Running |
| API gateway | [`gateway/`](code/backend/gateway/) | Single entry point (port 8080): routing, JWT check, request IDs, metrics reporting | Martha | Running |
| GraphQL service | [`graphql-service/`](code/backend/services/graphql-service/) | One query for the My Shelves page, composed from the monolith and the Catalog; role-protected mutations | Martha | Running |
| AI service | [`ai-service/`](code/backend/services/ai-service/) | Runs the AI chains (Reading Concierge, My Reading Year); the only service holding the LLM key | Jacob | Running: concierge and My Reading Year (Groq or mock); saves picks to the Recommendation service and Reading Years to Reading Stats; reports AI usage to Metrics; Kubernetes manifest |
| Catalog service | [`catalog-service/`](code/backend/services/catalog-service/) | Book search and details (Open Library, Google Books, Wikipedia); the only writer of the books cache | Faiz (extraction: Jacob) | Running: search, details, batch lookup; timeouts and retries; Google Books fallback; Wikipedia author summaries |
| Recommendation service | [`recommendation-service/`](code/backend/services/recommendation-service/) | Stores AI picks and the user's decisions; accepting adds the book to a shelf | Jacob | Running: list, accept, reject; saves picks for the AI service |
| Reading Stats service | [`reading-stats-service/`](code/backend/services/reading-stats-service/) | Per-user reading statistics (from the monolith's history) and the saved My Reading Year | Faiz | Running: stats per year, My Reading Year cache |
| Metrics service | [`metrics-service/`](code/backend/services/metrics-service/) | Request and AI usage metrics for the dashboard, in memory | Faiz | Running: request and AI events, summary and time series (admin) |
| Frontend | [`frontend/`](code/frontend/) | React app | Faiz (My Shelves page: Martha; AI pages: Jacob) | Running: app shell, login, routes, Search, My Shelves, AI Recommendations, My Reading Year, Reading Stats and the live Analytics dashboard |
| MCP server (bonus) | [`mcp-server/`](code/backend/services/mcp-server/) | Nine of our operations as MCP tools, each one REST call through the gateway with a JWT | Martha (tools: Faiz, Jacob) | Running: stdio, tested with MCP Inspector |
| Agent (bonus) | [`agent/`](code/backend/services/agent/) | Goal-driven loop over the MCP server's tools, with a step cap, tool allowlist, confirmation before any change and a step log | Faiz | Running: Groq or mock planner; 27 tests |

## Project structure

```
la-librairie/
├── code/
│   ├── package.json          npm workspaces: one `npm install` for every service
│   ├── docker-compose.yml    Local stack
│   ├── .env.example          Variables for Docker Compose
│   ├── backend/
│   │   ├── gateway/          API gateway: routing, JWT check, request IDs, metrics
│   │   ├── monolith/         Express core: auth, Bookshelf, History, admin moderation
│   │   │   ├── app.js, routes/, controllers/, services/, helpers/, db/
│   │   │   ├── openapi.yaml  OpenAPI 3.1 specification (served at /api-docs)
│   │   │   ├── Dockerfile, .dockerignore
│   │   │   └── .env.example  Variables for running the monolith without Docker
│   │   └── services/
│   │       ├── agent/                   Reading agent (bonus): goal-driven loop over the MCP tools
│   │       ├── ai-service/              AI Reading Concierge and My Reading Year (openapi.yaml, Swagger UI at /api-docs)
│   │       ├── catalog-service/         Book search and details (openapi.yaml, Swagger UI at /api-docs)
│   │       ├── graphql-service/         GraphQL API for My Shelves
│   │       ├── mcp-server/              MCP server (bonus): nine operations as MCP tools
│   │       ├── metrics-service/         Request and AI usage metrics
│   │       ├── reading-stats-service/   Per-user reading statistics
│   │       └── recommendation-service/  AI picks and the user's decisions
│   └── frontend/             React app: app shell, login, one page per route
├── data/
│   ├── init/                 Schema (001), sample data (002), auth columns and dev logins (003)
│   └── tests/                invalid_samples.sql: inserts the constraints must reject
├── tests/                    Postman collections and Newman results (tests/results/)
├── deploy/                   deploy.txt (GCP), Render notes, screenshots, Kubernetes (k8s/local, k8s/cloud)
├── scripts/                  check-clean-clone.sh: clones, starts and tests a fresh copy
└── docs/
    ├── contracts.md          Service contracts: names, ports, JWT, errors, routes, APIs
    ├── graphql/              schema.graphql and example-queries.md
    └── openapi/              Where each service's OpenAPI file lives
```

## Prerequisites

- **Docker Desktop** (running)
- **Node.js 20.19+** (22 LTS recommended, as in the Docker images) and npm (only needed to run services or the frontend outside Docker, and for Newman)
- For Kubernetes: **minikube** and **kubectl**

## 1. Configure

Both `.env` files are git-ignored; credentials are never committed or built into the image.

```
cp code/.env.example code/.env                                       # for Docker Compose
cp code/backend/monolith/.env.example code/backend/monolith/.env     # for running the monolith with npm
```

Choose a local password and use the **same** user, password, and database name in both
files (in `code/backend/monolith/.env` it is part of `DATABASE_URL`).

| Variable | File | Purpose |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `code/.env` | Database credentials for Docker Compose |
| `DATABASE_URL` | `code/backend/monolith/.env` | PostgreSQL connection string for the backend |
| `PORT` | both | Port the API listens on (default 3000) |
| `JWT_SECRET` | both | Signs and checks login tokens; must be the same in every service. The `.env.example` value works locally; anywhere public use a random one: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_EXPIRES_IN` | both | Token lifetime (default `1h`) |
| `MONGODB_URI` | `code/.env` | **Optional.** The admin moderation log in MongoDB Atlas on Google Cloud (see `deploy/deploy.txt`). Empty: moderation actions are only logged to the console |
| `AI_MOCK`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | `code/.env` | AI service settings. `AI_MOCK=true` (the default) needs no key |

**With the defaults, no API key or cloud account is needed:** a clean clone starts with
`AI_MOCK=true` and an empty `MONGODB_URI`.

For live AI answers, add `AI_MOCK=false`, `LLM_API_KEY` and `LLM_MODEL` (e.g. `openai/gpt-oss-120b` on Groq) to `code/.env` and run `docker compose up -d`. With the mock, the Concierge and My Reading Year pages show a "Demo mode" badge.

## 2. Run with Docker

From the code/ folder (all docker compose commands in this README run from there):

```
cd code
docker compose up --build -d     # build the images and start the stack
docker compose ps                # services running (healthy)
docker compose logs monolith     # view a service's logs
docker compose down              # stop (data is kept)
docker compose down -v           # stop AND delete the database (schema and sample data reload on next start)
```

| URL | What |
|---|---|
| http://localhost:8081 | **The app** (log in as reader1 / reader1-password) |
| http://localhost:8080 | **API gateway**: the single entry point (`/api/...`, `/graphql`) |
| http://localhost:8080/graphql | GraphQL (GraphiQL in a browser) |
| http://localhost:3000/api-docs | Swagger UI for the monolith |
| http://localhost:3002/api-docs | Swagger UI for the Catalog service |
| http://localhost:3001/api-docs | Swagger UI for the AI service |
| http://localhost:3003/api-docs | Swagger UI for the Recommendation service |
| http://localhost:3000, http://localhost:3002, http://localhost:4000 | The monolith, the Catalog and GraphQL directly, for testing |

Every service listens on port 3000 inside Docker and reaches the others by service name, e.g.
`http://monolith:3000`. Host ports are only for testing a service directly.

**Upgrading from the Phase II stack:** the `api` service is now called `monolith`. Run
`docker compose down --remove-orphans` once, or the old container keeps port 3000.

### Build and run the API image on its own

With the database running (`docker compose up -d db`):

```
docker build -t la-librairie-api code/backend/monolith
docker run --rm --init -p 3001:3000 -e PORT=3000 -e JWT_SECRET=<at least 32 characters> -e DATABASE_URL=postgres://<user>:<password>@host.docker.internal:5432/<database> la-librairie-api
```

This serves the API at http://localhost:3001. `host.docker.internal` lets the container
reach the database on your machine (Docker Desktop).

## 3. Run on Kubernetes (minikube)

The manifests are in `deploy/k8s/local/` (namespace `la-librairie`). Images are built inside
minikube, and secrets come from a git-ignored `secrets.env`. The full steps, including how to add
a service from the shared template, are in [`deploy/k8s/README.md`](deploy/k8s/README.md):

```
minikube start
kubectl apply -f deploy/k8s/local/00-namespace.yaml
cp deploy/k8s/local/secrets.env.example deploy/k8s/local/secrets.env    # then fill it in
kubectl create secret generic la-librairie-secrets -n la-librairie --from-env-file=deploy/k8s/local/secrets.env
# build the images (deploy/k8s/README.md), then:
kubectl apply -f deploy/k8s/local/
kubectl get pods -n la-librairie
```

## 4. Run a service without Docker (for development)

Start only the database in Docker, then run the backend with automatic restarts:

```
cd code
docker compose up -d db
npm install
npm run dev -w backend/monolith
```

Stop the monolith container first (`docker compose stop monolith`) if it is running, since both use
port 3000. Other services work the same way, e.g. `npm run dev -w backend/services/graphql-service`.

## 5. Database

- **Schema and sample data:** `data/init/001_schema.sql`, `002_seed.sql` and `003_auth.sql`
  (password hashes and roles) run automatically when the database is first created.
  To reset and reload them: `docker compose down -v && docker compose up -d`.
  **A database created before `003_auth.sql` existed needs this reset once.**
- **Development logins** (local database only): `reader1` / `reader1-password` (role `user`) and
  `admin` / `admin-password` (role `admin`). The deployed admin account uses a different, private password.
- **Sample data** includes edge cases: a book with no authors and no cover, and an empty shelf.
- **Constraint tests:** each statement in `data/tests/invalid_samples.sql` should be rejected
  (duplicate shelf entry, rating outside 1–5, invalid status):

  ```
  docker exec -i librairie-db psql -U <user> -d <database> < data/tests/invalid_samples.sql
  ```

- **Moderation log:** stored in MongoDB Atlas when `MONGODB_URI` is set (see `deploy/deploy.txt`).

## 6. Test the API

- **Postman collections** (in `tests/`). Each request has test scripts. Run them from the repo
  root with Newman, Postman's command-line runner (no install needed):

  | Collection | Through | What it covers |
  |---|---|---|
  | `catalog.postman_collection.json` | Catalog service (3002) | Book search and details |
  | `shelves.postman_collection.json` | monolith (3000) | Shelf CRUD, 400/401/404/409, another user's shelf (404) |
  | `history.postman_collection.json` | monolith (3000) | Reading history, its filters, and who may read it (401, 404, admin) |
  | `graphql.postman_collection.json` | gateway (8080) | Every GraphQL query and mutation, roles (`FORBIDDEN`), depth limit, invalid input |
  | `admin.postman_collection.json` | gateway (8080) | Admin moderation: 401/403, rename and delete any shelf, the moderation log |
  | `reading-stats.postman_collection.json` | gateway (8080) | Reading stats per year (totals add up by month), the saved My Reading Year, 400/401/404 |
  | `metrics.postman_collection.json` | gateway (8080) | Dashboard data: summary and timeseries, window/bucket validation, admins only (401/403), `/internal` not routed |

  ```
  npx newman run tests/shelves.postman_collection.json
  npx newman run tests/graphql.postman_collection.json
  npx newman run tests/admin.postman_collection.json
  npx newman run tests/history.postman_collection.json
  npx newman run tests/reading-stats.postman_collection.json
  npx newman run tests/metrics.postman_collection.json
  ```
  - **Clean-clone check:** `scripts/check-clean-clone.sh` clones `main` (or a branch: `scripts/check-clean-clone.sh <branch>`), starts the stack with only the `.env.example` defaults, runs every collection, and removes everything again. Stop your own stack first.

  The shelves, GraphQL and admin collections create their own data and delete it at the end, so
  they can be run repeatedly. The collections use a `baseUrl` variable; to test another server, add
  `--env-var baseUrl=<url>`. They can also be imported into Postman (**File → Import**).
- **Swagger UI:** open http://localhost:3000/api-docs and use **Try it out**.
- **GraphQL examples:** [`docs/graphql/example-queries.md`](docs/graphql/example-queries.md).
- **Quick checks:**

  ```
  curl http://localhost:8080/health
  curl "http://localhost:8080/api/books/search?q=the%20hobbit&limit=3"
  curl "http://localhost:8080/api/books?ids=OL27448W,OL82563W"
  TOKEN=$(curl -s http://localhost:8080/api/auth/login -H 'Content-Type: application/json' -d '{"login":"reader1","password":"reader1-password"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
  curl http://localhost:8080/api/auth/me -H "Authorization: Bearer $TOKEN"
  curl "http://localhost:8080/api/users/1/history?status=read&minRating=4" -H "Authorization: Bearer $TOKEN"
  ```

## Endpoints and status

The monolith's REST API (full details in `code/backend/monolith/openapi.yaml` and at `/api-docs`).
Other services' endpoints are in `docs/contracts.md` and their own READMEs.

| Method | Path | Purpose | Status |
|---|---|---|---|
| POST | `/api/auth/register` | Create an account (role `user`) and get a token | ✅ Done |
| POST | `/api/auth/login` | Sign in with username or email; returns a JWT (1 hour) | ✅ Done |
| GET | `/api/auth/me` | The signed-in user (token) | ✅ Done |
| GET | `/api/health` | Server and database status | ✅ Done |
| GET | `/api/books/search` | Search Open Library; normalized, cached results (`q`, `author`, `subject`, `limit`) (Catalog service) | ✅ Done |
| GET | `/api/books/{workId}` | Book details from cache, or fetched and cached (`X-Cache: HIT/MISS`) (Catalog service) | ✅ Done |
| GET | `/api/books?ids=` | Up to 50 books in one request: `{ books, missing }` (Catalog service) | ✅ Done |
| GET | `/api/shelves` | My shelves with book counts (token) | ✅ Done |
| POST | `/api/shelves` | Create a shelf (409 if the name is taken) (token) | ✅ Done |
| GET | `/api/shelves/{shelfId}` | One of my shelves with its books (token) | ✅ Done |
| PATCH | `/api/shelves/{shelfId}` | Rename a shelf (token) | ✅ Done |
| DELETE | `/api/shelves/{shelfId}` | Delete a shelf and its entries (token) | ✅ Done |
| POST | `/api/shelves/{shelfId}/books` | Add a book to a shelf (201; 409 if already on it) (token) | ✅ Done |
| PATCH | `/api/shelves/{shelfId}/books/{workId}` | Update status, rating or notes (token) | ✅ Done |
| DELETE | `/api/shelves/{shelfId}/books/{workId}` | Remove a book from a shelf (token) | ✅ Done |
| GET | `/api/users/{userId}/history` | Filtered reading history (`status`, `minRating`, `subject`, `excludeShelved`); own history only, admins can read anyone's (token) | ✅ Done |
| GET | `/api/admin/shelves` | Every user's shelves with their owners (`search`, `limit`) (admin) | ✅ Done |
| PATCH | `/api/admin/shelves/{shelfId}` | Rename any user's shelf; recorded in the moderation log (admin) | ✅ Done |
| DELETE | `/api/admin/shelves/{shelfId}` | Delete any user's shelf; recorded in the moderation log (admin) | ✅ Done |
| GET | `/api/admin/moderation-log` | The moderation log, newest first (stored in MongoDB Atlas) (admin) | ✅ Done |

**Authentication.** Tokens are JWTs (HS256, issuer `la-librairie`) with the claims `sub` (user ID),
`username` and `role` (`user` or `admin`). Every service checks them with the shared helper
`code/backend/monolith/helpers/jwtAuth.js`: copy it unchanged, add `jsonwebtoken`, set the same
`JWT_SECRET`, and use `requireAuth()` (any signed-in user) or `requireAuth('admin')`.
A missing, invalid or expired token returns 401; the wrong role returns 403.
Users only see their own shelves and history: another user's returns 404, so the API never
reveals what exists.

### Reading history filters

`GET /api/users/{userId}/history` returns every book on the user's shelves with its shelf,
status, rating, notes, and book details, newest activity first. Book details come from our
cache, so history works even when Open Library is down. All filters are optional and combine:

| Parameter | Example | Effect |
|---|---|---|
| `status` | `read` | Only `wantToRead`, `reading`, or `read` entries |
| `minRating` | `4` | Only entries rated at least this (1–5); unrated entries are left out |
| `subject` | `fantasy` | Only books with a matching subject (case-insensitive, partial match) |
| `excludeShelved` | `true` | Also returns `excludeWorkIds`: every book on the user's shelves, so the AI concierge never recommends one the user already has |

An unknown user, or another user's history, returns 404; no matching entries returns 200 with an
empty list; an invalid user ID or filter returns 400 with details.

### GraphQL

Through the gateway at http://localhost:8080/graphql (or http://localhost:4000/graphql directly).
One `myShelves` query loads the whole My Shelves page: shelves and entries from the monolith, book
details from the Catalog, with DataLoader loading all the page's books in one batch request. Queries are limited to 6 levels
deep, every mutation is protected by role (`USER`/`ADMIN`), and admins can moderate any shelf
(`allShelves`, `moderateShelf`). Shelf queries need a token: in GraphiQL, add
`{ "Authorization": "Bearer <token>" }` in the **Headers** tab. Schema:
[`docs/graphql/schema.graphql`](docs/graphql/schema.graphql); examples with responses:
[`docs/graphql/example-queries.md`](docs/graphql/example-queries.md).

## Deployment

| Where | What | Details |
|---|---|---|
| **Google Cloud** (managed database) | MongoDB Atlas cluster hosted on GCP, storing the admin moderation log | [`deploy/deploy.txt`](deploy/deploy.txt) |
| **Kubernetes** (minikube) | The system in namespace `la-librairie` | [`deploy/k8s/README.md`](deploy/k8s/README.md) |
| **Render** (Phase II) | The monolith, from `code/backend/monolith/Dockerfile` | `deploy/DEPLOY.md` |

**Deployed monolith (Render):** https://la-librairie-api.onrender.com
- Health check: https://la-librairie-api.onrender.com/api/health
- Interactive docs: https://la-librairie-api.onrender.com/api-docs

The free instance sleeps when idle, so the first request may take up to a minute.

## External services and credentials

- **Open Library** (book search and details): a public API that needs **no API key or login**.
- **Google Books** (search fallback, descriptions, page counts) and Wikipedia (author summaries): public APIs, no key needed. `GOOGLE_BOOKS_API_KEY` (optional, in `code/.env`) raises Google's daily quota.
- **PostgreSQL**: credentials come from environment variables, never from the code. Locally, copy
  the `.env.example` files as shown above and choose your own values. On Render, `DATABASE_URL` is
  set in the service's environment settings. `.env` files are git-ignored and never committed.
- **JWT secret:** `JWT_SECRET` is an environment variable like the database credentials. On Render
  it is set in the service's environment settings, with a different value from any local one.
- **MongoDB Atlas** (moderation log, optional): `MONGODB_URI` contains a password, so it goes only
  in `code/.env` and the Kubernetes Secret (`deploy/k8s/local/secrets.env`), never in Git. The app's
  database user can only read and write data (least privilege).
- **LLM API** (AI service): the key is a server-side environment variable (`LLM_API_KEY`, a Secret
  in Kubernetes), never committed or sent to the browser. With `AI_MOCK=true` no key is needed.
  To get a free key: sign up at console.groq.com, then API Keys → Create API Key.

## Evidence

**Docker and deployment** (`deploy/screenshots/`)
- `1-local-compose-and-health.png`: the local stack running (database healthy) and the API answering `GET /api/health`
- `2-render-health.png`: the deployed API on Render, connected to its database
- `3-render-swagger-search.png`: a successful search request on the deployed API through Swagger UI
- `4-render-search-raw.png`: the same search opened directly in a browser, showing the raw JSON response
- `5-atlas-cluster-google-cloud.png`: the MongoDB Atlas cluster, hosted on Google Cloud
- `6-atlas-moderation-log.png`: moderation actions stored in Atlas
- `7-minikube-pods-and-services.png`: the whole system on minikube, 15 pods ready; only the frontend is exposed (NodePort)
- `8-minikube-app-my-shelves.png`: the app through minikube, My Shelves loaded

**API tests** (`tests/results/`)
- `newman-catalog.png`: Newman run against the deployed API on Render (Phase II)
- `newman-shelves.png`: shelf CRUD against the local stack, all assertions passing
- `newman-graphql.png`: the GraphQL collection through the gateway, all assertions passing
- `newman-admin.png`: admin moderation and the moderation log through the gateway, all assertions passing
- `newman-history.png`: reading history and its access rules (401, 404, admin) against the local stack, all assertions passing
- `newman-ai.png`: the AI service through the gateway (live mode, Groq): the Reading Concierge (picks saved as recommendations, the cached repeat, 401s and 400s) and My Reading Year (this year, the saved repeat, a year with no books, 400s, 401); 15 requests, all 43 assertions passing
- `newman-reading-stats.png`: Reading Stats through the gateway: stats per year, the saved My Reading Year, 400s, 401s and 404s; 17 requests, all 45 assertions passing
- `newman-metrics.png`: the dashboard data through the gateway: summary and time series, window and bucket validation, admins only (401, 403), /internal not routed; 15 requests, all 44 assertions passing
- `newman-recommendation.png`: the Recommendation service through the gateway: listing, accepting onto a shelf and rejecting, 400s, 401, 404s (someone else's recommendation, a shelf that isn't mine) and 409s (already decided, book already on the shelf), then cleanup; 22 requests, all 39 assertions passing

## Credits and sources

- **Course material (TCSS 559):** we built on the course tutorials and activities and adapted
  each to La LibrAIrie:
  - HTTP, Node.js and wrapping an external API (Tutorials 0–2): the Catalog's wrappers for
    Open Library, Google Books and Wikipedia.
  - Building and containerizing web APIs (Tutorial 3): our Dockerfiles and Docker Compose.
  - Resource-oriented REST APIs with CRUD, and MongoDB Atlas (Tutorials 4A and 4B, Assignment 3):
    the monolith's shelf CRUD and the moderation log in Atlas.
  - Contract-first design with OpenAPI (Tutorials 5C and 5D, Activity 6C): the OpenAPI files,
    Swagger UI and the service contracts in docs/contracts.md.
  - React (Tutorials 5A and 5B, Activity 6D): the frontend.
  - LLM-powered microservices, an API gateway and authentication (Activities 6A and 6B):
    the AI service, the gateway and JWT handling.
  - REST vs. GraphQL, and GraphQL in microservices (Activities 7A and 7B): the GraphQL service
    and the comparison in the final report.
  - Kubernetes (Activities 8A and 8B, Assignment 4): the manifests and running on minikube.
  - MCP and agents (Activities 9A and 9B): the MCP server (bonus), with `registerTool`,
    `fromJsonSchema` and the stdio transport.
- **Libraries:** Express, pg, the MongoDB Node.js driver, jsonwebtoken, swagger-ui-express, yaml,
  dotenv and cors (backend); GraphQL Yoga, graphql and DataLoader (GraphQL service); Zod (AI service);
  the MCP TypeScript SDK (`@modelcontextprotocol/server` and `client`); React, React Router, Vite and
  Fontsource (Lato, Pacifico) for the frontend.
- **External APIs:** Open Library, Google Books, the Wikipedia REST API, and Groq for the LLM.
- **Tools:** Postman and Newman, Docker, minikube, MongoDB Atlas, Render.
- **Generative AI:** see the AI Use Statement below.

## AI Use Statement

Our team used AI assistants during Phases II and III. Claude (Anthropic) and Gemini (Google) were
used to draft, review, and revise parts of the design documents, this README, the deployment
instructions, and the Postman test collections. Claude Code was used within our GitHub workflow
to generate and revise backend code, tests, and documentation.

All AI-generated code and content were treated as drafts: team members reviewed and edited
them, ran the code, and verified every implemented endpoint with the Postman/Newman tests
and screenshots included in this submission. The team takes full responsibility for the
submitted work.
