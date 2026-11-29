# Recommendation service - Stores AI picks and the user’s decisions. Owner: Jacob

Stores the AI Reading Concierge's picks and what the user decided about each one. It owns the
`recommendations` table in the shared PostgreSQL database. Accepting a pick adds the book to the
user's shelf through the monolith, with the user's own token (docs/contracts.md, section 6).

It is separate from the AI service so that picks can still be read, accepted and rejected when
the LLM is down.

## Endpoints

Full details in [`openapi.yaml`](openapi.yaml), served with Swagger UI at `/api-docs`
(http://localhost:3003/api-docs in Docker Compose). Every endpoint needs
`Authorization: Bearer <token>` and works on the signed-in user's own recommendations;
someone else's answers 404, like one that doesn't exist.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | 200 when the service and its database are up, 503 otherwise |
| GET | `/api/recommendations?status=` | My recommendations, newest first; optional `status`: `proposed`, `accepted` or `rejected` |
| PATCH | `/api/recommendations/{id}` | Accept `{ "status": "accepted", "shelfId": 3 }` or reject `{ "status": "rejected", "reason": "notNow" }` |
| POST | `/internal/recommendations` | **AI service only** (the gateway never routes `/internal/*`): save 1–5 verified picks as `proposed`, all or none |

A recommendation looks like:

```json
{
  "id": 7, "workId": "OL8400950W", "book": { "title": "The Blade Itself", "...": "Book fields" },
  "request": "Something like The Lord of the Rings but shorter",
  "explanation": "Shares the \"Fantasy\" subject with The Lord of the Rings, which you rated 5/5.",
  "status": "rejected", "reason": "notNow",
  "createdAt": "2026-11-23T19:05:00.000Z", "decidedAt": "2026-11-23T19:07:12.000Z"
}
```

`book` comes from the Catalog's batch endpoint (one call per list). If the Catalog is down, the
recommendations are still returned with `book: null`.

## Accepting and rejecting

- **Reject** records `rejected`, the reason and the time. `reason` is `notInterested` (the
  default: the concierge never suggests that book again) or `notNow` (not suggested for 14 days).
- **Accept** first adds the book to the chosen shelf through the monolith
  (`POST /api/shelves/{shelfId}/books`, status `wantToRead`), then records `accepted`. If the
  monolith refuses (the shelf isn't yours: 404; the book is already on it: 409; the catalog is
  unavailable: 503), that answer is returned and the recommendation stays `proposed`, so you can
  pick another shelf.
- Only a `proposed` recommendation can be decided (409 otherwise). Rows are never deleted, so
  every suggestion and decision stays on record.

## Database

The `recommendations` table (`data/init/001_schema.sql`) has `decision_reason`
(`not_interested` / `not_now`, only for rejected rows) and `decided_at` (set once decided), kept
consistent by CHECK constraints. A database created before these columns existed can be brought
up to date without losing data:

```
docker exec -i librairie-db psql -U <user> -d <database> < data/updates/001_recommendation_decisions.sql
```

## Run it

With Docker Compose it starts with the rest of the stack (from `code/`: `docker compose up --build`),
reachable through the gateway at http://localhost:8080/api/recommendations, or directly at
http://localhost:3003.

Without Docker (the database, monolith and Catalog must be running):

```
cd code/backend/services/recommendation-service
cp .env.example .env      # DATABASE_URL and JWT_SECRET: same as the monolith
npm install
npm start                 # http://localhost:3003
```

## Tests

`tests/recommendation.postman_collection.json` (repo root) logs in, saves picks through the
internal endpoint (directly on port 3003), then lists, rejects and accepts through the gateway,
checks the error cases, and deletes the shelf it created, so it can be run repeatedly:

```
npx newman run tests/recommendation.postman_collection.json
```
