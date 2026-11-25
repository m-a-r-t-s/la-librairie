// Recommendation service configuration, read once from environment variables
require('dotenv').config();

const trimSlash = (url) => url.replace(/\/+$/, '');
const monolithUrl = trimSlash(process.env.MONOLITH_URL || 'http://localhost:3000');

module.exports = {
  port: Number(process.env.PORT) || 3000,           // every service listens on 3000 (contracts, section 1)
  monolithUrl,                                      // accepting a pick adds the book to a shelf there
  catalogUrl: trimSlash(process.env.CATALOG_URL || 'http://localhost:3002'),   // book details
  upstreamTimeoutMs: 8000,                          // per call; above the Catalog's own worst case (~6 s)
};
