// La LibrAIrie - frontend GraphQL helper (owner: Martha)
//
// One small function for every page that talks to the GraphQL service:
//
//   import { gql } from '../lib/graphql';
//   const data = await gql(`query { myShelves { id name } }`);
//
// - Sends POST /graphql (a relative URL, so it works behind NGINX/the gateway in Compose, Kubernetes and GCP)
// - Adds "Authorization: Bearer <token>" when the reader is logged in (token kept in sessionStorage,
//   as proposed in docs/contracts.md section 9)
// - Throws a GraphQLRequestError with the server's message and code (BAD_USER_INPUT, UNAUTHENTICATED,
//   FORBIDDEN, NOT_FOUND, CONFLICT, SERVICE_UNAVAILABLE, or NETWORK / SERVER from this helper)
// - On UNAUTHENTICATED it calls the handler set with onUnauthenticated() (e.g. go to the login page)

const TOKEN_KEY = 'token';
const ENDPOINT = '/graphql';

export function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token) {
  try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* storage blocked: stays logged out */ }
}
export function clearToken() {
  try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* nothing to clear */ }
}

let unauthenticatedHandler = () => {};
/** Set once by the app shell, e.g. onUnauthenticated(() => navigate('/login')). */
export function onUnauthenticated(handler) {
  unauthenticatedHandler = handler;
}

export class GraphQLRequestError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'GraphQLRequestError';
    this.code = code;
  }
}

/** Runs a query or mutation and returns its `data`. Throws GraphQLRequestError on any error. */
export async function gql(query, variables = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
  } catch {
    throw new GraphQLRequestError('Could not reach the server. Check your connection and try again.', 'NETWORK');
  }

  let body = null;
  try { body = await res.json(); } catch { /* not JSON, handled below */ }

  // GraphQL errors (the service returns them with HTTP 200 and an extensions.code)
  if (body && Array.isArray(body.errors) && body.errors.length > 0) {
    const first = body.errors[0];
    const code = (first.extensions && first.extensions.code) || 'ERROR';
    if (code === 'UNAUTHENTICATED') {
      clearToken();
      unauthenticatedHandler();
    }
    throw new GraphQLRequestError(first.message, code);
  }

  // Errors from the gateway itself, e.g. 502 / 504 with { "error": "..." }
  if (!res.ok || !body) {
    const message = (body && body.error) || `The server returned an error (${res.status}).`;
    throw new GraphQLRequestError(message, 'SERVER');
  }

  return body.data;
}
