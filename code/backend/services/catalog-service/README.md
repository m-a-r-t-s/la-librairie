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
| GET | `/api/books/search?q=&author=&subject=&limit=` | Search Open Library, or Google Books if it's down (`source`, `X-Source`); normalized results, each cached (`limit` 1–50, default 10) |
| GET | `/api/books/{workId}` | One book: from the cache, or fetched and cached (`X-Cache: HIT/MISS`), plus `description` and `authorSummary`; 404 if unknown |
| GET | `/api/books?ids=OL27448W,OL82563W` | Up to 50 books in one request: `{ books, missing, unavailable }`, in the order given (used by GraphQL's DataLoader). One slow book is listed in `unavailable` instead of failing the request |

All three book endpoints are public (no token), as in the gateway's routes. Errors use the
shared `{ error, details? }` format: 400 invalid input, 404 unknown work, 503 / 504 Open Library
down / timed out for a book we don't have yet, 502 / 504 search failed on both Open Library and
Google Books.

## External APIs: timeouts and fallbacks

As agreed in docs/contracts.md, section 5:

| API | Timeout | Retry | If it fails |
|---|---|---|---|
| Open Library | 6 s | once, after 300 ms, only on 5xx or network errors | search falls back to Google Books |
| Google Books | 3 s, or what is left of the search's 7 s | none | search: 502 / 504; details: the extras stay null |
| Wikipedia (author summary) | 2 s | once | `authorSummary: null` |

A whole search, fallback included, stops at 7 s; book details at 6.5 s (the AI service waits 8 s,
GraphQL 7 s). Open Library's searches often take 2–3.5 s, so it gets 6 s.

- **Search fallback.** Google Books has no Open Library work IDs. A fallback result that matches a
  book in our cache (same title and author) comes back as that cached book; the others have
  `workId` and `coverId` null and `source: "googlebooks"`, so the page can show them but not
  add them to a shelf until Open Library is back.
- **Details extras** (`GET /api/books/{workId}` only): `description` from Open Library, else
  Google Books; `pageCount` filled in from Google Books when Open Library has none (works carry
  no page count), and saved to the cache, which helps Reading Stats; `authorSummary` from
  Wikipedia for the first author, only if the page is about a writer. They are looked up in
  parallel, the whole request stays under about 6.5 s, and they never fail it: what fails or
  runs late is just null. They are remembered for 6 hours (1 minute after a failure).
- **Batch and search** don't add the extras, so GraphQL's page loads stay fast.

Settings (all optional): `GOOGLE_BOOKS_API_KEY` raises Google's daily quota (it works without one).
`OPEN_LIBRARY_URL`, `GOOGLE_BOOKS_URL` and `WIKIPEDIA_URL` change where each API is; point
`OPEN_LIBRARY_URL` at an address that doesn't answer to demo the Google Books fallback.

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

`npm test` (Node's built-in test runner, with stand-ins for Open Library, Google Books and
Wikipedia and an in-memory books table; no internet or database needed): the Open Library retry
and timeout rules, the Google Books search fallback (with cached work IDs kept), descriptions,
page counts and author summaries in details, and failures that leave the extras null.

Postman collection against the running service, `tests/catalog.postman_collection.json` (repo root):

```
npx newman run tests/catalog.postman_collection.json
```

It runs against http://localhost:3002 by default; add `--env-var baseUrl=http://localhost:8080`
to go through the gateway.
