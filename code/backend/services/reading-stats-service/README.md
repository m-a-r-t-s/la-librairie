# Reading Stats service - Per-user reading statistics. Owner: Faiz

Answers "what did I read this year?": books and pages read, average rating, top subjects, and a
month-by-month breakdown. It also keeps the saved **My Reading Year** result, which the AI service
reuses instead of calling the LLM again while the stats haven't changed (docs/contracts.md, section 6).

- **No database of its own.** The numbers are computed on every request from the monolith's
  reading history (`GET /api/users/{id}/history?status=read`), called with the user's own token.
- **The user comes from the token.** Paths have no user ID, so nobody can read someone else's stats.
- **My Reading Year is kept in memory.** It's a cache: after a restart the AI service just
  generates it again (one LLM call). In Kubernetes it runs one replica for that reason.

## Endpoints

Full details in [`openapi.yaml`](openapi.yaml), served with Swagger UI at `/api-docs`.
Every `/api/stats` endpoint needs a token; `year` is 2000 to this year (default this year).

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | 200 `{ status, service, savedReadingYears }` |
| GET | `/api/stats/me?year=2026` | `{ year, booksRead, pagesRead, averageRating, topSubjects: [{ subject, count }], monthly: [{ month, booksRead, pagesRead }] }` |
| GET | `/api/stats/me/reading-year?year=2026` | The saved My Reading Year; 404 if none yet |
| PUT | `/api/stats/me/reading-year?year=2026` | Save it (the AI service, with the user's token); returns what was saved |

Errors use the shared `{ error, details? }` format: 400 invalid year or body, 401 no or bad token,
404 nothing saved yet, and 502 / 503 / 504 when the monolith's history fails, is down or times out.

### How the numbers are counted

- A book counts when its shelf entry has status `read` and was **last updated in that year**
  (UTC). The shelves keep no "finished on" date, and marking a book read is usually its last change.
- A book on several shelves counts **once** (its most recently updated entry), with its latest rating.
- `pagesRead` adds the books whose page count is known; `averageRating` uses rated books only
  (`null` if none); `topSubjects` is the 5 most common subjects, counted case-insensitively.
- `monthly` always has 12 items, January (1) to December (12).

## Run it

With Docker Compose it starts with the rest of the stack (from `code/`: `docker compose up --build`)
and is reachable at http://localhost:3004, or through the gateway at
`http://localhost:8080/api/stats/me` with a token.

Without Docker (the monolith must be running):

```
cd code/backend/services/reading-stats-service
cp .env.example .env      # JWT_SECRET: same as the other services; MONOLITH_URL
npm install
npm start                 # http://localhost:3004
```

## Tests

`npm test` (Node's built-in test runner, with a small stand-in monolith; no database needed):
the yearly numbers (duplicates, missing page counts, ratings, subjects, months), the token and
year checks, monolith failures (502 / 503 / 504, expired token), and saving and reading My
Reading Year per user and year.
