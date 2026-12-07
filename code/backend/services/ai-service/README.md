# AI service

Runs La LibrAIrie's AI chains and is the only service that holds the LLM API key.
It reads and writes data only through the Monolith, Catalog, Recommendation and Reading Stats
REST APIs, always with the signed-in user's own token, and has no database (docs/contracts.md,
sections 2 and 6).

**Status:** both chains work end to end in **live mode** (Groq) and **mock mode**, with a
fallback to mock when Groq fails. The AI Reading Concierge saves its picks through the
Recommendation service and never suggests a book the user rejected; My Reading Year saves its
result in Reading Stats. Every chain run is reported to the Metrics service for the admin
dashboard's AI usage chart, and the service has a Kubernetes manifest
(`deploy/k8s/local/28-ai-service.yaml`).

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Service status, the active mode (`mock` or `live`) and, in live mode, the model |
| POST | `/api/ai/concierge` | AI Reading Concierge. Needs `Authorization: Bearer <token>`. Body: `{ "request": "..." }` (1–500 characters) |
| POST | `/api/ai/reading-year` | My Reading Year. Needs `Authorization: Bearer <token>`. Body: `{ "year": 2026 }` (2000 to this year) |

Full details (request bodies, every response with examples) in [`openapi.yaml`](openapi.yaml),
served with Swagger UI at `/api-docs` (http://localhost:3001/api-docs in Docker Compose).

The user always comes from the token, never from the request.

### AI Reading Concierge

Response:
`{ followUpQuestion, picks: [{ recommendationId, workId, explanation, book }], message?, toolsUsed, mode, saved, cached }`.

| Status | When |
|---|---|
| **201** | This request saved its picks as `proposed` recommendations (`saved: true`); each pick has the `recommendationId` to accept or reject it with `PATCH /api/recommendations/{id}` |
| **200** | No picks (a follow-up question, or no new matches); a cached answer (`cached: true`, same picks and ids); or the Recommendation service is down (`saved: false`, picks without `recommendationId`: shown, but they can't be accepted) |

**Rejected books:** a book the user rejected as `notInterested` is never suggested again, and one
rejected as `notNow` not for 14 days. If the Recommendation service is down, the concierge uses
the shelves alone.

**Cache (cost control):** the same user sending the same request (case and spacing ignored)
with unchanged shelves within 10 minutes gets the previous answer with `cached: true` and no LLM
calls. Adding, rating or removing a book, or rejecting a pick, gives a fresh answer. Fallback
answers and picks that could not be saved are never cached. Set `CONCIERGE_CACHE_TTL_MS` to change the 10 minutes (`0` turns the cache off). The
cache is in memory, so each replica has its own and a restart empties it.

### My Reading Year

Response (200): `{ year, stats: { booksRead, pagesRead, averageRating }, headline, topSubjects,
favoriteBook: { workId, title, why }, highlights, suggestionForNextYear, mode, cached }`.

1. **Backend:** the year's stats and the saved result from Reading Stats. If a result was saved in
   the same mode and its stats (books, pages, average rating) still match, it is returned with
   `cached: true` and **no LLM call**.
2. **Backend:** the books read that year: the monolith's history (`status=read`), counted like
   Reading Stats counts them (last updated in that year, each book once).
3. **LLM:** one call writes the headline, top subjects, favorite book and why, 2–4 highlights and a
   suggestion. Checked with Zod (`schemas/readingYear.js`); the favorite must be one of the year's
   books. Invalid output gets one retry.
4. **Backend:** saves the result in Reading Stats (`PUT /api/stats/me/reading-year`), and answers.

A year with no books read gets a fixed answer (`favoriteBook: null`, no LLM call, not saved). A
fallback answer is not saved, so the next request tries Groq again; a failed save still returns
the answer. One live request uses one call and about 900 tokens. The mock builds the same answer
from templates: the numbers from Reading Stats, the highest-rated book as the favorite.

### Errors

Errors use the shared `{ error, details? }` format: 400 invalid input, 401 missing or invalid
token, 502 the AI's output was still invalid after one retry or a service answered
unexpectedly, 503 a service it needs is down (Reading Year needs Reading Stats) or the request
took over 30 seconds.

## How the concierge works

1. **Backend:** reads the user's history with `excludeShelved=true` (Monolith) and the books they
   rejected (Recommendation service), both with the user's token.
2. **LLM:** interprets the request and searches through read-only tools:
   `searchBooks`, `getBookDetails`, `getReadingHistory` (at most 5 calls, arguments allowlisted),
   then calls `submitCandidates` with the work IDs it found. Search results without a work ID
   (the Catalog's Google Books fallback) are skipped.
3. **Backend:** verifies every candidate: it came back from a tool, exists in the Catalog,
   and is not on one of the user's shelves or rejected.
4. **LLM:** ranks the verified candidates. The output must match a strict JSON schema at Groq,
   and is checked again with Zod (`schemas/concierge.js`); invalid output gets one retry.
5. **Backend:** drops any pick that is not on the verified list and attaches the book details.
6. **Backend:** saves the picks as `proposed` (`POST /internal/recommendations` on the
   Recommendation service) and adds each `recommendationId`.

Our instructions go in the system message; the user's request and all book data go in separate
messages as data, so they can't change the rules.

**Step log.** Each request logs one line per step and per tool call, with the user ID and the time
since the request started (`docker compose logs -f ai-service`):

```
concierge user=1 +98ms step 1 history: 3 entries, 3 books on shelves, 0 rejected
concierge user=1 +628ms tool searchBooks {"subject":"Fantasy","limit":10} -> 10 books
concierge user=1 +628ms step 2 search: 10 candidates (mock mode)
concierge user=1 +677ms step 3 verify: 10 of 10 candidates verified (OL8400950W, ...)
concierge user=1 +680ms step 4 rank: 3 picks (mock mode)
concierge user=1 +680ms step 5 keep: 3 of 3 picks kept (OL8400950W, OL5738154W, OL8369445W)
concierge user=1 +703ms step 6 save: 3 picks saved (ids 10, 11, 12)
concierge user=1 +703ms done: mock mode, 3 picks, 0 LLM calls, 0 prompt + 0 completion tokens
```

It logs the tool arguments the LLM chose (a search's `q` can echo words from the request), counts
and work IDs, but never the request itself, the user's notes or the token.
My Reading Year logs the same way, as `reading-year user=1 …` (stats, saved or not, books read,
the summary's favorite, the save).

## Modes

| Mode | When | What answers |
|---|---|---|
| `mock` | `AI_MOCK=true`, or `LLM_API_KEY` empty | `MockLLMClient`: searches the user's top-rated subject, picks the first 3 verified books, template explanations |
| `live` | `AI_MOCK=false` and a key | Groq (`LLM_MODEL`, default `openai/gpt-oss-120b`) |
| `fallback` | live, but Groq is down, slow (15 s), rate-limited (429) or keeps making invalid tool calls | the mock client finishes that request |

In every mode, everything except the LLM runs for real (history, Catalog search, verification,
validation). **To demo the fallback**, set `LLM_BASE_URL` to an address where nothing listens,
e.g. `LLM_BASE_URL=http://127.0.0.1:9`: requests then answer with `"mode": "fallback"`.

Groq's free tier allows 30 requests and 8,000 tokens per minute. One live concierge request uses
about 4 LLM calls and 5,000–6,000 tokens, so back-to-back requests may hit the limit and fall back.

## Usage metrics

After each chain run, the service posts one event to the Metrics service
(`POST /internal/metrics/ai` on `METRICS_URL`, docs/contracts.md section 7), which the admin
dashboard reads through `GET /api/metrics/summary` and `/api/metrics/timeseries`:

```
{ "chain": "concierge", "model": "openai/gpt-oss-120b", "mock": false, "ok": true,
  "durationMs": 3546, "promptTokens": 2636, "completionTokens": 378, "timestamp": "..." }
```

| Field | Meaning |
|---|---|
| `chain` | `concierge` or `reading-year` |
| `model` | the configured model in live mode; `null` in mock mode |
| `mock` | `true` when the mock client answered (mock mode, or a fallback after Groq failed) |
| `ok` | `false` when the chain failed (an error answer, or the 30 s limit) |
| `promptTokens`, `completionTokens` | the whole request's Groq tokens; 0 for an answer from the concierge cache or a saved Reading Year |

Requests rejected before the chain starts (401, 400) are not chain runs and are not reported.
Reporting never slows or breaks an answer: it isn't awaited (500 ms timeout), and if Metrics is
unreachable, reporting pauses for 30 s and logs one warning a minute. `METRICS_ENABLED=false`
turns it off (`clients/metrics.js`, `runChain` in `chains/runner.js`).

## Run it

With Docker Compose it starts with the rest of the stack (from `code/`: `docker compose up --build`)
in mock mode, reachable through the gateway at http://localhost:8080/api/ai/concierge. For live
mode, set `AI_MOCK=false` and `LLM_API_KEY` in `code/.env` (get a free key at
https://console.groq.com; never commit it).

On Kubernetes (minikube), see `deploy/k8s/README.md`: build the image with
`minikube image build -t la-librairie/ai-service:dev code/backend/services/ai-service`. It runs in
mock mode unless the Secret has `LLM_API_KEY` and the ConfigMap sets `AI_MOCK: "false"`.

Without Docker (the monolith must be running; without the Recommendation service on
`RECOMMENDATION_URL` the concierge still answers, with `saved: false`):

```
cd code/backend/services/ai-service
cp .env.example .env      # set JWT_SECRET to the monolith's value
npm install
npm start                 # http://localhost:3001
```

Try it (log in through the monolith or gateway first to get a token):

```
curl http://localhost:3001/health
curl -X POST http://localhost:8080/api/ai/concierge -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "{\"request\": \"Something like The Lord of the Rings but shorter\"}"
```

## Tests

`tests/ai.postman_collection.json` (repo root) logs in as `reader1`, then checks the concierge
(201 with a `recommendationId` on each pick; the cached repeat keeps the same ids), 401 without
or with an invalid token, and 400 for bad bodies; then My Reading Year (this year's answer, the
repeat from the saved result, a year with no books, 400 for bad years, 401). It needs the
Recommendation and Reading Stats services running, and passes in mock and live mode:

```
npx newman run tests/ai.postman_collection.json
```

It goes through the gateway (`baseUrl`, default http://localhost:8080) and checks `/health` on
the AI service itself (`aiUrl`, default http://localhost:3001).

The concierge still searches the real Open Library through the Catalog. When Open Library is
slower than the Catalog's timeout, that request correctly returns 503; run the collection again.
