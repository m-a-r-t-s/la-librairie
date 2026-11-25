# graphql-service

The GraphQL API behind the **My Shelves** page (owner: Martha). It gives the frontend one
endpoint for shelves, the books on them and their Catalog details, so a page loads with a
single request instead of one REST call per shelf and per book.

Built with GraphQL Yoga (Node.js). It stores nothing itself: shelves come from the monolith
and book details from the Catalog, both over REST.

| | |
|---|---|
| Endpoint | `POST /graphql` (GraphiQL in a browser: `GET /graphql`) |
| Health | `GET /health` |
| Port | 3000 in the container, **4000** on the host (Compose); reached through the gateway on 8080 |
| Schema | `src/schema.graphql` (every type and field is documented, also visible in GraphiQL) |

## How it works

- **Authentication.** The JWT from `Authorization: Bearer <token>` is checked with the shared
  `jwtAuth` helper, and the same header is forwarded to the monolith, so the monolith's
  ownership checks still apply. `book` is public; everything else needs a token. The gateway
  does not check `/graphql` itself (see `docs/contracts.md`, section 4).
- **Roles.** Every mutation names the roles allowed to run it (`requireRole` in
  `src/resolvers.js`). The shelf mutations need `USER` or `ADMIN`; moderation (`allShelves`,
  `moderateShelf`) needs `ADMIN`. Anyone else gets `FORBIDDEN`, and the monolith's
  `/api/admin/*` routes check the role again.
- **DataLoader.** Each request gets fresh loaders (`src/loaders.js`), so a book is fetched from
  the Catalog only once per request, however many shelves it is on. With `CATALOG_BATCH=true`,
  all books on the page are fetched in one `GET /api/books?ids=...` call.
- **Depth limit.** Queries deeper than 6 levels are rejected before any resolver runs
  (`DEPTH_LIMIT_EXCEEDED`). A shelf's entries point back to their shelf, so without a limit a
  query could nest forever.
- **Errors.** REST errors become GraphQL error codes: 400 → `BAD_USER_INPUT`,
  401 → `UNAUTHENTICATED`, 403 → `FORBIDDEN`, 404 → `NOT_FOUND`, 409 → `CONFLICT`,
  502/503/504 → `SERVICE_UNAVAILABLE`. A missing or someone else's shelf returns `null`.

## Operations

| Queries | Mutations |
|---|---|
| `me`, `myShelves`, `shelf(id)`, `book(workId)`, `allShelves(search, first)` (admin) | `createShelf`, `renameShelf`, `deleteShelf`, `addToShelf`, `updateShelfEntry`, `removeFromShelf`, `moderateShelf` (admin) |

Example queries and mutations with sample responses: [`docs/graphql/example-queries.md`](../../../../docs/graphql/example-queries.md).

Example: the whole My Shelves page in one request.

```graphql
query MyShelvesPage {
  myShelves {
    id
    name
    entryCount
    entries(first: 100) {
      status
      rating
      notes
      book { workId title authors coverUrl firstPublishYear }
    }
  }
}
```

Example: add a book to a shelf.

```graphql
mutation Add($input: AddToShelfInput!) {
  addToShelf(input: $input) { status book { title } }
}
```

```json
{ "input": { "shelfId": "1", "workId": "OL27482W", "status": "READING" } }
```

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Listening port (`3000` in Compose and Kubernetes) |
| `MONOLITH_URL` | `http://localhost:3000` | Shelves API |
| `CATALOG_URL` | `http://localhost:3000` | Book details (the monolith until the Catalog is extracted) |
| `CATALOG_BATCH` | `false` | `true`: all books on a page in one `GET /api/books?ids=...` call (set in Compose and Kubernetes) |
| `UPSTREAM_TIMEOUT_MS` | `7000` | Timeout for each REST call (the Catalog's fallback can take about 6 s) |
| `GRAPHQL_MAX_DEPTH` | `6` | Depth limit |
| `JWT_SECRET` | none | Same secret as the monolith (from `.env` or the Kubernetes Secret) |

## Running

With Docker Compose, from `code/`:

    docker compose up --build

Then open http://localhost:8080/graphql (through the gateway) or http://localhost:4000/graphql.
To send a token in GraphiQL, add it under **Headers**:

```json
{ "Authorization": "Bearer <token from POST /api/auth/login>" }
```

## Testing

`tests/graphql.postman_collection.json` (29 requests) runs through the gateway: the public
book query, every shelf query and mutation, admin moderation, and the error cases (no token,
wrong role, query too deep, duplicates, rating out of range). With the stack running:

    npx newman run tests/graphql.postman_collection.json
