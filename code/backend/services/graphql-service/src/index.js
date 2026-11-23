//
// La LibrAIrie - graphql-service
// index.js - starts the GraphQL server (GraphQL Yoga, as in Activity 7A)
//
//   POST /graphql   queries and mutations (GraphiQL in a browser: GET /graphql)
//   GET  /health    200 when the server is up (Yoga's built-in health check)
//
// Each request gets its own context:
//   user     - from the JWT in "Authorization: Bearer <token>" (null without a token)
//   auth     - that header, forwarded unchanged to the monolith
//   loaders  - fresh DataLoaders (loaders.js), so caching never leaks between users
//
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createSchema, createYoga } from 'graphql-yoga';
import { resolvers } from './resolvers.js';
import { createLoaders } from './loaders.js';
import { depthLimit } from './depthLimit.js';

// The shared JWT helper (copied unchanged from the monolith; .cjs because this package uses ES modules)
const { verifyToken } = createRequire(import.meta.url)('./jwtAuth.cjs');

const typeDefs = readFileSync(new URL('./schema.graphql', import.meta.url), 'utf8');
const PORT = Number(process.env.PORT) || 4000;
const MAX_DEPTH = Number(process.env.GRAPHQL_MAX_DEPTH) || 6;

/** Reads the token. A missing token is allowed (for the public book query); a bad one is remembered. */
function authenticate(request) {
  const auth = request.headers.get('authorization');
  if (!auth) return { user: null, auth: null };
  const [scheme, token] = auth.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return { user: null, auth: null, authError: 'Send the token as "Authorization: Bearer <token>"' };
  }
  try {
    return { user: verifyToken(token), auth };
  } catch (err) {
    const authError = err.name === 'TokenExpiredError' ? 'Token has expired; please log in again' : 'Invalid token';
    return { user: null, auth: null, authError };
  }
}

const yoga = createYoga({
  schema: createSchema({ typeDefs, resolvers }),
  context: ({ request }) => {
    const { user, auth, authError } = authenticate(request);
    return { user, auth, authError, loaders: createLoaders(auth) };
  },
  plugins: [
    // Reject over-deep queries during validation, before any resolver runs
    { onValidate: ({ addValidationRule }) => addValidationRule(depthLimit(MAX_DEPTH)) },
  ],
});

createServer(yoga).listen(PORT, () => {
  console.log(`graphql-service running at http://localhost:${PORT}/graphql (max depth ${MAX_DEPTH})`);
});
