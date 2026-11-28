// La LibrAIrie Recommendation service: stores the AI concierge's picks and the user's decisions
// (docs/contracts.md, section 6). It owns the recommendations table in the shared database.
// Accepting a pick adds the book to a shelf through the monolith, with the user's own token.
const express = require('express');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const db = require('./db/pool');
const { notFound, errorHandler } = require('./helpers/errorHandler');

const app = express();

app.use(express.json());

// Health check: the service is up and can reach the database
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', service: 'recommendation', database: 'connected' });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({ status: 'error', service: 'recommendation', database: 'unreachable' });
  }
});

// API documentation generated from the OpenAPI contract
const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));

app.use('/api/recommendations', require('./routes/recommendations'));
app.use('/internal', require('./routes/internal'));

app.use(notFound);
app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`La LibrAIrie Recommendation service listening on port ${config.port}`);
  console.log(`Monolith: ${config.monolithUrl}, Catalog: ${config.catalogUrl}`);
});
