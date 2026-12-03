// Shared by the AI chains (the concierge and My Reading Year).
const config = require('../config');
const { ApiError } = require('../helpers/errors');
const { ProviderUnavailableError } = require('../llm/errors');

// Runs one LLM step, switching to the mock client for the rest of the request if the provider
// is down, slow or rate-limited (the response then says mode: "fallback")
function createRunner(llm, mock) {
  const state = { mode: llm.mode, usage: { calls: 0, promptTokens: 0, completionTokens: 0 } };
  async function call(method, input) {
    if (state.mode === 'fallback') return mock[method](input);
    try {
      return await llm[method]({ ...input, usage: state.usage });
    } catch (err) {
      if (err instanceof ApiError) throw err;            // e.g. a service it called through a tool is down
      if (!(err instanceof ProviderUnavailableError)) {
        console.error('LLM provider error:', err.message);
        throw new ApiError(502, 'The AI provider returned an error. Please try again.');
      }
      console.warn(`LLM provider unavailable (${err.message}); finishing this request with the mock client`);
      state.mode = 'fallback';
      return mock[method](input);
    }
  }
  return { call, state };
}

// Whole-request time limit (30 seconds in the Phase II design): a 503 with the given message
async function withTimeout(promise, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(503, message)), config.requestTimeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { createRunner, withTimeout };
