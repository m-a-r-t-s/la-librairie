// La LibrAIrie - shared REST helper (owner: Faiz)
//
// Every page that calls a REST endpoint uses apiFetch, so all of them behave the same way:
//
//   import { apiFetch } from '../lib/api';
//   const { results } = await apiFetch('/api/books/search?q=dune');           // GET
//   await apiFetch('/api/shelves', { method: 'POST', body: { name: 'Faves' } }); // JSON body
//
// - Relative URLs only (/api/...), so the same build works in Vite dev, Compose, Kubernetes and GCP
// - Adds "Authorization: Bearer <token>" when the reader is logged in (same sessionStorage key,
//   "token", as lib/graphql.js; see docs/contracts.md section 9)
// - Errors use the agreed format { error, details? } (contracts section 3) and are thrown as ApiError
// - A 401 on a request that carried a token means the login expired: the token is cleared and the
//   app sends the reader to /login (the handler is set once by the app shell)
// GraphQL pages use lib/graphql.js instead (GraphQL reports an expired login as 200 + UNAUTHENTICATED).

import { getToken, clearToken } from './graphql';

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;       // HTTP status, or 0 when the server could not be reached
    this.details = details || [];
  }
}

let unauthorizedHandler = () => {};
/** Set once by the app shell, e.g. onUnauthorized(() => navigate('/login')). */
export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

/**
 * Calls a REST endpoint and returns the parsed JSON (or null for 204 / empty bodies).
 * options: { method, body (an object, sent as JSON), headers, signal }
 */
export async function apiFetch(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const token = getToken();
  const finalHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (token) finalHeaders.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(path, {
      method,
      headers: finalHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }

  if (!res.ok) {
    // Only an expired/invalid login sends the reader to /login, not a wrong password on the login form
    if (res.status === 401 && token) {
      clearToken();
      unauthorizedHandler();
    }
    const message = (data && data.error) || `The server returned an error (${res.status}).`;
    throw new ApiError(message, res.status, data && data.details);
  }
  return data;
}
