// AI service configuration, read once from environment variables
require('dotenv').config();

const trimSlash = (url) => url.replace(/\/+$/, '');

const monolithUrl = trimSlash(process.env.MONOLITH_URL || 'http://localhost:3000');
const apiKey = process.env.LLM_API_KEY || '';

// Mock mode when asked for explicitly (AI_MOCK=true), or when there is no API key to call the LLM with
const mode = process.env.AI_MOCK === 'true' || !apiKey ? 'mock' : 'live';

module.exports = {
  port: Number(process.env.PORT) || 3000,           // every service listens on 3000 (contracts, section 1)
  monolithUrl,
  catalogUrl: trimSlash(process.env.CATALOG_URL || monolithUrl),
  // Saves the concierge's picks, and knows which books the user rejected
  recommendationUrl: trimSlash(process.env.RECOMMENDATION_URL || 'http://localhost:3003'),
  // My Reading Year: the user's yearly stats, and where the result is saved (a cache)
  readingStatsUrl: trimSlash(process.env.READING_STATS_URL || 'http://localhost:3004'),
  // AI usage events for the admin dashboard (contracts, section 7); METRICS_ENABLED=false turns them off
  metricsUrl: trimSlash(process.env.METRICS_URL || 'http://localhost:3005'),
  metricsEnabled: process.env.METRICS_ENABLED !== 'false',
  mode,
  provider: process.env.LLM_PROVIDER || 'groq',
  // A Groq production model that supports tool calling and strict JSON-schema output
  model: process.env.LLM_MODEL || 'openai/gpt-oss-120b',
  // The provider's API address. Point it somewhere unreachable to demo the fallback to mock mode.
  llmBaseUrl: trimSlash(process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1'),
  apiKey,
  upstreamTimeoutMs: 8000,     // per call to another service; above the Catalog's own 5 s Open Library timeout
  llmTimeoutMs: 15000,         // per LLM call; a slow provider falls back to the mock client
  requestTimeoutMs: 30000,     // whole concierge request (Phase II design: 30 seconds)
  maxToolCalls: 5,             // tool calls per concierge request (Phase II design)
  // How long a concierge answer is reused for the same user, request and shelves (0 turns it off)
  conciergeCacheTtlMs: process.env.CONCIERGE_CACHE_TTL_MS !== undefined
    ? Number(process.env.CONCIERGE_CACHE_TTL_MS) || 0
    : 10 * 60 * 1000,
  maxPicks: 5,
  notNowDays: 14,              // a book rejected as "not now" is not suggested again for this long
};
