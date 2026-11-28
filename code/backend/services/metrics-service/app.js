// La LibrAIrie Metrics service: request and AI usage metrics for the admin dashboard
// (docs/contracts.md, section 7). Owner: Faiz
//
//   POST /internal/metrics/requests   the gateway, after each response    (never routed by the gateway)
//   POST /internal/metrics/ai         the AI service, after each chain     (never routed by the gateway)
//   GET  /api/metrics/summary         totals for a window                  (admin token)
//   GET  /api/metrics/timeseries      values per time bucket, for charts   (admin token)
//   GET  /health
//
// Everything is kept in memory (store.js): no database, and senders never wait for us,
// so this service being down never breaks a request anywhere else.
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const { createStore } = require('./store');
const { summary, timeseries } = require('./aggregate');
const { requireAuth } = require('./helpers/jwtAuth');
const { asyncHandler, notFound, errorHandler } = require('./helpers/errors');
const v = require('./helpers/validation');

function createApp(store = createStore()) {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'metrics', events: store.counts() });
  });

  const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));

  // ---------- ingestion (service to service, by name) ----------
  app.post('/internal/metrics/requests', (req, res) => {
    store.addRequest(v.parseRequestEvent(req.body, store.now()));
    res.status(202).json({ status: 'accepted' });
  });

  app.post('/internal/metrics/ai', (req, res) => {
    store.addAi(v.parseAiEvent(req.body, store.now()));
    res.status(202).json({ status: 'accepted' });
  });

  // ---------- dashboard reads (admins only) ----------
  app.get('/api/metrics/summary', requireAuth('admin'), asyncHandler(async (req, res) => {
    const { windowMs } = v.parseSummaryQuery(req.query);
    res.json(summary(store, windowMs, v.label(windowMs)));
  }));

  app.get('/api/metrics/timeseries', requireAuth('admin'), asyncHandler(async (req, res) => {
    const { windowMs, bucketMs } = v.parseTimeseriesQuery(req.query);
    res.json(timeseries(store, windowMs, bucketMs, { window: v.label(windowMs), bucket: v.label(bucketMs) }));
  }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp().listen(PORT, () => console.log(`La LibrAIrie Metrics service listening on port ${PORT}`));
}

module.exports = { createApp };
