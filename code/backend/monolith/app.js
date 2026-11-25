require('dotenv').config();
const express = require('express');
const cors = require('cors');
const db = require('./db/pool');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const { notFound, errorHandler } = require('./helpers/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(cors());

// Health check
// Confirms the server and database are both working
app.get('/api/health', async (req, res, next) => {
  try {
    const result = await db.query('SELECT NOW() AS time');
    res.json({ status: 'ok', database: 'connected', time: result.rows[0].time });
  } catch (err) {
    next(err);
  }
});

// API documentation generated from the OpenAPI contract
const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));

// Module routes
// Add each route as it is built
app.use('/api/auth', require('./routes/auth'));
// /api/books moved to the Catalog service (code/backend/services/catalog-service)
app.use('/api', require('./routes/bookshelf'));
app.use('/api', require('./routes/history'));
app.use('/api/admin', require('./routes/admin'));

// Landing page: points visitors to the docs and health check
app.get('/', (req, res) => {
  res.json({ name: 'La LibrAIrie API', docs: '/api-docs', health: '/api/health' });
});

// Error handling
app.use(notFound);
app.use(errorHandler);

app.listen(PORT, () => console.log(`La LibrAIrie API listening on port ${PORT}`));