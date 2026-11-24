# GraphQL example queries

Example operations for the La LibrAIrie GraphQL service, with sample responses from the local
development database (`data/init`). The schema is in [`schema.graphql`](schema.graphql).

**Try them:** start the stack (`docker compose up --build` in `code/`), open
http://localhost:8080/graphql (GraphiQL, through the gateway), and paste the query. For anything
except `book`, log in first (`POST /api/auth/login`) and add the token under **Headers**:

```json
{ "Authorization": "Bearer <token>" }
```

Development logins (local only): `reader1 / reader1-password`, `admin / admin-password`.

| # | Operation | Token | What it shows |
|---|---|---|---|
| 1 | `MyShelvesPage` query | reader | The whole My Shelves page in one request (monolith + Catalog) |
| 2 | `Book` query | none | A public query with an argument |
| 3 | `AddToShelf` mutation | reader | A mutation with an input type |
| 4 | `UpdateEntry` mutation | reader | Partial update; `null` clears a field |
| 5 | `Moderate` mutation | **admin** | A role-protected mutation (a reader gets `FORBIDDEN`) |

---

## 1. The whole My Shelves page in one request

Composes two sources: shelves and entries from the **monolith**, book details from the
**Catalog** (through a DataLoader, so each book is fetched once). With REST, the browser would
need one call for the shelf list, one per shelf, and one per book.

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

Response (as `reader1`):

```json
{
  "data": {
    "myShelves": [
      {
        "id": "1",
        "name": "Favorites",
        "entryCount": 2,
        "entries": [
          {
            "status": "READ",
            "rating": 4,
            "notes": null,
            "book": {
              "workId": "OL82563W",
              "title": "Harry Potter and the Philosopher's Stone",
              "authors": ["J.K. Rowling"],
              "coverUrl": "https://covers.openlibrary.org/b/id/10521270-M.jpg",
              "firstPublishYear": 1997
            }
          },
          {
            "status": "READ",
            "rating": 5,
            "notes": "Loved the worldbuilding.",
            "book": {
              "workId": "OL27448W",
              "title": "The Lord of the Rings",
              "authors": ["J.R.R. Tolkien"],
              "coverUrl": "https://covers.openlibrary.org/b/id/14625765-M.jpg",
              "firstPublishYear": 1954
            }
          }
        ]
      },
      {
        "id": "2",
        "name": "To Read",
        "entryCount": 1,
        "entries": [
          {
            "status": "WANT_TO_READ",
            "rating": null,
            "notes": null,
            "book": {
              "workId": "OL999001W",
              "title": "Untitled Field Notes",
              "authors": [],
              "coverUrl": null,
              "firstPublishYear": null
            }
          }
        ]
      },
      { "id": "3", "name": "Book Club", "entryCount": 0, "entries": [] }
    ]
  }
}
```

`entries` also takes filters: `entries(status: READ, minRating: 4, first: 10, after: "2")`.

## 2. One book (public, with an argument)

```graphql
query Book($workId: ID!) {
  book(workId: $workId) { workId title authors subjects firstPublishYear pageCount }
}
```

```json
{ "workId": "OL27448W" }
```

```json
{
  "data": {
    "book": {
      "workId": "OL27448W",
      "title": "The Lord of the Rings",
      "authors": ["J.R.R. Tolkien"],
      "subjects": ["Fantasy", "Adventure"],
      "firstPublishYear": 1954,
      "pageCount": 1178
    }
  }
}
```

An unknown work ID returns `{ "data": { "book": null } }`.

## 3. Add a book to a shelf (input type)

```graphql
mutation AddToShelf($input: AddToShelfInput!) {
  addToShelf(input: $input) {
    id
    status
    book { workId title }
  }
}
```

```json
{ "input": { "shelfId": "3", "workId": "OL27448W", "status": "READING" } }
```

```json
{
  "data": {
    "addToShelf": {
      "id": "4",
      "status": "READING",
      "book": { "workId": "OL27448W", "title": "The Lord of the Rings" }
    }
  }
}
```

The same book again on the same shelf returns `CONFLICT`:

```json
{
  "errors": [
    {
      "message": "Book OL27448W is already on shelf 3",
      "path": ["addToShelf"],
      "extensions": { "code": "CONFLICT", "status": 409 }
    }
  ],
  "data": null
}
```

## 4. Update a book on a shelf (partial update)

Only the fields you send change; `null` clears `rating` or `notes`.

```graphql
mutation UpdateEntry($input: UpdateShelfEntryInput!) {
  updateShelfEntry(input: $input) { status rating notes }
}
```

```json
{ "input": { "shelfId": "3", "workId": "OL27448W", "status": "READ", "rating": 5, "notes": "Finished it!" } }
```

```json
{
  "data": {
    "updateShelfEntry": { "status": "READ", "rating": 5, "notes": "Finished it!" }
  }
}
```

A rating outside 1–5 returns `BAD_USER_INPUT`, with the monolith's message.

## 5. Moderate any user's shelf (admin only)

Admins can find, rename or delete **any** user's shelf, e.g. one with an offensive name. Every
action is logged by the monolith with the admin's username.

```graphql
query FindShelves($search: String) {
  allShelves(search: $search) { id name owner entryCount }
}
```

```json
{ "search": "club" }
```

```json
{
  "data": {
    "allShelves": [{ "id": "3", "name": "Book Club", "owner": "reader1", "entryCount": 1 }]
  }
}
```

```graphql
mutation Moderate($input: ModerateShelfInput!) {
  moderateShelf(input: $input) {
    action
    shelfId
    shelf { id name owner }
  }
}
```

```json
{ "input": { "shelfId": "3", "action": "RENAME", "newName": "Reading Group" } }
```

Response (as `admin`):

```json
{
  "data": {
    "moderateShelf": {
      "action": "RENAME",
      "shelfId": "3",
      "shelf": { "id": "3", "name": "Reading Group", "owner": "reader1" }
    }
  }
}
```

With `"action": "DELETE"` the response has `"shelf": null`.

The same mutation with a reader's token:

```json
{
  "errors": [
    {
      "message": "This needs the ADMIN role",
      "path": ["moderateShelf"],
      "extensions": { "code": "FORBIDDEN" }
    }
  ],
  "data": null
}
```

---

## Errors at a glance

| Code | When | Example |
|---|---|---|
| `UNAUTHENTICATED` | No token, or an invalid or expired one | `myShelves` without a token |
| `FORBIDDEN` | Valid token, wrong role | A reader calling `allShelves` or `moderateShelf` |
| `BAD_USER_INPUT` | Invalid arguments | `rating: 9`; `RENAME` without `newName` |
| `NOT_FOUND` | A book the Catalog doesn't know, on an entry | |
| `CONFLICT` | Duplicate shelf name or book | Example 3 |
| `DEPTH_LIMIT_EXCEEDED` | Query nested deeper than 6 levels | `myShelves { entries { shelf { entries { shelf { entries { shelf { id } } } } } } }` |
| `SERVICE_UNAVAILABLE` | The monolith or Catalog is down or too slow (7 s) | |

A shelf that doesn't exist or belongs to someone else is `null` (from `shelf(id:)`), so the API
never reveals which shelf IDs exist.
