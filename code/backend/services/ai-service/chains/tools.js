// The read-only tools the LLM may call during the concierge's search loop (Phase II, Section 7.2).
// Each call goes through our own APIs with the user's token. A tool never throws for a bad call:
// it returns { ok: false, error } so the LLM can correct itself, which is how a tool loop
// reports errors. Arguments are allowlisted, so the model can't send anything else.
const config = require('../config');
const services = require('../clients/services');
const { WORK_ID } = require('../schemas/concierge');

const SEARCH_FIELDS = ['q', 'author', 'subject', 'limit'];
const HISTORY_FIELDS = ['status', 'minRating', 'subject'];

const pick = (input, fields) =>
  Object.fromEntries(Object.entries(input ?? {}).filter(([key, value]) => fields.includes(key) && value !== null));

// The same tools, described for the LLM (name, description, JSON Schema for the inputs)
const TOOL_DEFINITIONS = [
  {
    name: 'searchBooks',
    description: 'Search the book catalog (Open Library). Give at least one of q, author or subject. '
      + 'Returns books with workId, title, authors, firstPublishYear, pageCount and subjects. '
      + 'Only books returned by this tool or getBookDetails can be recommended.',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Keywords or a title, e.g. "epic fantasy"' },
        author: { type: 'string', description: 'Author name, e.g. "Ursula K. Le Guin"' },
        subject: { type: 'string', description: 'Subject, e.g. "fantasy" or "space opera"' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'How many results (default 8)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'getBookDetails',
    description: 'Get one book by its Open Library work ID, e.g. to check its page count or subjects.',
    parameters: {
      type: 'object',
      properties: { workId: { type: 'string', description: 'Open Library work ID, e.g. OL27448W' } },
      required: ['workId'],
      additionalProperties: false,
    },
  },
  {
    name: 'getReadingHistory',
    description: "Filter the user's own reading history, e.g. only books rated 4 or higher, or one subject.",
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['wantToRead', 'reading', 'read'] },
        minRating: { type: 'integer', minimum: 1, maximum: 5 },
        subject: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
];

// What a tool call returned, for the step log
function describe(result) {
  if (!result.ok) return `error: ${result.error}`;
  const value = result.result;
  if (Array.isArray(value)) return `${value.length} books`;
  if (value?.entries) return `${value.entries.length} history entries`;
  return value?.workId ? `found ${value.workId}` : 'ok';
}

// log: the request's step logger (chains/stepLog.js)
function createTools(userId, auth, log = () => {}) {
  let calls = 0;
  const toolsUsed = new Set();
  const seenWorkIds = new Set();   // every work ID a tool returned: the only IDs that can become candidates

  const errorMessage = (body, fallback) =>
    [body?.error, ...(body?.details ?? [])].filter(Boolean).join('; ') || fallback;

  // Shared bookkeeping for every tool call: the limit, toolsUsed and the step log
  async function run(name, input, fn) {
    const args = log.args ? log.args(input) : '';
    if (calls >= config.maxToolCalls) {
      log(`tool ${name} ${args} -> refused: limit of ${config.maxToolCalls} reached`);
      return { ok: false, error: `Tool call limit reached (${config.maxToolCalls} per request)` };
    }
    calls += 1;
    toolsUsed.add(name);
    const result = await fn();
    log(`tool ${name} ${args} -> ${describe(result)}`);
    return result;
  }

  const tools = {
    async getReadingHistory(input = {}) {
      return run('getReadingHistory', pick(input, HISTORY_FIELDS), async () => {
        const { status, body } = await services.getReadingHistory(userId, pick(input, HISTORY_FIELDS), auth);
        if (status !== 200) return { ok: false, error: errorMessage(body, `History returned ${status}`) };
        return { ok: true, result: body };
      });
    },

    async searchBooks(input = {}) {
      return run('searchBooks', pick(input, SEARCH_FIELDS), async () => {
        const params = { limit: 8, ...pick(input, SEARCH_FIELDS) };
        const { status, body } = await services.searchBooks(params, auth);
        if (status !== 200) return { ok: false, error: errorMessage(body, `Search returned ${status}`) };
        // When Open Library is down the Catalog falls back to Google Books, and results it can't
        // match to a work ID come back with workId: null. They can't be verified, saved or shelved,
        // so the LLM never sees them (and doesn't spend tool calls looking them up).
        const books = body.results.filter((book) => WORK_ID.test(String(book.workId)));
        if (books.length < body.results.length) {
          console.log(`searchBooks: skipped ${body.results.length - books.length} result(s) without a work ID`);
        }
        books.forEach((book) => seenWorkIds.add(book.workId));
        return { ok: true, result: books };
      });
    },

    async getBookDetails(input = {}) {
      return run('getBookDetails', { workId: input.workId }, async () => {
        if (!WORK_ID.test(String(input.workId))) {
          return { ok: false, error: 'workId must be an Open Library work ID such as OL27448W' };
        }
        const { status, body } = await services.getBookDetails(input.workId, auth);
        if (status !== 200) return { ok: false, error: errorMessage(body, `Book details returned ${status}`) };
        seenWorkIds.add(body.workId);
        return { ok: true, result: body };
      });
    },
  };

  return {
    tools,
    toolsUsed,
    seenWorkIds,
    markUsed: (name) => toolsUsed.add(name),   // for calls our own code makes (verification)
  };
}

module.exports = { createTools, TOOL_DEFINITIONS };
