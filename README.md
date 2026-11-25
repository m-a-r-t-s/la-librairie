# La LibrAIrie

**TCSS 559 – Group Project.** A book discovery and reading-tracking application.
La LibrAIrie's backend wraps the Open Library catalog with normalized, cached
results, manages users' shelves and reading history, and is designed to support an
AI Reading Concierge that uses these APIs as tools.

The backend is a modular Express monolith (Catalog, Bookshelf, and History modules,
with the Recommendation module planned for Phase III) backed by PostgreSQL, and runs in Docker.

## Services

Each service has its own folder and README with its setup, configuration, and tests.

| Service | Folder | What it does | Status |
|---|---|---|---|
| Monolith (core backend) | [`code/backend/monolith/`](code/backend/monolith/) | Auth, Bookshelf, and History REST APIs over PostgreSQL | Running (this README) |
| GraphQL service | [`code/backend/services/graphql-service/`](code/backend/services/graphql-service/) | One query for the My Shelves page, composed from the monolith and Catalog | Running: JWT, shelf queries and mutations, DataLoader, depth limit |
| AI service | [`code/backend/services/ai-service/`](code/backend/services/ai-service/) | Runs the AI chains (Reading Concierge, My Reading Year); the only service holding the LLM key | Skeleton: concierge works in mock mode |
| API gateway | [`code/backend/gateway/`](code/backend/gateway/) | Path routing, JWT check, request metrics | Running: routing, JWT check, request IDs, metrics reporting |
| Catalog service | [`code/backend/services/catalog-service/`](code/backend/services/catalog-service/) | Book search and details (Open Library, Google Books, Wikipedia); the only writer of the books cache | Running: search, details, batch lookup (Open Library); Google Books and Wikipedia planned |
| Recommendation service | [`code/backend/services/recommendation-service/`](code/backend/services/recommendation-service/) | Stores AI picks and the user's decisions | Planned |
| Reading Stats service | [`code/backend/services/reading-stats-service/`](code/backend/services/reading-stats-service/) | Per-user reading statistics | Planned |
| Metrics service | [`code/backend/services/metrics-service/`](code/backend/services/metrics-service/) | Request and AI usage metrics for the dashboard | Planned |
| Frontend | [`code/frontend/`](code/frontend/) | React app | Planned |

## Project structure

```
la-librairie/
├── code/
│   ├── package.json          npm workspaces: one `npm install` for every service
│   ├── docker-compose.yml    Local stack
│   ├── .env.example          Variables for Docker Compose
│   ├── backend/
│   │   ├── gateway/          API gateway: routing, JWT check, metrics (planned)
│   │   ├── monolith/         Express core: auth, Bookshelf, History
│   │   │   ├── app.js, routes/, controllers/, services/, helpers/, db/
│   │   │   ├── openapi.yaml  OpenAPI 3.1 specification (served at /api-docs)
│   │   │   ├── Dockerfile, .dockerignore
│   │   │   └── .env.example  Variables for running the monolith without Docker
│   │   └── services/
│   │       ├── ai-service/              AI Reading Concierge (mock mode)
│   │       ├── catalog-service/         Book search and details (openapi.yaml, Swagger UI at /api-docs)
│   │       ├── graphql-service/         GraphQL API (prototype)
│   │       ├── metrics-service/         Request and AI usage metrics (planned)
│   │       ├── reading-stats-service/   Per-user reading statistics (planned)
│   │       └── recommendation-service/  AI picks and the user's decisions (planned)
│   └── frontend/             React app (planned)
├── data/
│   ├── init/                 Schema (001), sample data (002), auth columns, and dev logins (003)
│   └── tests/                invalid_samples.sql: inserts the constraints must reject
├── tests/                    Postman collections and Newman results
├── deploy/                   Deployment instructions, screenshots, Kubernetes manifests (k8s/local, k8s/cloud)
└── docs/                     GraphQL schema, OpenAPI files, other documentation
```

## Prerequisites

- **Docker Desktop** (running)
- **Node.js 18+** and npm (only needed to run the backend outside Docker)

## 1. Configure

Both `.env` files are git-ignored; credentials are never committed or built into the image.

```
cp code/.env.example code/.env                                       # for Docker Compose
cp code/backend/monolith/.env.example code/backend/monolith/.env     # for running the monolith with npm
```

Choose a local password and use the **same** user, password, and database name in both
files (in `code/.env` it is part of `DATABASE_URL`).

| Variable | File | Purpose |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `code/.env` | Database credentials for Docker Compose |
| `DATABASE_URL` | `code/backend/monolith/.env` | PostgreSQL connection string for the backend |
| `PORT` | both | Port the API listens on (default 3000) |
| `JWT_SECRET` | both | Signs and checks login tokens; must be the same in every service. The `.env.example` value works locally; on Render or GCP use a random one: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_EXPIRES_IN` | both | Token lifetime (default `1h`) |
| `AI_MOCK`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | `code/.env` | AI service settings. `AI_MOCK=true` (the default) needs no key |

## 2. Run with Docker

From the code/ folder (all docker compose commands in this README run from there):

```
cd code
docker compose up --build -d     # build the images and start the stack
docker compose ps                # db, monolith and graphql-service running (healthy)
docker compose logs monolith     # view a service's logs
docker compose down              # stop (data is kept)
docker compose down -v           # stop AND delete the database (schema and sample data reload on next start)
```

The stack starts the database, the monolith (http://localhost:3000), the Catalog service
(http://localhost:3002) and the GraphQL service (http://localhost:4000/graphql). Every service listens on port 3000 inside Docker and reaches the
others by service name, e.g. `http://monolith:3000`.

**Planned services** (gateway, AI, Recommendation, Reading Stats, Metrics, frontend) are
already in `docker-compose.yml` but marked `profiles: [planned]`, so `docker compose up` skips them.
Owners: when your service has a Dockerfile, a `.dockerignore` and `GET /health`, delete its
`profiles` line.

**Upgrading from the Phase II stack:** the `api` service is now called `monolith`. Run
`docker compose down --remove-orphans` once, or the old container keeps port 3000.

The first start creates the database and loads `data/init/` automatically.
The API is then at **http://localhost:3000**, with interactive documentation at
**http://localhost:3000/api-docs**.

### Build and run the API image on its own

With the database running (`docker compose up -d db`):

```
docker build -t la-librairie-api code/backend/monolith
docker run --rm --init -p 3001:3000 -e PORT=3000 -e DATABASE_URL=postgres://<user>:<password>@host.docker.internal:5432/<database> la-librairie-api
```

This serves the API at http://localhost:3001. `host.docker.internal` lets the container
reach the database on your machine (Docker Desktop). The build context is code/backend/monolith/, and its .dockerignore is in the same folder.

## 3. Run the backend without Docker (for development)

Start only the database in Docker, then run the backend with automatic restarts:

```
cd code
docker compose up -d db
npm install
npm run dev -w backend/monolith
```

Stop the API container first (`docker compose stop monolith`) if it is running, since both use port 3000.

## 4. Database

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

## 5. Test the API

- **Postman collections** (in `tests/`), one per module. Each request has test scripts,
  and the bookshelf and history requests expect the sample data from `data/init/002_seed.sql`.
  Run them from the repo root with Newman, Postman's command-line runner (no install needed):

  ```
  npx newman run tests/catalog.postman_collection.json
  npx newman run tests/shelves.postman_collection.json
  npx newman run tests/history.postman_collection.json
  ```

  The shelves collection logs in, creates its own shelf, adds, updates and removes a book,
  checks the 400/401/404/409 cases, checks that a second user cannot see or change the
  shelf (404), and deletes the shelf at the end, so it can be run repeatedly.

  The collections use a `baseUrl` variable: `http://localhost:3000` (the monolith) by default,
  and `http://localhost:3002` (the Catalog service) for the catalog collection. Use
  `--env-var baseUrl=http://localhost:8080` to go through the gateway, or
  `--env-var baseUrl=https://la-librairie-api.onrender.com` to test the deployed API.
  They can also be imported into Postman (**File → Import**).
- **Swagger UI:** open http://localhost:3000/api-docs and use **Try it out**.
- **Quick checks:**

  ```
  curl http://localhost:3000/api/health
  curl "http://localhost:3002/api/books/search?q=the%20hobbit&limit=3"
  curl -i http://localhost:3002/api/books/OL45804W
  curl "http://localhost:3002/api/books?ids=OL27448W,OL82563W"
  curl "http://localhost:3000/api/users/1/history?status=read&minRating=4&excludeShelved=true"
  TOKEN=$(curl -s http://localhost:3000/api/auth/login -H 'Content-Type: application/json' -d '{"login":"reader1","password":"reader1-password"}' | jq -r .token)
  curl http://localhost:3000/api/auth/me -H "Authorization: Bearer $TOKEN"
  ```

## Endpoints and status

| Method | Path | Purpose | Status |
|---|---|---|---|
| POST | `/api/auth/register` | Create an account (role `user`) and get a token | ✅ Done |
| POST | `/api/auth/login` | Sign in with username or email; returns a JWT (1 hour) | ✅ Done |
| GET | `/api/auth/me` | The signed-in user (needs `Authorization: Bearer <token>`) | ✅ Done |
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
| GET | `/api/users/{userId}/history` | Filtered reading history across all shelves (`status`, `minRating`, `subject`, `excludeShelved`) | ✅ Done |

**Authentication.** Tokens are JWTs (HS256, issuer `la-librairie`) with the claims `sub` (user ID),
`username` and `role`. Every service checks them with the shared helper
`code/backend/monolith/helpers/jwtAuth.js`: copy it unchanged, add `jsonwebtoken`, set the same
`JWT_SECRET`, and use `requireAuth()` (any signed-in user) or `requireAuth('admin')`.
A missing, invalid or expired token returns 401; the wrong role returns 403.
Shelf routes only show the signed-in user's own shelves; another user's shelf returns 404.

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

An unknown user returns 404; no matching entries returns 200 with an empty list; an invalid
user ID or filter returns 400 with details.

**Planned for Phase III:** the
AI Reading Concierge (`POST /api/users/{userId}/recommendations` and approving or rejecting
recommendations), the frontend, an API gateway with Catalog and Recommendation as
independent services, and a Google Books fallback for catalog lookups.

## Deployment

The API is deployed on Render from code/backend/monolith/Dockerfile. See `deploy/` for the
deployment steps and configuration.

**Deployed API:** https://la-librairie-api.onrender.com
- Health check: https://la-librairie-api.onrender.com/api/health
- Interactive docs: https://la-librairie-api.onrender.com/api-docs

The free instance sleeps when idle, so the first request may take up to a minute.

### GraphQL service (prototype)

With Docker Compose it starts automatically: open http://localhost:4000/graphql.
Without Docker, from `code/` with the monolith running: `npm run dev -w backend/services/graphql-service`.
Queries about shelves need a token: in GraphiQL, add `{ "Authorization": "Bearer <token>" }` in the **Headers** tab (get a token from `POST /api/auth/login`).

## External services and credentials

- **Open Library** (book search and details): a public API that needs **no API key or login**.
  The backend calls it directly; no configuration is required.
- **PostgreSQL**: credentials come from environment variables, never from the code.
  Locally, copy `.env.example` to `code/.env` (and `code/.env.example` to `code/backend/monolith/.env.example` when running without Docker) and choose your own values. On Render, `DATABASE_URL` is set in the
  service's environment settings. `.env` files are git-ignored and never committed.
- **JWT secret:** `JWT_SECRET` is an environment variable like the database credentials. On Render
  it is set in the service's environment settings, with a different value from any local one.
- **LLM API (planned for Phase III):** its key will also be a server-side environment
  variable, never committed or sent to the browser.

## Evidence

**Docker and deployment** (`deploy/screenshots/`)
- `1-local-compose-and-health.png`: both containers running locally (database healthy) and the API answering `GET /api/health`
- `2-render-health.png`: the deployed API on Render, connected to its database
- `3-render-swagger-search.png`: a successful search request on the deployed API through Swagger UI
- `4-render-search-raw.png`: the same search opened directly in a browser, showing the raw JSON response

**API tests** (`tests/results/`)
- `newman-catalog.png`, `newman-history.png`: Newman runs against the deployed API on Render, all assertions passing
- `newman-bookshelf.png`: Newman run against the local Docker stack, all assertions passing

## AI Use Statement

Our team used AI assistants during Phase II. Claude (Anthropic) and Gemini (Google) were used 
to draft, review, and revise parts of the design document, this README and the deployment 
instructions, and the Postman test collections. Claude Code was used within our GitHub workflow 
to generate and revise backend code, tests, and documentation.

All AI-generated code and content were treated as drafts: team members reviewed and edited
them, ran the code, and verified every implemented endpoint with the Postman/Newman tests
and screenshots included in this submission. The team takes full responsibility for the
submitted work.
