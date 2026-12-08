// Loads agent/.env before any other module reads process.env (same pattern as the MCP server).
// It must be the first import in agent.js: imports run before the importing file's own code.
import { fileURLToPath } from 'node:url';

try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch (err) {
  if (err.code !== 'ENOENT') throw err; // no .env file: use the defaults
}
