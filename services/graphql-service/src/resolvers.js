//
// resolvers.js - answers each field of schema.graphql
//
// Prototype scope (Weekly Report 2):
//   - myShelves, shelf, me: built from the monolith's reading history
//   - Book fields: fetched from the Catalog, so one GraphQL query combines two services
// Still need TO DO in Phase III: JWT (the user comes from the token instead of DEMO_USER_ID),
// the shelf endpoints (so empty shelves appear too), mutations, DataLoader, depth limit.
//
import { GraphQLError } from 'graphql';
import { getHistory, getBook } from './restClient.js';

// Until JWT is added, every request acts as the seeded demo user.
const DEMO_USER_ID = process.env.DEMO_USER_ID || '1';

// REST uses wantToRead / reading / read; GraphQL enums are upper case.
const STATUS_TO_ENUM = { wantToRead: 'WANT_TO_READ', reading: 'READING', read: 'READ' };

/**
 * Builds a user's shelves from the history endpoint by grouping its entries by shelf.
 * (Only shelves with at least one book appear until GET /api/users/{id}/shelves exists.)
 */
async function loadShelves(userId) {
  const history = await getHistory(userId);
  if (!history) {
    throw new GraphQLError(`No user with ID ${userId}`, { extensions: { code: 'NOT_FOUND' } });
  }
  const shelves = new Map();
  for (const entry of history.entries) {
    if (!shelves.has(entry.shelfId)) {
      shelves.set(entry.shelfId, { id: String(entry.shelfId), name: entry.shelfName, entries: [] });
    }
    shelves.get(entry.shelfId).entries.push(entry);
  }
  return [...shelves.values()];
}

const notYetImplemented = () => {
  throw new GraphQLError('Not implemented yet (planned for Phase III)', {
    extensions: { code: 'NOT_IMPLEMENTED' },
  });
};

export const resolvers = {
  Query: {
    me: () => ({ id: DEMO_USER_ID, username: 'reader1' }),
    myShelves: () => loadShelves(DEMO_USER_ID),
    shelf: async (_parent, { id }) =>
      (await loadShelves(DEMO_USER_ID)).find((shelf) => shelf.id === id) ?? null,
    book: (_parent, { workId }) => getBook(workId),
  },

  User: {
    shelves: (user) => loadShelves(user.id),
  },

  Shelf: {
    entryCount: (shelf) => shelf.entries.length,
    entries: (shelf, { status, minRating, first, after }) => {
      let list = shelf.entries.map((entry) => ({ ...entry, shelf }));
      if (status) list = list.filter((entry) => STATUS_TO_ENUM[entry.status] === status);
      if (minRating) list = list.filter((entry) => entry.rating !== null && entry.rating >= minRating);
      if (after) list = list.slice(list.findIndex((entry) => String(entry.id) === after) + 1);
      return list.slice(0, first);
    },
  },

  ShelfEntry: {
    id: (entry) => String(entry.id),
    status: (entry) => STATUS_TO_ENUM[entry.status],
    // The second source: book details come from the Catalog, not from the history row.
    book: async (entry) => {
      const book = await getBook(entry.workId);
      if (!book) {
        throw new GraphQLError(`Book ${entry.workId} not found`, { extensions: { code: 'NOT_FOUND' } });
      }
      return book;
    },
  },

  Mutation: {
    createShelf: notYetImplemented,
    addToShelf: notYetImplemented,
    updateShelfEntry: notYetImplemented,
    removeFromShelf: notYetImplemented,
  },
};