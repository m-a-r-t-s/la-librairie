# How to add your endpoint to the OpenAPI spec

Phase II needs a YAML OpenAPI spec for our main endpoints. It lives in one file,
`backend/openapi.yaml`, and each of us adds our own endpoint to it.

## 1. View the docs

Start the backend (`npm run dev` in `backend/`) and open
**http://localhost:3000/api-docs**. The page is generated from `openapi.yaml`
and reloads when you save the file and refresh the browser.

## 2. Add your endpoint

Open `backend/openapi.yaml` and find the comment that marks where Bookshelf and
History paths go. Add your path there, using the catalog endpoints above it as a
model. A template for add-to-shelf:

```yaml
  /api/shelves/{shelfId}/books:
    post:
      tags: [Bookshelf]
      summary: Add a book to a shelf
      operationId: addBookToShelf
      parameters:
        - name: shelfId
          in: path
          required: true
          schema: { type: integer, minimum: 1 }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                workId: { type: string, pattern: '^OL[0-9]+W$' }
                status: { type: string, enum: [wantToRead, reading, read], default: wantToRead }
                rating: { type: [integer, 'null'], minimum: 1, maximum: 5 }
                notes:  { type: [string, 'null'] }
              required: [workId]
              additionalProperties: false
            example: { workId: OL27448W, status: read, rating: 5 }
      responses:
        '201':
          description: The book was added to the shelf
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ShelfEntry'   # define this under components/schemas
              example: { }                                 # paste a real Postman response here
        '400':
          $ref: '#/components/responses/BadRequest'
        '404':
          $ref: '#/components/responses/NotFound'
        '409':
          $ref: '#/components/responses/Conflict'
        '503':
          $ref: '#/components/responses/UpstreamUnavailable'
```

For **history**, query parameters work like the catalog search endpoint: copy
its `parameters:` list and change the names (`status`, `minRating`, `subject`,
`excludeShelved`).

## 3. Reuse the shared parts

These are already defined under `components:`. Use `$ref` instead of writing
your own:

| Use | `$ref` |
|---|---|
| A book's fields | `#/components/schemas/Book` |
| Any error body | `#/components/schemas/Error` |
| 400 / 404 / 409 / 503 / 500 responses | `#/components/responses/BadRequest`, `NotFound`, `Conflict`, `UpstreamUnavailable`, `InternalError` |
| Work ID path parameter | `#/components/parameters/WorkId` |
| Result count header | `#/components/headers/X-Total-Count` |

New schemas you need (for example `ShelfEntry` or `HistoryEntry`) go under
`components/schemas`, next to `Book`.

## 4. Rules we agreed on

- **JSON field names are camelCase** (`workId`, `firstPublishYear`), even though
  the database uses snake_case.
- **Errors use one shape:** `{ "error": "message", "details": ["..."] }`, where
  `details` is an optional list of strings.
- **Document every status code your endpoint can return,** each with an example.
- **Examples must be real.** Send the request in Postman, copy the response, and
  paste it under `example:`. YAML accepts JSON as is; just indent the pasted
  block two spaces further than the word `example`.

## 5. Check your work

- **Indentation is part of YAML's syntax.** Use spaces, never tabs.
- If `/api-docs` shows an error after you save, it is almost always indentation.
- To find the exact problem, paste the file into **https://editor.swagger.io**.
  Errors show in red on the left.
- Commit `openapi.yaml` on the same branch as your endpoint, so code and spec
  are reviewed together.
