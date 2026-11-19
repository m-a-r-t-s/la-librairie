// The read-only tools the LLM may call during the concierge's search loop (Phase II, Section 7.2).
// Each call goes through our own APIs. A tool never throws for a bad call: it returns
// { ok: false, error } so the LLM can correct itself, which is how a live tool loop reports errors.
const config = require('../config');
const services = require('../clients/services');
const { WORK_ID } = require('../schemas/concierge');

const SEARCH_FIELDS = ['q', 'author', 'subject', 'limit'];

function createTools(userId) {
  let calls = 0;
  const toolsUsed = new Set();
  const seenWorkIds = new Set();   // every work ID a tool returned: the only IDs that can become candidates

  const errorMessage = (body, fallback) =>
    [body?.error, ...(body?.details ?? [])].filter(Boolean).join('; ') || fallback;

  // Shared bookkeeping for every tool call
  async function run(name, fn) {
    if (calls >= config.maxToolCalls) {
      return { ok: false, error: `Tool call limit reached (${config.maxToolCalls} per request)` };
    }
    calls += 1;
    toolsUsed.add(name);
    return fn();
  }

  const tools = {
    async getReadingHistory(input = {}) {
      return run('getReadingHistory', async () => {
        const { status, body } = await services.getReadingHistory(userId, input);
        if (status !== 200) return { ok: false, error: errorMessage(body, `History returned ${status}`) };
        return { ok: true, result: body };
      });
    },

    async searchBooks(input = {}) {
      return run('searchBooks', async () => {
        const params = Object.fromEntries(Object.entries(input).filter(([key]) => SEARCH_FIELDS.includes(key)));
        const { status, body } = await services.searchBooks(params);
        if (status !== 200) return { ok: false, error: errorMessage(body, `Search returned ${status}`) };
        body.results.forEach((book) => seenWorkIds.add(book.workId));
        return { ok: true, result: body.results };
      });
    },

    async getBookDetails(input = {}) {
      return run('getBookDetails', async () => {
        if (!WORK_ID.test(String(input.workId))) {
          return { ok: false, error: 'workId must be an Open Library work ID such as OL27448W' };
        }
        const { status, body } = await services.getBookDetails(input.workId);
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

module.exports = { createTools };
