// Low-level client for the Open Library API (knows nothing about our database).
// Timeouts and retries as agreed in docs/contracts.md, section 5:
//   6 s per request; one retry after 300 ms, only on 5xx or network errors (a timeout has already
//   used its 6 s). After that it throws: 504 for a timeout, 503 otherwise. The caller decides
//   whether to fall back to Google Books, and can pass a deadline that no attempt runs past.
//   Open Library's searches often take 2-3.5 s, so 6 s keeps them from timing out.
const { ApiError } = require('../helpers/errors');
const { getJson: get, transient } = require('./http');

const BASE_URL = (process.env.OPEN_LIBRARY_URL || 'https://openlibrary.org').replace(/\/+$/, '');
const TIMEOUT_MS = 6000;
const RETRY_DELAY_MS = 300;
const SEARCH_FIELDS = 'key,title,author_name,cover_i,first_publish_year,subject,number_of_pages_median';

const toApiError = (err) => (err.kind === 'timeout'
  ? new ApiError(504, 'Open Library took too long to answer. Please try again later.')
  : new ApiError(503, 'Open Library is unavailable. Please try again later.'));

// GET a JSON resource: null on 404, ApiError 503/504 after the retry
async function getJson(path, params = {}, { deadline } = {}) {
  const url = new URL(BASE_URL + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  }
  try {
    return await get('Open Library', url, { timeoutMs: TIMEOUT_MS, retries: 1, retryDelayMs: RETRY_DELAY_MS, retryOn: transient, deadline });
  } catch (err) {
    console.error(`Open Library request failed (${url.pathname}): ${err.message}`);
    throw err.kind ? toApiError(err) : err;
  }
}

// Search works
// Returns the raw "docs" array from Open Library
async function searchWorks({ q, author, subject, limit }, { deadline } = {}) {
  const data = await getJson('/search.json', { q, author, subject, limit, fields: SEARCH_FIELDS }, { deadline });
  return data?.docs ?? [];
}

// Fetch one work plus its author names
// Returns null if the work does not exist
async function fetchWork(workId, { deadline, redirectsLeft = 1 } = {}) {
  const work = await getJson(`/works/${workId}.json`, {}, { deadline });
  if (!work) return null;

  // Merged works are returned as redirect records pointing at the surviving work
  if (work.type?.key === '/type/redirect' && work.location && redirectsLeft > 0) {
    return fetchWork(work.location.replace('/works/', ''), { deadline, redirectsLeft: redirectsLeft - 1 });
  }

  // Works only store author keys, so look up the names (first three authors, in parallel)
  const authorKeys = (work.authors ?? []).map((a) => a.author?.key).filter(Boolean).slice(0, 3);
  const authorNames = await Promise.all(
    authorKeys.map((key) => getJson(`${key}.json`, {}, { deadline }).then((a) => a?.name ?? null).catch(() => null))
  );

  return { work, authorNames: authorNames.filter(Boolean) };
}

const MAX_DESCRIPTION = 2000;

/**
 * A work's description as plain text, or null. Open Library stores it as a string or { value },
 * often in Markdown, with a section after a "---" line (sources, "Contains" lists of other
 * works), which is dropped here.
 */
function descriptionOf(work) {
  const raw = typeof work?.description === 'string' ? work.description : work?.description?.value;
  if (typeof raw !== 'string') return null;
  const text = raw
    .split(/\r?\n[ \t]*-{3,}[ \t]*(?:\r?\n|$)/)[0]  // drop everything after a "---" line
    .replace(/\*\*([^*]+)\*\*/g, '$1')               // **bold** -> bold
    .replace(/^\s*\[\d+\]:\s*\S+\s*$/gm, '')        // reference-style link definitions
    .replace(/\[([^\]]+)\]\[\d+\]/g, '$1')           // [text][1] -> text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')         // [text](url) -> text
    .replace(/\(\s*\)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return null;
  return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION).replace(/\s+\S*$/, '')}…` : text;
}

module.exports = { searchWorks, fetchWork, descriptionOf };
