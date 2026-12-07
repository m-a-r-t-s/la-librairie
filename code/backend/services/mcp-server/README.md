# MCP server (bonus)

Offers La LibrAIrie's operations as [Model Context Protocol](https://modelcontextprotocol.io) tools, so
any MCP client (MCP Inspector, VS Code, our agent) can use them. It is a thin layer over our REST APIs:
every tool call becomes **one REST call through the API gateway, with a JWT**, so the services'
own authentication and validation apply. It never touches the database.

| Tool | REST call (through the gateway) | Service | Owner |
|---|---|---|---|
| `search_books` | `GET /api/books/search` | Catalog | Martha (wraps Faiz's service) |
| `list_my_shelves` | `GET /api/shelves` | Monolith | Martha |
| `get_shelf` | `GET /api/shelves/{shelfId}` | Monolith | Martha |
| `add_book_to_shelf` | `POST /api/shelves/{shelfId}/books` | Monolith | Martha |
| `get_book_details` | `GET /api/books/{workId}` | Catalog | Faiz |
| `get_reading_stats` | `GET /api/stats/me` | Reading Stats | Faiz |
| `list_my_recommendations` | `GET /api/recommendations` | Recommendation | Jacob |
| `accept_recommendation` | `PATCH /api/recommendations/{id}` (`status: accepted`, adds the book to a shelf) | Recommendation | Jacob |
| `reject_recommendation` | `PATCH /api/recommendations/{id}` (`status: rejected`) | Recommendation | Jacob |

Each tool's description and input schema come from the service's OpenAPI file. Errors come back as
short messages that tell the client what happened and what to do next (for example, a 404 says not to
guess ids), with `isError: true`.

## Run and test

The stack must be running (`docker compose up` in `code/`), since the tools call the gateway on
port 8080.

```
cd code/backend/services/mcp-server
npm install
cp .env.example .env        # optional: the defaults are the same
npm run test:mcp            # lists the tools and calls search_books
node src/test-client.js list_my_shelves '{}'
node src/test-client.js get_shelf '{"shelfId":1}'
node src/test-client.js get_book_details '{"workId":"OL27482W"}'
node src/test-client.js get_reading_stats '{"year":2026}'
node src/test-client.js list_my_recommendations '{"status":"proposed","limit":3}'
node src/test-client.js reject_recommendation '{"recommendationId":1,"reason":"notNow"}'
npm run mcp:list            # the same tools/list with MCP Inspector
npm run inspector           # Inspector's web page: call any tool with a form
```

The server signs in as `MCP_LOGIN` (default `reader1`, a local development account). It talks over
stdio, so an MCP client starts it; it does not listen on a port.

## Adding a tool

Add an entry to `src/tools.js` with a `definition` (name, description, JSON Schema from your
OpenAPI file) and a `run` function that calls `callApi` with your gateway path. The server registers
every tool in that list automatically.
