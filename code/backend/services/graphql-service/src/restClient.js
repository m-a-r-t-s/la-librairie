//
// restClient.js - calls our REST APIs and turns their errors into GraphQL errors
//
// The GraphQL service owns no data. It composes:
//   - the monolith (the user, shelves, shelf entries)       MONOLITH_URL
//   - the Catalog  (book details: Open Library + our cache)  CATALOG_URL
// Calls on behalf of the user forward their Authorization header unchanged
// (docs/contracts.md, section 2).
//
import { GraphQLError } from 'graphql';

const MONOLITH_URL = process.env.MONOLITH_URL || 'http://localhost:3000';
const CATALOG_URL = process.env.CATALOG_URL || 'http://localhost:3000';
const TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS) || 7000;

// HTTP status -> GraphQL error code (docs/contracts.md, section 3)
const CODES = { 400: 'BAD_USER_INPUT', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT' };
const codeFor = (status) => CODES[status] ?? (status >= 500 ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR');

/**
 * Sends a request and returns the JSON body (or null for 204).
 * Every failure becomes a GraphQLError with extensions.code; the REST message and
 * details are kept, so the client sees e.g. "You already have a shelf named ...".
 */
async function request(baseUrl, method, path, { auth, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (auth) headers.Authorization = auth;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const what = err.name === 'TimeoutError' ? `did not respond within ${TIMEOUT_MS} ms` : 'could not be reached';
    throw new GraphQLError(`${new URL(baseUrl).host} ${what}`, { extensions: { code: 'SERVICE_UNAVAILABLE' } });
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new GraphQLError(data?.error ?? `Upstream service returned ${res.status}`, {
      extensions: { code: codeFor(res.status), status: res.status, details: data?.details },
    });
  }
  return data;
}

const enc = encodeURIComponent;

// ---- Monolith (needs the user's token)
export const getMe = (auth) => request(MONOLITH_URL, 'GET', '/api/auth/me', { auth });
export const listShelves = (auth) => request(MONOLITH_URL, 'GET', '/api/shelves', { auth });
export const getShelf = (auth, id) => request(MONOLITH_URL, 'GET', `/api/shelves/${enc(id)}`, { auth });
export const createShelf = (auth, name) => request(MONOLITH_URL, 'POST', '/api/shelves', { auth, body: { name } });
export const renameShelf = (auth, id, name) =>
  request(MONOLITH_URL, 'PATCH', `/api/shelves/${enc(id)}`, { auth, body: { name } });
export const deleteShelf = (auth, id) => request(MONOLITH_URL, 'DELETE', `/api/shelves/${enc(id)}`, { auth });
export const addToShelf = (auth, shelfId, body) =>
  request(MONOLITH_URL, 'POST', `/api/shelves/${enc(shelfId)}/books`, { auth, body });
export const updateEntry = (auth, shelfId, workId, body) =>
  request(MONOLITH_URL, 'PATCH', `/api/shelves/${enc(shelfId)}/books/${enc(workId)}`, { auth, body });
export const removeEntry = (auth, shelfId, workId) =>
  request(MONOLITH_URL, 'DELETE', `/api/shelves/${enc(shelfId)}/books/${enc(workId)}`, { auth });

// ---- Catalog (public)
/** One book, or null if the Catalog does not know it. */
export async function getBook(workId) {
  try {
    return await request(CATALOG_URL, 'GET', `/api/books/${enc(workId)}`);
  } catch (err) {
    if (err.extensions?.code === 'NOT_FOUND') return null;
    throw err;
  }
}

/**
 * Many books in one request: GET /api/books?ids=... (docs/contracts.md, section 5).
 * Until the Catalog has that endpoint (CATALOG_BATCH=false), falls back to one request per book.
 * Returns a book or null for each work ID, in the same order.
 */
export async function getBooks(workIds) {
  if (process.env.CATALOG_BATCH === 'true') {
    const { books } = await request(CATALOG_URL, 'GET', `/api/books?ids=${workIds.map(enc).join(',')}`);
    const byId = new Map(books.map((book) => [book.workId, book]));
    return workIds.map((id) => byId.get(id) ?? null);
  }
  return Promise.all(workIds.map((id) => getBook(id).catch((err) => err)));
}

// ---- Monolith admin routes (moderation). The token must have the admin role; the monolith checks it too.
export function adminListShelves(auth, { search, first }) {
  const query = new URLSearchParams({ limit: String(first) });
  if (search) query.set('search', search);
  return request(MONOLITH_URL, 'GET', `/api/admin/shelves?${query}`, { auth });
}
export const adminRenameShelf = (auth, id, name) =>
  request(MONOLITH_URL, 'PATCH', `/api/admin/shelves/${enc(id)}`, { auth, body: { name } });
export const adminDeleteShelf = (auth, id) => request(MONOLITH_URL, 'DELETE', `/api/admin/shelves/${enc(id)}`, { auth });