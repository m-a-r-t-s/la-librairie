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
| Monolith (core backend) | `code/` | Catalog, Bookshelf, and History REST APIs over PostgreSQL | Running (this README) |
| AI service | [`services/ai-service/`](services/ai-service/README.md) | Runs the AI chains (Reading Concierge, My Reading Year); the only service holding the LLM key | Skeleton: concierge works in mock mode |

## Project structure

```
la-librairie/
├── code/              Node.js/Express backend
│   ├── app.js           Express app: middleware, routes, error handling
│   ├── routes/          URI and method → controller mappings
│   ├── controllers/     Request/response handling
│   ├── services/        Business logic, Open Library client, database queries
│   ├── helpers/         Validation, error classes, error-handling middleware
│   ├── db/pool.js       PostgreSQL connection pool
│   ├── openapi.yaml     OpenAPI 3.1 specification (served at /api-docs)
│   └── .env.example     Variables for running the backend without Docker
├── services/          Phase III services, one folder each
│   ├── ai-service/      AI service (Node.js/Express): see services/ai-service/README.md
│   └── graphql-service/ GraphQL service (myShelves from the monolith + Catalog)
├── data/
│   ├── init/            Schema (001_schema.sql) and sample data (002_seed.sql)
│   └── tests/           invalid_samples.sql: inserts the constraints must reject
├── tests/             Exported Postman collections (one per module)
├── deploy/            Dockerfile, Docker ignore rules, deployment instructions
├── docker-compose.yml Local stack: PostgreSQL + API
└── .env.example       Variables for Docker Compose
```

## Prerequisites

- **Docker Desktop** (running)
- **Node.js 18+** and npm (only needed to run the backend outside Docker)

## 1. Configure

Both `.env` files are git-ignored; credentials are never committed or built into the image.

```
cp .env.example .env              # for Docker Compose
cp code/.env.example code/.env    # for running the backend with npm
```

Choose a local password and use the **same** user, password, and database name in both
files (in `code/.env` it is part of `DATABASE_URL`).

| Variable | File | Purpose |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `.env` | Database credentials for Docker Compose |
| `DATABASE_URL` | `code/.env` | PostgreSQL connection string for the backend |
| `PORT` | both | Port the API listens on (default 3000) |

## 2. Run with Docker (database + API)

From the repo root:

```
docker compose up --build -d     # build the API image and start both containers
docker compose ps                # both running; the API reports (healthy)
docker compose logs api          # view the API's logs
docker compose down              # stop (data is kept)
docker compose down -v           # stop AND delete the database (schema and sample data reload on next start)
```

The first start creates the database and loads `data/init/` automatically.
The API is then at **http://localhost:3000**, with interactive documentation at
**http://localhost:3000/api-docs**.

### Build and run the API image on its own

With the database running (`docker compose up -d db`):

```
docker build -f deploy/Dockerfile -t la-librairie-api code
docker run --rm --init -p 3001:3000 -e PORT=3000 -e DATABASE_URL=postgres://<user>:<password>@host.docker.internal:5432/<database> la-librairie-api
```

This serves the API at http://localhost:3001. `host.docker.internal` lets the container
reach the database on your machine (Docker Desktop). The build context is `code/`; the
ignore rules for this build are in `deploy/Dockerfile.dockerignore`, which Docker reads
because it sits next to the Dockerfile. A copy is also in code/.dockerignore for builders that only read that location.

## 3. Run the backend without Docker (for development)

Start only the database in Docker, then run the backend with automatic restarts:

```
docker compose up -d db
cd code
npm install
npm run dev
```

Stop the API container first (`docker compose stop api`) if it is running, since both use port 3000.

## 4. Database

- **Schema and sample data:** `data/init/001_schema.sql` and `data/init/002_seed.sql`
  run automatically when the database is first created. To reset and reload them:
  `docker compose down -v && docker compose up -d`.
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
  npx newman run tests/bookshelf.postman_collection.json
  npx newman run tests/history.postman_collection.json
  ```

  The bookshelf collection adds a book to a shelf (201), reads it back through the history
  API, and checks the duplicate (409) and validation errors. On a database where it has
  already run, the first request returns 409 instead of 201; `docker compose down -v` resets
  the sample data. The added book is still there after `docker compose down` and `up`
  (without `-v`), which shows the data persists across restarts.

  The collections use a `baseUrl` variable (default `http://localhost:3000`). To test the
  deployed API instead, add `--env-var baseUrl=https://la-librairie-api.onrender.com`.
  They can also be imported into Postman (**File → Import**).
- **Swagger UI:** open http://localhost:3000/api-docs and use **Try it out**.
- **Quick checks:**

  ```
  curl http://localhost:3000/api/health
  curl "http://localhost:3000/api/books/search?q=the%20hobbit&limit=3"
  curl -i http://localhost:3000/api/books/OL45804W
  curl "http://localhost:3000/api/users/1/history?status=read&minRating=4&excludeShelved=true"
  ```

## Endpoints and status

| Method | Path | Purpose | Status |
|---|---|---|---|
| GET | `/api/health` | Server and database status | ✅ Done |
| GET | `/api/books/search` | Search Open Library; normalized, cached results (`q`, `author`, `subject`, `limit`) | ✅ Done |
| GET | `/api/books/{workId}` | Book details from cache, or fetched and cached (`X-Cache: HIT/MISS`) | ✅ Done |
| POST | `/api/shelves/{shelfId}/books` | Add a book to a shelf (201; 409 if already on the shelf) | ✅ Done |
| GET | `/api/users/{userId}/history` | Filtered reading history across all shelves (`status`, `minRating`, `subject`, `excludeShelved`) | ✅ Done |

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

**Planned for Phase III:** shelf management (create, list, update, and remove entries), the
AI Reading Concierge (`POST /api/users/{userId}/recommendations` and approving or rejecting
recommendations), the frontend, an API gateway with Catalog and Recommendation as
independent services, and a Google Books fallback for catalog lookups.

## Deployment

The API is deployed on Render from `deploy/Dockerfile`. See `deploy/` for the
deployment steps and configuration.

**Deployed API:** https://la-librairie-api.onrender.com
- Health check: https://la-librairie-api.onrender.com/api/health
- Interactive docs: https://la-librairie-api.onrender.com/api-docs

The free instance sleeps when idle, so the first request may take up to a minute.

## External services and credentials

- **Open Library** (book search and details): a public API that needs **no API key or login**.
  The backend calls it directly; no configuration is required.
- **PostgreSQL**: credentials come from environment variables, never from the code.
  Locally, copy `.env.example` to `.env` (and `code/.env.example` to `code/.env` when running
  without Docker) and choose your own values. On Render, `DATABASE_URL` is set in the
  service's environment settings. `.env` files are git-ignored and never committed.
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
