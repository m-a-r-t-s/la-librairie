// Low-level client for Wikipedia's page summaries: a short "about the author" for book details
// (docs/contracts.md, section 5: 2 s timeout, one retry; on any failure authorSummary is null).
const { getJson, notClientError } = require('./http');

const BASE_URL = (process.env.WIKIPEDIA_URL || 'https://en.wikipedia.org/api/rest_v1').replace(/\/+$/, '');
const TIMEOUT_MS = 2000;
const MAX_EXTRACT = 1200;

// A summary only counts if it's about someone who writes, so a common name doesn't bring back
// a footballer's page. Checked on Wikipedia's short description and the first sentences.
const WRITER = /\b(writer|author|novelist|poet|playwright|dramatist|essayist|journalist|screenwriter|lyricist|historian|philosopher|biographer|memoirist|illustrator|cartoonist|philologist|scholar|scientist|critic|editor|storyteller|columnist)s?\b/i;

/**
 * { name, extract, wikipediaUrl } for an author, or null if Wikipedia has no page for that name,
 * the page isn't about a writer, or Wikipedia failed (this is extra information, never an error).
 */
async function authorSummary(name, { deadline } = {}) {
  if (!name || typeof name !== 'string') return null;
  const url = `${BASE_URL}/page/summary/${encodeURIComponent(name.trim().replace(/\s+/g, '_'))}`;
  try {
    const page = await getJson('Wikipedia', url, { timeoutMs: TIMEOUT_MS, retries: 1, retryDelayMs: 200, retryOn: notClientError, deadline });
    if (!page || page.type !== 'standard' || typeof page.extract !== 'string' || !page.extract.trim()) return null;
    if (!WRITER.test(`${page.description ?? ''} ${page.extract.slice(0, 300)}`)) return null;

    const extract = page.extract.trim();
    return {
      name: page.title || name,
      extract: extract.length > MAX_EXTRACT ? `${extract.slice(0, MAX_EXTRACT).replace(/\s+\S*$/, '')}…` : extract,
      wikipediaUrl: page.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(name.replace(/\s+/g, '_'))}`,
    };
  } catch (err) {
    console.error(`Wikipedia summary failed for "${name}": ${err.message}`);
    return null;
  }
}

module.exports = { authorSummary };
