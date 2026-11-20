// Chooses the LLM client for the configured mode.
// Live mode (tool calling through the provider in LLM_PROVIDER, Groq by default) is the next step;
// until it exists, the service refuses to start in live mode instead of silently falling back to mock answers.
const config = require('../config');
const { MockLLMClient } = require('./mockLLMClient');

function createLLMClient() {
  if (config.mode === 'mock') return new MockLLMClient();
  throw new Error(
    `Live mode (${config.provider}) is not implemented yet. Set AI_MOCK=true (or leave LLM_API_KEY empty).`
  );
}

module.exports = { createLLMClient };
