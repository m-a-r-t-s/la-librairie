# Service Contracts

How La LibrAIrie's services talk to each other. Code against these, and change them only by
updating this file in a pull request that the affected owners approve.

**Status key:** ✅ agreed · 📝 proposed. All contracts were agreed on Nov 23, 2026.

| # | Contract | Owner | Status |
|---|---|---|---|
| 1 | [Names, ports and environment variables](#1-names-ports-and-environment-variables) | Everyone | ✅ (in `docker-compose.yml`) |
| 2 | [Authentication (JWT)](#2-authentication-jwt) | Martha | ✅ |
| 3 | [Errors](#3-errors) | Everyone | ✅ |
| 4 | [Gateway routes](#4-gateway-routes) | Martha | ✅ (built) |
| 5 | [Catalog API](#5-catalog-api) | Faiz (extraction: Jacob) | ✅ |
| 6 | [Recommendation, AI and Reading Stats APIs](#6-recommendation-ai-and-reading-stats-apis) | Jacob, Faiz | ✅ |
| 7 | [Metrics](#7-metrics) | Faiz | ✅ |
| 8 | [Shelves and history API](#8-shelves-and-history-api) | Martha | ✅ |
| 9 | [Frontend shell](#9-frontend-shell) | Faiz | ✅ |

---

## 1. Names, ports and environment variables

Every service listens on **port 3000 inside its container** and calls the others **by service
name**. The host ports are only for testing a service directly.

| Service (Compose / Kubernetes name) | Owner | Host port (Compose) | URL inside the cluster |
|---|---|---|---|
| `db` (PostgreSQL) | Martha | 5432 | `db:5432` |
| `monolith` | Martha | 3000 | `http://monolith:3000` |
| `ai-service` | Jacob | 3001 | `http://ai-service:3000` |
| `catalog-service` | Faiz | 3002 | `http://catalog-service:3000` |
| `recommendation-service` | Jacob | 3003 | `http://recommendation-service:3000` |
| `reading-stats-service` | Faiz | 3004 | `http://reading-stats-service:3000` |
| `metrics-service` | Faiz | 3005 | `http://metrics-service:3000` |
| `graphql-service` | Martha | 4000 | `http://graphql-service:3000` |
| `gateway` | Martha | 8080 | `http://gateway:3000` |
| `frontend` (NGINX) | Faiz | 8081 | `http://frontend:80` |

**Environment variables** (set in `code/.env` for Compose, ConfigMap/Secret in Kubernetes):

| Variable | Used by | Notes |
|---|---|---|
| `PORT` | every service | Always `3000` in containers |
| `DATABASE_URL` | monolith, catalog, recommendation | `postgres://user:password@db:5432/librairie` |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | every service that checks tokens | Same secret everywhere; Secret in Kubernetes |
| `MONOLITH_URL`, `CATALOG_URL`, `RECOMMENDATION_URL`, `READING_STATS_URL`, `METRICS_URL`, `AI_URL`, `GRAPHQL_URL` | callers of those services | e.g. `CATALOG_URL=http://catalog-service:3000` |
| `AI_MOCK`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | ai-service only | `AI_MOCK=true` by default; the key is a Secret |
| `MONGODB_URI` | monolith only | Optional. The moderation log in MongoDB Atlas (Google Cloud); empty = console only. A Secret |

**Health check:** every service answers `GET /health` with status `200` (body e.g. `{"status":"ok"}`)
when it is up. Exception: the monolith's is `GET /api/health`, which also reports the database.
Compose and Kubernetes probes use it.

**Adding your service to Compose:** when your service first runs in Docker, open a PR that
adds its `Dockerfile` and `.dockerignore`, deletes its `profiles: [planned]` line in
`docker-compose.yml`, and makes `GET /health` return 200. Tag Martha, who checks it with
`docker compose up` before merging. No `.env` files or real keys in the PR; with
`AI_MOCK=true` everything must start without any key.

---

## 2. Authentication (JWT)

- **Issued by** the monolith: `POST /api/auth/register`, `POST /api/auth/login`; `GET /api/auth/me`.
- **Sent as** `Authorization: Bearer <token>`.
- **Token:** HS256, issuer `la-librairie`, lifetime `JWT_EXPIRES_IN` (default 1 h). Claims:

  | Claim | Example | Meaning |
  |---|---|---|
  | `sub` | `"1"` | User ID (a string; `req.user.id` is a number) |
  | `username` | `"reader1"` | |
  | `role` | `"user"` or `"admin"` | |
  | `iat`, `exp` | | Issued / expires (seconds) |

- **Checking it:** copy `code/backend/monolith/helpers/jwtAuth.js` into your service unchanged,
  `npm install jsonwebtoken`, set `JWT_SECRET`, then:

  ```js
  const { requireAuth } = require('./jwtAuth');
  router.get('/mine', requireAuth(), handler);           // any signed-in user
  router.delete('/x/:id', requireAuth('admin'), handler); // admins only
  // req.user = { id: 1, username: 'reader1', role: 'user' }
  ```

- **Responses:** missing, malformed, invalid or expired token → `401`; valid token, wrong role → `403`.
- **Service-to-service calls on behalf of a user** (GraphQL, AI chains): forward the user's
  `Authorization` header unchanged. Services never invent their own tokens, and never take a user
  ID from the request body when the token already says who the user is.
- **Development logins** (local database only): `reader1 / reader1-password`, `admin / admin-password`.

---

## 3. Errors

✅ **Agreed (everyone):** keep the format the monolith already uses, and let the **HTTP status**
carry the meaning.

```json
{ "error": "No shelf found with ID 9", "details": ["optional", "specific problems"] }
```

| Status | When |
|---|---|
| 400 | Invalid input (`details` lists each problem) |
| 401 / 403 | Token missing or invalid / wrong role |
| 404 | Not found, **or belongs to another user** (never reveal that it exists) |
| 409 | Duplicate (e.g. book already on the shelf) |
| 502 / 503 / 504 | A service or external API failed / is down / timed out |
| 500 | Unexpected error (never send stack traces or database messages) |

GraphQL turns these into `extensions.code`: 400 → `BAD_USER_INPUT`, 401 → `UNAUTHENTICATED`,
403 → `FORBIDDEN`, 404 → `NOT_FOUND`, 409 → `CONFLICT`, 502/503/504 → `SERVICE_UNAVAILABLE`,
otherwise `INTERNAL_SERVER_ERROR`.

---

## 4. Gateway routes

✅ **Built (Martha).** The browser talks **only to the gateway**
(through the frontend's NGINX: `/api/` and `/graphql` are forwarded to `http://gateway:3000`).
The gateway checks the token, forwards the request **with its `Authorization` header**, reports it
to Metrics, and adds an `X-Request-Id` header. Services still check the token themselves.

| Path | Goes to | Token |
|---|---|---|
| `/api/auth/*` | monolith | no |
| `/api/shelves/*`, `/api/users/*` | monolith | yes |
| `/api/admin/*` | monolith | yes (`admin` only) |
| `/api-docs` | monolith (Swagger UI) | no |
| `/api/books`, `/api/books/*` | catalog-service (monolith until extracted) | no |
| `/graphql` | graphql-service | no: GraphQL checks it per field |
| `/api/recommendations/*` | recommendation-service | yes |
| `/api/ai/*` | ai-service | yes |
| `/api/stats/*` | reading-stats-service | yes |
| `/api/metrics/*` | metrics-service | yes (dashboard reads: `admin` only) |
| `/health` | the gateway itself | no |

`/internal/*` is **never routed** by the gateway: those endpoints are called service to service
by name (e.g. `http://metrics-service:3000/internal/...`), so users can't reach them.

Services keep their own paths (the gateway does not rewrite them), so `GET /api/books/OL27448W`
reaches the Catalog as `GET /api/books/OL27448W`.

---

## 5. Catalog API

✅ **Agreed (Faiz; extraction: Jacob):** keep the monolith's current endpoints and add one batch endpoint.

| Endpoint | Status | Response |
|---|---|---|
| `GET /api/books/search?q=&author=&subject=&limit=` | ✅ exists | `{ query, count, results: [Book] }` (limit 1–50, default 10) |
| `GET /api/books/{workId}` | ✅ exists | `Book`, header `X-Cache: HIT/MISS`; 404 if unknown |
| `GET /api/books?ids=OL27448W,OL82563W` | ✅ new | `{ books: [Book], missing: [workId], unavailable: [workId] }`, at most 50 IDs, order of `ids` kept. `unavailable`: not cached and Open Library too slow or down (the batch still answers within about 6.5 s with the other books) |

The batch endpoint lets GraphQL's DataLoader fetch every book on a page in **one** request.

**Book** (field names as today):

```json
{
  "workId": "OL27448W", "title": "The Lord of the Rings", "authors": ["J.R.R. Tolkien"],
  "coverId": 14625765, "coverUrl": "https://covers.openlibrary.org/b/id/14625765-M.jpg",
  "subjects": ["Fantasy"], "firstPublishYear": 1954, "pageCount": 1216
}
```

`coverId`, `coverUrl`, `firstPublishYear` and `pageCount` may be `null`.

**Details only** (`GET /api/books/{workId}`, not search or batch) add two fields:
`description` (may be `null`) and `authorSummary: { name, extract, wikipediaUrl }` (may be `null`). 

The Catalog is the only
service that writes to the `books` table; work IDs and the column names stay as they are, since
shelf entries reference them.

**External APIs: timeouts and fallbacks.** Everything fits inside the AI service's 8 s budget:

| API | Timeout | Retry | If it fails |
|---|---|---|---|
| Open Library | 6 s | once, after 300 ms, only on 5xx or network errors | fall back to Google Books |
| Google Books | 3 s, or what is left of the search's 7 s | none | error (502/504) |
| Wikipedia (author summary) | 2 s | once | `authorSummary: null` |

A whole search, fallback included, stops at 7 s, and book details at 6.5 s. Callers should allow at
least 7 s (GraphQL does; the AI service allows 8 s). Open Library's searches often take 2–3.5 s,
so its timeout is 6 s (was 3 s; agreed with Faiz).

---

## 6. Recommendation, AI and Reading Stats APIs

**The user comes from the token**, so paths have no `userId`, and a user can never ask for
someone else's data.

### AI service (Jacob)

✅ **Agreed (Jacob).** Both endpoints need a token. The AI service takes the user
from the token's `sub` and forwards the user's `Authorization` header to every service it calls.

| Endpoint | Purpose | Response |
|---|---|---|
| `POST /api/ai/concierge` `{ request }` | Reading Concierge (tool-calling chain). `request`: 1–500 characters | **201** when this request saved picks: `{ followUpQuestion: null, picks: [{ recommendationId, workId, explanation, book: Book }], toolsUsed, mode, saved: true, cached: false }`. **200** for everything else: no picks (`{ followUpQuestion, picks: [], message?, … saved: false }`: request too vague, or no new matches); a cached answer (`cached: true`, the same picks and `recommendationId`s as before); or picks that could not be saved because the Recommendation service is down (`saved: false`, picks without `recommendationId`, so they can be shown but not accepted) |
| `POST /api/ai/reading-year` `{ year }` | My Reading Year (fixed chain). `year`: 2000 to the current year | **200** `{ year, stats: { booksRead, pagesRead, averageRating }, headline, topSubjects, favoriteBook: { workId, title, why }, highlights, suggestionForNextYear, mode, cached }`. A year with no books read: `favoriteBook: null`, empty `topSubjects` and `highlights`, a fixed headline (no LLM call, not saved) |

This replaces `POST /api/users/{userId}/recommendations` from Weekly Report 2: the user now comes
from the token, and `/api/ai/*` keeps the gateway's routing simple (`/api/users/*` is the monolith).

- **What the LLM writes** is only the text and choices (`followUpQuestion`, each pick's `workId`
  and `explanation`; Reading Year's `headline`, `topSubjects`, `favoriteBook.workId` and `why`,
  `highlights`, `suggestionForNextYear`). It is checked with a Zod schema, with one retry.
  **Our code adds** `recommendationId`, `book`, `toolsUsed`, `stats`, `favoriteBook.title`,
  `mode`, `saved` and `cached`, and drops any `workId` that it did not verify.
- **`mode`** is `"live"` (the LLM answered), `"mock"` (`AI_MOCK=true` or no key) or `"fallback"`
  (the LLM provider was down, slow or rate-limited (429), so the mock client answered instead;
  every other step still ran for real).
- **Concierge chain:** history (monolith, `excludeShelved=true`) + rejected recommendations
  (`GET /api/recommendations?status=rejected`) → tool loop (`searchBooks`, `getBookDetails`,
  `getReadingHistory`; at most 5 calls; search results without a `workId` are skipped) → verify
  candidates (Catalog; not shelved, not rejected) → rank → save as `proposed`
  (`POST /internal/recommendations`) → response. The Recommendation service is optional for the
  concierge: if it is down, rejected books can't be excluded and picks aren't saved
  (`saved: false`), but the user still gets an answer.
- **Reading Year chain:** `GET /api/stats/me` and `GET /api/stats/me/reading-year`; if a result
  was saved in the same `mode` and its `stats` (books, pages, average rating) still match, return
  it with `cached: true` and **no LLM call**. Otherwise the books read that year (monolith history,
  `status=read`, counted like Reading Stats: last updated in that year, each book once) → one LLM
  call → validate (the favorite book must be one of those books) → `PUT
  /api/stats/me/reading-year` → response. A fallback answer is not saved, and a failed save still
  returns the answer. Reading Stats is required: if it is down, 503.
- **Errors:** 400 invalid body; 401 no or invalid token; 502 the LLM's output was still invalid
  after one retry, or a service answered unexpectedly; 503 a service it needs is down (for
  the concierge: the monolith or the Catalog; for Reading Year: the monolith or Reading Stats), or the whole request took over 30 s. Nothing is saved on an error.
- **Concierge cache (cost control):** the same user sending the same request (case and spacing
  ignored) with unchanged shelves within 10 minutes gets the previous answer with `cached: true`
  and no LLM calls. Any change to the user's shelves, or rejecting a pick, gives a fresh answer;
  fallback answers and picks that could not be saved are never cached.
- **Metrics:** after each chain, one `POST /internal/metrics/ai` event (section 7).

### Recommendation service (Jacob)

✅ **Agreed (Jacob).** Uses the existing `recommendations` table. Every endpoint
needs a token and works on **the signed-in user's own** recommendations (404 for anyone else's).

**Recommendation:**

```json
{
  "id": 7, "workId": "OL8400950W", "book": { "workId": "OL8400950W", "title": "The Blade Itself", "...": "Book fields" },
  "request": "Something like The Lord of the Rings but shorter",
  "explanation": "Shares the \"Fantasy\" subject with The Lord of the Rings, which you rated 5/5.",
  "status": "rejected", "reason": "notNow",
  "createdAt": "2026-11-23T19:05:00.000Z", "decidedAt": "2026-11-23T19:07:12.000Z"
}
```

`book` comes from the Catalog's batch endpoint (`GET /api/books?ids=`), one call per list.
`reason` is `notInterested` or `notNow` for a rejected recommendation, otherwise `null`;
`decidedAt` is when it was accepted or rejected, otherwise `null`.

| Endpoint | Purpose | Response |
|---|---|---|
| `GET /api/recommendations?status=proposed` | My recommendations, newest first. `status` is optional: `proposed`, `accepted` or `rejected` | **200** `{ recommendations: [Recommendation] }` |
| `PATCH /api/recommendations/{id}` `{ "status": "accepted", "shelfId": 3 }` or `{ "status": "rejected", "reason": "notNow" }` | Accept: adds the book to my shelf through the monolith (`POST /api/shelves/{shelfId}/books`, with my token, status `wantToRead`). Reject: only records the decision; `reason` is `notInterested` (the default) or `notNow` | **200** the updated Recommendation. **400** bad body; **404** not mine; **409** already accepted or rejected. If the monolith refuses the add (shelf not mine: 404; book already on that shelf: 409), that error is returned and the recommendation stays `proposed`, so I can choose another shelf |
| `POST /internal/recommendations` `{ request, picks: [{ workId, explanation }] }` | **Internal, ai-service only** (never routed by the gateway). Saves verified picks as `proposed`, for the user in the forwarded token | **201** `{ recommendations: [Recommendation] }` |

This replaces the earlier `POST /api/recommendations/{id}/accept` and `/reject` proposal: `PATCH`
updates the recommendation's status, as documented in Weekly Report 2.

**Rejected books and future picks** (the concierge, ai-service): a book rejected as
`notInterested` is never suggested to that user again; one rejected as `notNow` is not suggested
for 14 days after `decidedAt`. Rows are never deleted, so every suggestion and decision stays on
record. Accepted and rejected recommendations can't be changed again (409).

### Reading Stats service (Faiz)

| Endpoint | Purpose | Response |
|---|---|---|
| `GET /api/stats/me?year=2026` | My reading statistics | `{ year, booksRead, pagesRead, averageRating, topSubjects: [{ subject, count }], monthly: [{ month, booksRead, pagesRead }] }` |
| `GET /api/stats/me/reading-year?year=2026` | The saved My Reading Year (cache) | the saved result; 404 if none yet |
| `PUT /api/stats/me/reading-year?year=2026` | Save My Reading Year (called by the AI service **with the user's token**) | the saved result |

✅ **Agreed (Faiz).** My Reading Year reads `GET /api/stats/me`, not `/api/users/{id}/stats`.

**For GraphQL:** not needed. GraphQL covers shelves, entries and books; the AI Recommendations
page uses these REST endpoints directly (agreed with Jacob).

---

## 7. Metrics

✅ **Agreed (Faiz).** Metrics keeps its data **in memory** (no database). Events are sent
**without waiting for an answer** (500 ms timeout, errors only logged), so Metrics being down
never breaks a request.

**Ingestion is internal:** services post events to Metrics **by service name**. The gateway never
routes `/internal/*`, so users can't post fake traffic.

| Endpoint | Sent by | Body |
|---|---|---|
| `POST /internal/metrics/requests` | gateway, after each response | `{ requestId, service, method, path, status, durationMs, timestamp }` |
| `POST /internal/metrics/ai` | ai-service, after each chain | `{ chain, model, mock, ok, durationMs, promptTokens, completionTokens, timestamp }` |

✅ **Built (Jacob).** One AI event per chain run: `chain` is `concierge` or `reading-year`; `mock` is
true when the mock client answered (mock mode, or a fallback after the provider failed); `model` is
null in mock mode; `ok: false` for a failed run. A cached concierge answer or saved Reading Year is
reported with 0 tokens. Requests rejected before the chain (400, 401) are not reported.

**Dashboard reads** (through the gateway, `admin` only):

| Endpoint | Purpose |
|---|---|
| `GET /api/metrics/summary?window=15m` | Totals for the window |
| `GET /api/metrics/timeseries?window=15m&bucket=10s` | Values per time bucket, for the real-time chart |

`path` is the route pattern (e.g. `/api/shelves/:shelfId`), not the raw URL, so IDs don't
create thousands of separate rows.

**Agreed (Jacob):** yes, the AI usage chart is admin-only too. It is part of the dashboard and reads
the same endpoints.

---

## 8. Shelves and history API

✅ **Built (Martha).** Full details in `code/backend/monolith/openapi.yaml` (Swagger UI at `/api-docs`).
Every shelf route needs a token and works on **the signed-in user's own shelves**.

| Method and path | Purpose |
|---|---|
| `GET /api/shelves` | My shelves: `{ shelves: [{ id, name, entryCount, createdAt }] }` |
| `POST /api/shelves` `{ name }` | Create (409 if I already have that name) |
| `GET /api/shelves/{shelfId}` | One shelf with `entries: [ShelfEntry]` (each with its `book`) |
| `PATCH /api/shelves/{shelfId}` `{ name }` | Rename |
| `DELETE /api/shelves/{shelfId}` | Delete with its entries |
| `POST /api/shelves/{shelfId}/books` `{ workId, status?, rating?, notes? }` | Add a book (409 if already there) |
| `PATCH /api/shelves/{shelfId}/books/{workId}` `{ status?, rating?, notes? }` | Update (`null` clears rating/notes) |
| `DELETE /api/shelves/{shelfId}/books/{workId}` | Remove a book |
| `GET /api/users/{userId}/history?status=&minRating=&subject=&excludeShelved=` | Reading history across shelves |
| `GET /api/admin/shelves?search=&limit=` | **Admin:** every user's shelves with their owners |
| `PATCH /api/admin/shelves/{shelfId}` `{ name }` | **Admin:** rename any user's shelf (logged) |
| `DELETE /api/admin/shelves/{shelfId}` | **Admin:** delete any user's shelf (logged) |
| `GET /api/admin/moderation-log?limit=` | **Admin:** the moderation log, newest first (stored in MongoDB Atlas) |

`status` is `wantToRead`, `reading` or `read`; `rating` is 1–5 or `null`.

✅ **History requires a token.** The `userId` in the path must match the token; admins can read
anyone's. Another user's history returns 404, like a user that doesn't exist.

---

## 9. Frontend shell

✅ **Agreed (Faiz):**

- **Pages and routes:** `/` (home), `/login`, `/search`, `/shelves` (My Shelves, Martha), `/recommendations`, `/year`, `/stats`, `/dashboard` (`admin` only).
- **API base:** relative URLs (`/api/...`, `/graphql`), so the same build works in Compose, Kubernetes and GCP.
- **Token:** `sessionStorage`, key `token`. One shared `apiFetch` helper adds `Authorization` and sends the user to `/login` on a 401. The user's role comes from `GET /api/auth/me`.
- **GraphQL client:** plain `fetch` POST to `/graphql` (no Apollo), through `src/lib/graphql.js`. GraphQL reports an expired login as HTTP 200 with the code `UNAUTHENTICATED`, not 401, so that helper handles the redirect itself.
- **How a page plugs in:** its file under `src/pages/` (plus its CSS, if any), and one line in the router.