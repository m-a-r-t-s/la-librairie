const { ApiError } = require('./errors');

const notFound = (req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.originalUrl} not found` });
};

// Converts errors into JSON responses with format: { error, details? }
const errorHandler = (err, req, res, next) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON in request body' });
  }
  // PostgreSQL error codes
  switch (err.code) {
    // Raw database messages are never sent to clients (they name internal tables and columns)
    case '23505': return res.status(409).json({ error: 'Duplicate record' });                 // unique violation
    case '23503': return res.status(400).json({ error: 'Referenced record does not exist' });  // foreign key
    case '23514': return res.status(400).json({ error: 'Value out of allowed range' });       // CHECK (e.g. rating 1-5)
    case '23502': return res.status(400).json({ error: 'Missing required field' });           // NOT NULL
    case '22P02': return res.status(400).json({ error: 'Invalid value format' });                              // e.g. text where a number is expected
    default: break;
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
};

module.exports = { notFound, errorHandler };