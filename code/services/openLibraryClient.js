// Low-level client for the Open Library API
// Handles timeouts and upstream failures (but knows nothing about our database)
const { ApiError } = require('../helpers/errors');

const BASE_URL = 'https://openlibrary.org';
const TIMEOUT_MS = 5000;
const HEADERS = { 'User-Agent': 'LaLibrAIrie/1.0 (TCSS 559 student project)' };
const SEARCH_FIELDS = 'key,title,author_name,cover_i,first_publish_year,subject,number_of_pages_median';

const unavailable = () => new ApiError(503, 'Open Library is unavailable. Please try again later.');

// GET a JSON resource
//  returns null on 404
//  throws a 503 ApiError on timeouts and other failures
async function getJson(path, params = {}) {
  const url = new URL(path, BASE_URL);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  }

  let response;
  try {
    response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    console.error('Open Library request failed:', err.message);
    throw unavailable();
  }

  if (response.status === 404) return null;
  if (!response.ok) {
    console.error(`Open Library returned ${response.status} for ${url.pathname}`);
    throw unavailable();
  }
  return response.json();
}

// Search works
// Returns the raw "docs" array from Open Library
async function searchWorks({ q, author, subject, limit }) {
  const data = await getJson('/search.json', { q, author, subject, limit, fields: SEARCH_FIELDS });
  return data?.docs ?? [];
}

// Fetch one work plus its author names
// Returns null if the work does not exist
async function fetchWork(workId, redirectsLeft = 1) {
  const work = await getJson(`/works/${workId}.json`);
  if (!work) return null;

  // Merged works are returned as redirect records pointing at the surviving work
  if (work.type?.key === '/type/redirect' && work.location && redirectsLeft > 0) {
    return fetchWork(work.location.replace('/works/', ''), redirectsLeft - 1);
  }

  // Works only store author keys, so look up the names (first three authors)
  const authorKeys = (work.authors ?? []).map((a) => a.author?.key).filter(Boolean).slice(0, 3);
  const authorNames = await Promise.all(
    authorKeys.map((key) => getJson(`${key}.json`).then((a) => a?.name ?? null).catch(() => null))
  );

  return { work, authorNames: authorNames.filter(Boolean) };
}

module.exports = { searchWorks, fetchWork };