const { Pool } = require('pg');

// Connection pool
// Shared by entire app
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL error:', err.message);
});

// Use db.query(sql, params) everywhere
// Params keeps queries parameterized ($1, $2, ...)
module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};