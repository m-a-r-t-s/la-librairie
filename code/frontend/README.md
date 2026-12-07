# Frontend

React app (Vite), served by NGINX in Docker. Owner: Faiz (shell), each owner their own pages.
The browser only uses relative URLs (`/api/...`, `/graphql`); NGINX (or Vite in development)
forwards them to the API gateway, as agreed in [`docs/contracts.md`](../../docs/contracts.md) section 9.

## Run it

**With Docker** (from `code/`): `docker compose up --build`, then open <http://localhost:8081>.
`GET /health` answers 200.

**For development** (hot reload), with the rest of the stack running in Compose. Vite 8 needs
**Node.js 20.19 or newer** (22 LTS, like the Docker images); older versions fail to start it:

```
cd code
npm install                      # once; installs every workspace, including this one
npm run dev -w frontend          # http://localhost:5173, /api and /graphql go to the gateway on :8080
```

To point Vite somewhere else: `GATEWAY_URL=http://localhost:3000 npm run dev -w frontend`.

Local logins: `reader1` / `reader1-password` (role `user`), `admin` / `admin-password` (role `admin`).

## Pages and routes

| Route | Page | Owner | Sign-in |
|---|---|---|---|
| `/` | Home | Faiz | no |
| `/login` | Log in / create account | Faiz | no |
| `/search` | Book search by title, author or subject; book details (description, author summary from Wikipedia) and add to a shelf | Faiz | no (adding to a shelf needs a login) |
| `/shelves` | My Shelves (GraphQL) | Martha | yes |
| `/shelves/rest` | My Shelves, REST version (for the report's comparison only) | Martha | yes |
| `/recommendations` | AI Recommendations, "Ask the Concierge": ask for picks, add one to a shelf or reject it, earlier picks still waiting for a decision | Jacob | yes |
| `/year` | My Reading Year: pick a year and get an AI summary of it (books, pages, average rating, book of the year, highlights, top subjects, a suggestion for next year); a saved summary comes back at once | Jacob | yes |
| `/stats` | Reading Stats: books, pages, average rating and busiest month for a year, month-by-month chart (books or pages), top subjects | Faiz | yes |
| `/dashboard` | Analytics dashboard: requests, error rate, latency and AI usage, live (refreshes every 5 s), with per-service and per-endpoint tables | Faiz | `admin` only |

## Adding your page

1. Replace your placeholder in `src/pages/` (keep the file name), plus your CSS if any.
2. The route is already in `src/App.jsx`. A new page needs one `<Route>` line there, wrapped in
   `<RequireAuth>` (or `<RequireAuth role="admin">`) if it needs a signed-in reader, and one entry
   in the `NAV` list in `src/components/Layout.jsx`.

## Calling the APIs

```js
import { apiFetch, ApiError } from '../lib/api';   // REST
import { gql } from '../lib/graphql';              // GraphQL (Martha)
import { useAuth } from '../lib/auth.jsx';         // who is signed in

const { results } = await apiFetch('/api/books/search?q=dune');
await apiFetch('/api/shelves', { method: 'POST', body: { name: 'Summer' } });
const { user, isAdmin } = useAuth();               // user = { id, username, email, role }
```

- The token is kept in `sessionStorage` under the key `token`; both helpers add
  `Authorization: Bearer <token>`.
- Errors are thrown as `ApiError` (`message`, `status`, `details`) in the agreed `{ error, details }` format.
- An expired login (REST `401`, or GraphQL `UNAUTHENTICATED`) clears the token and sends the reader to
  `/login`, then back to the page they were on after they log in again.

## Look and feel

Same style as the report and logo: **Pacifico** for the brand, **#356386** for highlights, **Lato** for
text (fonts are bundled, so nothing loads from Google). Shared classes and variables are in
`src/styles/app.css`: `.page`, `.page-title`, `.card`, `.button`, `.button--primary`, `.muted`,
`var(--accent)`. Prefix your own classes (like My Shelves' `ms-`) so pages don't clash.

## Files

```
frontend/
├── Dockerfile, .dockerignore      Node builds the app, nginx:1.27-alpine serves it
├── nginx/                         forwards /api, /graphql, /api-docs to GATEWAY_URL; /health; SPA fallback
├── vite.config.js                 dev server + proxy to the gateway
└── src/
    ├── main.jsx, App.jsx          entry point and routes
    ├── components/                Layout (header, nav, footer), RequireAuth, Charts (SVG bar and line charts), PagePlaceholder
    ├── lib/                       api.js (REST), graphql.js (GraphQL), auth.jsx (login state)
    ├── pages/                     one file per page
    └── styles/app.css             theme
```

**Kubernetes:** the image reads `GATEWAY_URL` at startup. Inside the cluster, NGINX needs the full
service name, e.g. `GATEWAY_URL=http://gateway.la-librairie.svc.cluster.local:3000`.
