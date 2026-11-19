// La LibrAIrie AI service: runs the AI chains and is the only service that holds the LLM key.
// It reads data only through the Monolith and Catalog APIs (see clients/services.js).
const express = require('express');
const config = require('./config');
const { createLLMClient } = require('./llm');
const { runConcierge } = require('./chains/concierge');
const { asyncHandler, notFound, errorHandler } = require('./helpers/errors');
const { parseId, parseConciergeBody } = require('./helpers/validation');

const llm = createLLMClient();
const app = express();

app.use(express.json());

// Health check: service status and which LLM mode is active
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'ai', mode: llm.mode });
});

// AI Reading Concierge (tool-calling chain)
app.post('/api/users/:userId/recommendations', asyncHandler(async (req, res) => {
  const request = parseConciergeBody(req.body);
  const userId = parseId(req.params.userId, 'userId');
  res.json(await runConcierge(llm, userId, request));
}));

app.use(notFound);
app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`La LibrAIrie AI service listening on port ${config.port} (${llm.mode} mode)`);
  console.log(`Monolith: ${config.monolithUrl}, Catalog: ${config.catalogUrl}`);
});
