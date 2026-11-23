//
// loaders.js - DataLoaders, created fresh for every GraphQL request
//
// Without them, a My Shelves page with 20 books would call the Catalog 20 times, and a
// book on two shelves twice. DataLoader collects every book requested while one query
// runs, asks the Catalog once for all of them (getBooks), and caches each result for
// the rest of that request. Nothing is shared between requests or users.
//
import DataLoader from 'dataloader';
import * as rest from './restClient.js';

export function createLoaders(auth) {
  return {
    // workId -> Book (or null)
    book: new DataLoader((workIds) => rest.getBooks(workIds), { maxBatchSize: 50 }),

    // shelfId -> shelf with its entries (GET /api/shelves/{id}), with the user's token
    shelf: new DataLoader((ids) => Promise.all(ids.map((id) => rest.getShelf(auth, id).catch((err) => err)))),
  };
}
