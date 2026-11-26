// La LibrAIrie Reading Stats service: per-user reading statistics (docs/contracts.md, section 6).
// Owner: Faiz
//
//   GET /api/stats/me?year=2026                 my statistics for the year
//   GET /api/stats/me/reading-year?year=2026    my saved My Reading Year (404 if none yet)
//   PUT /api/stats/me/reading-year?year=2026    save it (called by the AI service with my token)
//   GET /health
//
// The user always comes from the token, so nobody can read someone else's stats. The numbers
// are computed from the monolith's reading history on every request (no database of its own).
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const { getReadHistory } = require('./monolithClient');
const { computeStats } = require('./stats');
const { createReadingYearStore } = require('./readingYearStore');
const { requireAuth } = require('./helpers/jwtAuth');
const { asyncHandler, ApiError, notFound, errorHandler } = require('./helpers/errors');
const { parseYearQuery, parseReadingYearBody } = require('./helpers/validation');

function createApp({ readHistory = getReadHistory, readingYears = createReadingYearStore() } = {}) {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'reading-stats', savedReadingYears: readingYears.size() });
  });

  const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));

  app.get('/api/stats/me', requireAuth(), asyncHandler(async (req, res) => {
    const year = parseYearQuery(req.query);
    const entries = await readHistory(req.user.id, req.get('Authorization'));
    res.json(computeStats(entries, year));
  }));

  app.get('/api/stats/me/reading-year', requireAuth(), (req, res) => {
    const year = parseYearQuery(req.query);
    const saved = readingYears.get(req.user.id, year);
    if (!saved) throw new ApiError(404, `No saved My Reading Year for ${year} yet`);
    res.json(saved);
  });

  app.put('/api/stats/me/reading-year', requireAuth(), (req, res) => {
    const year = parseYearQuery(req.query);
    const result = parseReadingYearBody(req.body, year);
    res.json(readingYears.put(req.user.id, year, result));
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp().listen(PORT, () => console.log(`La LibrAIrie Reading Stats service listening on port ${PORT}`));
}

module.exports = { createApp };
