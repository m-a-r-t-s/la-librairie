// Chooses the LLM client for the configured mode:
//   mock (AI_MOCK=true or no LLM_API_KEY) -> MockLLMClient, scripted answers, no provider calls
//   live                                   -> the provider in LLM_PROVIDER (Groq)
const config = require('../config');
const { MockLLMClient } = require('./mockLLMClient');
const { GroqLLMClient } = require('./groqClient');

function createLLMClient() {
  if (config.mode === 'mock') return new MockLLMClient();
  if (config.provider === 'groq') return new GroqLLMClient({ apiKey: config.apiKey, model: config.model });
  throw new Error(`LLM_PROVIDER "${config.provider}" is not supported. Use groq, or set AI_MOCK=true.`);
}

module.exports = { createLLMClient };
