// Low-level client for the Google Books API, the Catalog's fallback source
// (docs/contracts.md, section 5: 3 s timeout, no retry; a failure is an error, 502 or 504).
//
// Google Books has no Open Library work IDs, so it is used two ways:
//   - searchVolumes(): search results when Open Library is down
//   - findVolume():    a book's description and page count, looked up by title and author,
//                      when Open Library doesn't have them (works carry no page count)
// An API key is optional (GOOGLE_BOOKS_API_KEY); without one Google allows a modest daily quota.
const { ApiError } = require('../helpers/errors');
const { getJson } = require('./http');

const BASE_URL = (process.env.GOOGLE_BOOKS_URL || 'https://www.googleapis.com/books/v1').replace(/\/+$/, '');
const API_KEY = process.env.GOOGLE_BOOKS_API_KEY || '';
const TIMEOUT_MS = 3000;
const MAX_RESULTS = 40;   // Google's own maximum per request
const SUBJECT_LIMIT = 10;
const MAX_DESCRIPTION = 2000;

const quote = (text) => `"${String(text).replace(/"/g, ' ').trim()}"`;

async function volumes(q, maxResults, { deadline } = {}) {
  const url = new URL(`${BASE_URL}/volumes`);
  url.searchParams.set('q', q);
  url.searchParams.set('maxResults', String(Math.min(maxResults, MAX_RESULTS)));
  url.searchParams.set('printType', 'books');
  if (API_KEY) url.searchParams.set('key', API_KEY);
  const data = await getJson('Google Books', url, { timeoutMs: TIMEOUT_MS, deadline });
  return (data?.items ?? []).map((item) => item.volumeInfo).filter((v) => v && v.title);
}

const plainText = (html) => {
  if (typeof html !== 'string') return null;
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return null;
  return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION).replace(/\s+\S*$/, '')}…` : text;
};

const positiveOrNull = (n) => (Number.isInteger(n) && n > 0 ? n : null);
const https = (url) => (typeof url === 'string' ? url.replace(/^http:\/\//, 'https://') : null);

/** A Google Books volume in the Book shape (without a workId: Google doesn't know Open Library's) */
const fromVolume = (v) => {
  const year = String(v.publishedDate ?? '').match(/^\d{4}/);
  return {
    title: v.title,                                       // without the subtitle, like Open Library's titles
    authors: Array.isArray(v.authors) ? v.authors : [],
    coverUrl: https(v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail),
    subjects: (Array.isArray(v.categories) ? v.categories : []).slice(0, SUBJECT_LIMIT),
    firstPublishYear: year ? Number(year[0]) : null,
    pageCount: positiveOrNull(v.pageCount),
    description: plainText(v.description),
  };
};

/** Search with the same terms as our search endpoint. Throws ApiError 504 (timeout) or 502. */
async function searchVolumes({ q, author, subject, limit }, { deadline } = {}) {
  const parts = [q, author && `inauthor:${quote(author)}`, subject && `subject:${quote(subject)}`].filter(Boolean);
  try {
    return (await volumes(parts.join(' '), limit, { deadline })).map(fromVolume);
  } catch (err) {
    console.error(`Google Books search failed: ${err.message}`);
    throw err.kind === 'timeout'
      ? new ApiError(504, 'Book search timed out (Open Library and Google Books). Please try again later.')
      : new ApiError(502, 'Book search is unavailable (Open Library and Google Books). Please try again later.');
  }
}

const normalize = (text) => String(text ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const lastName = (name) => normalize(name).split(' ').pop();

/** Same book? The titles must match (ignoring case and punctuation), and so must an author's last name */
function sameBook(volume, { title, authors }) {
  if (normalize(volume.title) !== normalize(title)) return false;
  if (!authors?.length) return true;
  const wanted = new Set(authors.map(lastName));
  return (volume.authors ?? []).some((a) => wanted.has(lastName(a)));
}

/**
 * The best-matching volume for a book we already know, or null (no match, or Google failed:
 * this is only extra information, so failures never fail the request).
 * Returns { description, pageCount }.
 */
async function findVolume({ title, authors }, { deadline } = {}) {
  const q = [`intitle:${quote(title)}`, authors?.[0] && `inauthor:${quote(authors[0])}`].filter(Boolean).join(' ');
  try {
    const matches = (await volumes(q, 10, { deadline })).filter((v) => sameBook(v, { title, authors }));
    if (!matches.length) return null;
    // Prefer an edition that has both fields; then the one with the longest description
    const best = matches
      .map(fromVolume)
      .sort((a, b) => (!!b.pageCount + !!b.description) - (!!a.pageCount + !!a.description)
        || (b.description?.length ?? 0) - (a.description?.length ?? 0))[0];
    return { description: best.description, pageCount: best.pageCount };
  } catch (err) {
    console.error(`Google Books lookup failed for "${title}": ${err.message}`);
    return null;
  }
}

module.exports = { searchVolumes, findVolume, sameBook, fromVolume };
