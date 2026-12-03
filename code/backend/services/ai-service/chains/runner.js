// Shared by the AI chains (the concierge and My Reading Year).
const config = require('../config');
const { ApiError } = require('../helpers/errors');
const { ProviderUnavailableError } = require('../llm/errors');
const { reportAiUsage } = require('../clients/metrics');

// One chain request's mode and token usage, shared by its runner and its metrics event
const newState = (llm) => ({ mode: llm.mode, usage: { calls: 0, promptTokens: 0, completionTokens: 0 } });

// Runs one LLM step, switching to the mock client for the rest of the request if the provider
// is down, slow or rate-limited (the response then says mode: "fallback")
function createRunner(llm, mock, state = newState(llm)) {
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

// Runs a whole chain with the time limit, then reports one AI usage event to Metrics
// (contracts section 7), whether it answered or failed. work(state) runs the chain and passes
// state to createRunner, so the event has its tokens. An answer from a cache or a saved result
// is reported too, with 0 tokens. mock is true when the answer came from the mock client (mock
// mode, or a fallback after the provider failed); model is null in mock mode.
async function runChain(chain, llm, timeoutMessage, work) {
  const state = newState(llm);
  const started = Date.now();
  let ok = false;
  try {
    const answer = await withTimeout(work(state), timeoutMessage);
    ok = true;
    return answer;
  } finally {
    reportAiUsage({
      chain,
      model: llm.mode === 'mock' ? null : config.model,
      mock: state.mode !== 'live',
      ok,
      durationMs: Date.now() - started,
      promptTokens: state.usage.promptTokens,
      completionTokens: state.usage.completionTokens,
    });
  }
}

module.exports = { createRunner, runChain };
