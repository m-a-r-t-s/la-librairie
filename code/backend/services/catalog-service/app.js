// La LibrAIrie Catalog service: book search and details from Open Library, normalized and
// cached in the books table. It is the only service that writes to that table
// (docs/contracts.md, section 5); the monolith only reads it.
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const db = require('./db/pool');
const { notFound, errorHandler } = require('./helpers/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Health check: the service is up and can reach the database
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', service: 'catalog', database: 'connected' });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({ status: 'error', service: 'catalog', database: 'unreachable' });
  }
});

// API documentation generated from the OpenAPI contract
const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));

app.use('/api/books', require('./routes/catalog'));

app.use(notFound);
app.use(errorHandler);

app.listen(PORT, () => console.log(`La LibrAIrie Catalog service listening on port ${PORT}`));
