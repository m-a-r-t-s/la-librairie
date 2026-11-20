# AI service

Runs La LibrAIrie's AI chains and is the only service that holds the LLM API key.
It reads data only through the Monolith and Catalog REST APIs; it has no database.

**Status:** skeleton. The AI Reading Concierge runs end to end in **mock mode**. Live mode
(tool calling through Groq), saving picks through the Recommendation service, and the My Reading
Year chain are next (see Weekly Report 2, C.2 and E.5).

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Service status and the active mode (`mock` or `live`) |
| POST | `/api/users/{userId}/recommendations` | AI Reading Concierge: body `{ "request": "..." }` |

Errors use the same `{ error, details? }` format as the monolith: 400 invalid input,
404 unknown user, 502 the AI's output was still invalid after one retry (or the core API
answered with something unexpected, such as an out-of-date monolith without the history route),
503 another service (or the LLM) is unreachable or the request took over 30 seconds.

## How the concierge works

1. **Backend:** reads the user's history with `excludeShelved=true` (Monolith).
2. **LLM:** interprets the request and searches through read-only tools:
   `getReadingHistory`, `searchBooks`, `getBookDetails` (at most 5 calls).
3. **Backend:** verifies every candidate: it came back from a tool, exists in the Catalog,
   and is not already on one of the user's shelves.
4. **LLM:** ranks the verified candidates. Its output is checked with a Zod schema
   (`schemas/concierge.js`); invalid output gets one retry with the problems listed.
5. **Backend:** drops any pick that is not on the verified list and attaches the book details.

The response includes `toolsUsed`, `mode`, and `saved` (`false` until the Recommendation
service stores picks as `proposed`).

## Mock mode

Mock mode is on when `AI_MOCK=true`, or when `LLM_API_KEY` is empty. The LLM is
replaced by `MockLLMClient` (`llm/mockLLMClient.js`), which has the same interface:
it searches by the user's top-rated subject, picks the first 3 verified candidates, and
writes template explanations. Every other step (history, Catalog search, verification,
validation) runs for real, and the output passes the same Zod schema.

Live mode settings are `LLM_PROVIDER` (default `groq`), `LLM_MODEL` and `LLM_API_KEY`.
Live mode is not implemented yet, so the service refuses to start with a key set unless
`AI_MOCK=true`.

## Run it locally

Start the monolith first (from `code/`: `docker compose up -d --build`), then:

```
cd code/backend/services/ai-service
cp .env.example .env      # AI_MOCK=true, MONOLITH_URL and CATALOG_URL point at the monolith
npm install
npm start                 # http://localhost:3001
```

Try it:

```
curl http://localhost:3001/health
curl -X POST http://localhost:3001/api/users/1/recommendations -H "Content-Type: application/json" -d "{\"request\": \"Something like The Lord of the Rings but shorter\"}"
```

## Tests

`tests/ai.postman_collection.json` (repo root) runs against the AI service in mock mode
with the monolith's sample data:

```
npx newman run tests/ai.postman_collection.json
```

Use `--env-var aiUrl=...` to point it at a different address.

Mock mode replaces only the LLM: the concierge still searches the real Open Library through
the Catalog. When Open Library takes longer than the Catalog's 5-second timeout, the concierge
request correctly returns 503 and that one test fails; run the collection again.
