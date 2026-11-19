// Chooses the LLM client for the configured mode.
// Live mode (Claude tool calling through the Anthropic API) is the next step; until it exists,
// the service refuses to start in live mode instead of silently falling back to mock answers.
const config = require('../config');
const { MockLLMClient } = require('./mockLLMClient');

function createLLMClient() {
  if (config.mode === 'mock') return new MockLLMClient();
  throw new Error('Live mode is not implemented yet. Set AI_MODE=mock (or leave ANTHROPIC_API_KEY empty).');
}

module.exports = { createLLMClient };
