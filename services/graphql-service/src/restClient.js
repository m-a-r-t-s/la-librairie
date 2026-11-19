//
// restClient.js - calls our existing REST APIs
//
// The GraphQL service owns no data. It composes:
//   - the monolith (shelves, entries, reading history)
//   - the Catalog (book details, from Open Library and our cache)
// In Phase II version, both are still running in the same Express app, so both URLs default
// to it. When Catalog becomes its own service, only the CATALOG_URL changes.
//
import { GraphQLError } from 'graphql';

const MONOLITH_URL = process.env.MONOLITH_URL || 'http://localhost:3000';
const CATALOG_URL = process.env.CATALOG_URL || 'http://localhost:3000';
const TIMEOUT_MS = 5000;

/**
 * GETs a URL and returns its JSON body.
 * Returns null on 404. Turns network and server failures into GraphQL errors
 * with a code in "extensions", instead of a generic 500.
 */
async function getJson(url) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GraphQLError(`Could not reach ${new URL(url).host}`, {
      extensions: { code: 'UPSTREAM_UNAVAILABLE' },
    });
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new GraphQLError(`Upstream service returned ${res.status}`, {
      extensions: { code: 'UPSTREAM_ERROR', status: res.status },
    });
  }
  return res.json();
}

export const getHistory = (userId) => getJson(`${MONOLITH_URL}/api/users/${userId}/history`);

export const getBook = (workId) =>
  getJson(`${CATALOG_URL}/api/books/${encodeURIComponent(workId)}`);