// AI service configuration, read once from environment variables
require('dotenv').config();

const trimSlash = (url) => url.replace(/\/+$/, '');

const monolithUrl = trimSlash(process.env.MONOLITH_URL || 'http://localhost:3000');
const apiKey = process.env.ANTHROPIC_API_KEY || '';

// Mock mode when asked for explicitly, or when there is no API key to call the LLM with
const mode = process.env.AI_MODE === 'mock' || !apiKey ? 'mock' : 'live';

module.exports = {
  port: Number(process.env.PORT) || 3001,
  monolithUrl,
  catalogUrl: trimSlash(process.env.CATALOG_URL || monolithUrl),
  mode,
  apiKey,
  upstreamTimeoutMs: 8000,     // per call to another service; above the Catalog's own 5 s Open Library timeout
  requestTimeoutMs: 30000,     // whole concierge request (Phase II design: 30 seconds)
  maxToolCalls: 5,             // tool calls per concierge request (Phase II design)
  maxPicks: 5,
};
