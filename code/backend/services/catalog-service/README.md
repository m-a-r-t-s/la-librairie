# Catalog service — Book search and details (Open Library, Google Books, Wikipedia). Owner: Faiz (extraction: Jacob)

Wraps Open Library, normalizes its records into one Book format, and caches every book in the
shared PostgreSQL `books` table. **The Catalog is the only service that writes to that table**;
the monolith only reads it (for the history join and the shelf entries' foreign key), and asks
the Catalog for any book it hasn't seen yet (docs/contracts.md, section 5).

## Endpoints

Full details in [`openapi.yaml`](openapi.yaml), served with Swagger UI at `/api-docs`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | 200 when the service and its database are up, 503 otherwise |
| GET | `/api/books/search?q=&author=&subject=&limit=` | Search Open Library; normalized results, each cached (`limit` 1–50, default 10) |
| GET | `/api/books/{workId}` | One book: from the cache, or fetched and cached (`X-Cache: HIT/MISS`); 404 if unknown |
| GET | `/api/books?ids=OL27448W,OL82563W` | Up to 50 books in one request: `{ books, missing }`, in the order given (used by GraphQL's DataLoader) |

All three book endpoints are public (no token), as in the gateway's routes. Errors use the
shared `{ error, details? }` format: 400 invalid input, 404 unknown work, 503 Open Library
unavailable.

## Run it

With Docker Compose it starts with the rest of the stack (from `code/`: `docker compose up --build`)
and is reachable at http://localhost:3002, or through the gateway at http://localhost:8080.

Without Docker (the database must be running):

```
cd code/backend/services/catalog-service
cp .env.example .env      # DATABASE_URL: same database as the monolith
npm install
npm start                 # http://localhost:3002
```

## Tests

`tests/catalog.postman_collection.json` (repo root):

```
npx newman run tests/catalog.postman_collection.json
```

It runs against http://localhost:3002 by default; add `--env-var baseUrl=http://localhost:8080`
to go through the gateway.

## Planned (Faiz)

Google Books as a fallback when Open Library is down, Wikipedia author summaries on the details
endpoint, and the timeouts and retries agreed in docs/contracts.md, section 5.
