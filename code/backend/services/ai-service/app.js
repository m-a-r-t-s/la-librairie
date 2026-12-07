// La LibrAIrie AI service: runs the AI chains and is the only service that holds the LLM key.
// It reads data only through the Monolith and Catalog APIs (see clients/services.js), always
// with the signed-in user's own token (docs/contracts.md, sections 2 and 6).
const express = require('express');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const { createLLMClient } = require('./llm');
const { MockLLMClient } = require('./llm/mockLLMClient');
const { runConcierge } = require('./chains/concierge');
const { runReadingYear } = require('./chains/readingYear');
const { requireAuth } = require('./helpers/jwtAuth');
const { asyncHandler, notFound, errorHandler } = require('./helpers/errors');
const { parseConciergeBody, parseReadingYearBody } = require('./helpers/validation');

const llm = createLLMClient();
const mock = llm.mode === 'mock' ? llm : new MockLLMClient();   // the fallback when the provider fails
const app = express();

app.use(express.json());

// Health check: service status and which LLM mode is active
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'ai', mode: llm.mode, ...(llm.mode === 'live' && { model: config.model }) });
});

// API documentation generated from the OpenAPI contract
const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));

// AI Reading Concierge (tool-calling chain). The user comes from the token, never from the request.
app.post('/api/ai/concierge', requireAuth(), asyncHandler(async (req, res) => {
  const request = parseConciergeBody(req.body);
  const user = { userId: req.user.id, auth: req.get('Authorization') };
  const answer = await runConcierge(llm, mock, user, request);
  // 201 when this request saved picks as recommendations; 200 for everything else
  // (a follow-up question, no matches, a cached answer, or picks that could not be saved)
  res.status(answer.saved && !answer.cached ? 201 : 200).json(answer);
}));

// My Reading Year (fixed chain, one LLM call). The user comes from the token.
app.post('/api/ai/reading-year', requireAuth(), asyncHandler(async (req, res) => {
  const year = parseReadingYearBody(req.body);
  const user = { userId: req.user.id, auth: req.get('Authorization') };
  res.json(await runReadingYear(llm, mock, user, year));
}));

app.use(notFound);
app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`La LibrAIrie AI service listening on port ${config.port} (${llm.mode} mode`
    + `${llm.mode === 'live' ? `, ${config.provider} ${config.model}` : ''})`);
  console.log(`Monolith: ${config.monolithUrl}, Catalog: ${config.catalogUrl}, `
    + `Recommendation: ${config.recommendationUrl}, Reading Stats: ${config.readingStatsUrl}`);
});
