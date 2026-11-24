//
// resolvers.js - answers each field of schema.graphql
//
// Who is asking: context.user comes from the JWT (index.js). Every request about
// shelves forwards the user's token to the monolith, which only returns that user's
// own shelves (another user's shelf is 404 -> null / NOT_FOUND).
//
// Composition: shelves and entries come from the monolith, book details from the
// Catalog through a per-request DataLoader (one batch per query instead of one call per book).
//
// Roles: every mutation names the roles that may run it (requireRole). Shelf mutations need
// USER or ADMIN; moderation (allShelves, moderateShelf) needs ADMIN. The monolith checks again.
//
import { GraphQLError } from 'graphql';
import * as rest from './restClient.js';

// REST uses wantToRead / reading / read; GraphQL enums are upper case.
const STATUS_TO_ENUM = { wantToRead: 'WANT_TO_READ', reading: 'READING', read: 'READ' };
const ENUM_TO_STATUS = Object.fromEntries(Object.entries(STATUS_TO_ENUM).map(([rest, gql]) => [gql, rest]));

/** Throws UNAUTHENTICATED unless the request had a valid token. */
function requireUser(context) {
  if (!context.user) {
    throw new GraphQLError(context.authError ?? 'Sign in first: send "Authorization: Bearer <token>"', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  return context.user;
}

/** Throws FORBIDDEN unless the signed-in user has one of the given roles ('user', 'admin'). */
function requireRole(context, ...roles) {
  const user = requireUser(context);
  if (!roles.includes(user.role)) {
    throw new GraphQLError(`This needs the ${roles.map((r) => r.toUpperCase()).join(' or ')} role`, {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  return user;
}

/** Roles that may change their own shelves. */
const SHELF_WRITERS = ['user', 'admin'];

/** A shelf from GET /api/shelves/{id}, or null if it does not exist / is not the user's. */
async function loadShelf(context, id) {
  try {
    return await context.loaders.shelf.load(String(id));
  } catch (err) {
    if (err.extensions?.code === 'NOT_FOUND') return null;
    throw err;
  }
}

/** The REST body for add/update: only the fields that were given (null clears rating/notes). */
function entryChanges(input) {
  const body = {};
  if (input.status !== undefined && input.status !== null) body.status = ENUM_TO_STATUS[input.status];
  if (input.rating !== undefined) body.rating = input.rating;
  if (input.notes !== undefined) body.notes = input.notes;
  return body;
}

export const resolvers = {
  Query: {
    me: (_parent, _args, context) => {
      requireUser(context);
      return rest.getMe(context.auth);
    },
    myShelves: async (_parent, _args, context) => {
      requireUser(context);
      return (await rest.listShelves(context.auth)).shelves;
    },
    shelf: (_parent, { id }, context) => {
      requireUser(context);
      return loadShelf(context, id);
    },
    book: (_parent, { workId }, context) => context.loaders.book.load(workId),
    allShelves: async (_parent, { search, first }, context) => {
      requireRole(context, 'admin');
      if (first < 1 || first > 100) {
        throw new GraphQLError('first must be between 1 and 100', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      return (await rest.adminListShelves(context.auth, { search, first })).shelves;
    },
  },

  User: {
    role: (user) => user.role.toUpperCase(),
    shelves: async (_parent, _args, context) => (await rest.listShelves(context.auth)).shelves,
  },

  Shelf: {
    id: (shelf) => String(shelf.id),
    // The list endpoint has no entries; load the shelf's entries only when they are asked for.
    entries: async (shelf, { status, minRating, first, after }, context) => {
      const full = shelf.entries ? shelf : await loadShelf(context, shelf.id);
      let list = (full?.entries ?? []).map((entry) => ({ ...entry, shelf: full }));
      if (status) list = list.filter((entry) => STATUS_TO_ENUM[entry.status] === status);
      if (minRating) list = list.filter((entry) => entry.rating !== null && entry.rating >= minRating);
      if (after) {
        const index = list.findIndex((entry) => String(entry.id) === after);
        if (index === -1) throw new GraphQLError(`No entry with id ${after} in this list`, { extensions: { code: 'BAD_USER_INPUT' } });
        list = list.slice(index + 1);
      }
      if (first < 0 || first > 100) {
        throw new GraphQLError('first must be between 0 and 100', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      return list.slice(0, first);
    },
  },

  AdminShelf: {
    id: (shelf) => String(shelf.id),
  },

  ShelfEntry: {
    id: (entry) => String(entry.id),
    status: (entry) => STATUS_TO_ENUM[entry.status],
    shelf: async (entry, _args, context) => entry.shelf ?? loadShelf(context, entry.shelfId),
    // The second source: book details come from the Catalog, not from the monolith's row.
    book: async (entry, _args, context) => {
      const book = await context.loaders.book.load(entry.workId);
      if (!book) throw new GraphQLError(`Book ${entry.workId} not found in the Catalog`, { extensions: { code: 'NOT_FOUND' } });
      return book;
    },
  },

  Mutation: {
    createShelf: (_parent, { input }, context) => {
      requireRole(context, ...SHELF_WRITERS);
      return rest.createShelf(context.auth, input.name);
    },
    renameShelf: (_parent, { id, name }, context) => {
      requireRole(context, ...SHELF_WRITERS);
      return rest.renameShelf(context.auth, id, name);
    },
    deleteShelf: async (_parent, { id }, context) => {
      requireRole(context, ...SHELF_WRITERS);
      await rest.deleteShelf(context.auth, id);
      return true;
    },
    addToShelf: (_parent, { input }, context) => {
      requireRole(context, ...SHELF_WRITERS);
      return rest.addToShelf(context.auth, input.shelfId, { workId: input.workId, ...entryChanges(input) });
    },
    updateShelfEntry: (_parent, { input }, context) => {
      requireRole(context, ...SHELF_WRITERS);
      const changes = entryChanges(input);
      if (Object.keys(changes).length === 0) {
        throw new GraphQLError('Nothing to update: send status, rating and/or notes', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      return rest.updateEntry(context.auth, input.shelfId, input.workId, changes);
    },
    removeFromShelf: async (_parent, { shelfId, workId }, context) => {
      requireRole(context, ...SHELF_WRITERS);
      await rest.removeEntry(context.auth, shelfId, workId);
      return true;
    },
    moderateShelf: async (_parent, { input }, context) => {
      requireRole(context, 'admin');
      const { shelfId, action } = input;
      if (action === 'RENAME') {
        const name = input.newName?.trim();
        if (!name) throw new GraphQLError('newName is required to RENAME a shelf', { extensions: { code: 'BAD_USER_INPUT' } });
        return { action, shelfId, shelf: await rest.adminRenameShelf(context.auth, shelfId, name) };
      }
      await rest.adminDeleteShelf(context.auth, shelfId);
      return { action, shelfId, shelf: null };
    },
  },
};
