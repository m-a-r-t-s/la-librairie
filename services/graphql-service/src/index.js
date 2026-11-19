//
// La LibrAIrie - graphql-service (Phase III prototype)
// index.js - starts the GraphQL server (GraphQL Yoga, as in Activity 7A)
//
// GraphiQL (in a browser): http://localhost:4000/graphql
//
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createSchema, createYoga } from 'graphql-yoga';
import { resolvers } from './resolvers.js';

const typeDefs = readFileSync(new URL('./schema.graphql', import.meta.url), 'utf8');

const yoga = createYoga({
  schema: createSchema({ typeDefs, resolvers }),
});

const PORT = process.env.PORT || 4000;

createServer(yoga).listen(PORT, () => {
  console.log(`graphql-service running at http://localhost:${PORT}/graphql`);
});