// The tools this MCP server offers. Each tool has two parts:
//   definition: what the model reads (name, description, JSON Schema for the arguments),
//               taken from the services' OpenAPI files
//   run:        what our code does when a client calls the tool (one REST call through the gateway)
//
// Owners add their own services' tools here (Faiz: reading stats; Jacob: recommendations).

import { callApi } from './http.js';

/** Turns an HTTP error into a short message that tells the model what happened and what to do next. */
export function describeError(res) {
  const message = typeof res.data === 'object' ? res.data?.error || '' : '';
  const details = Array.isArray(res.data?.details) ? ` (${res.data.details.join('; ')})` : '';
  switch (res.status) {
    case 0:
      return `Error: the API did not answer (${message}). Tell the user the library is unavailable right now.`;
    case 400:
      return `Error 400 (bad request): ${message}${details}. Fix the arguments and try again.`;
    case 401:
      return `Error 401 (not signed in): ${message}. This is a configuration problem; tell the user.`;
    case 404:
      return `Error 404 (not found): ${message}. Do not guess ids: use list_my_shelves for shelf ids and search_books for workIds.`;
    case 409:
      return `Error 409 (conflict): ${message}. The book is already on that shelf; do not add it again.`;
    case 429:
      return `Error 429 (rate limit): ${message}. Do not call this tool again now; answer with what you already have.`;
    default:
      return `Error ${res.status}: ${message || 'the API returned an error.'}`;
  }
}

// What the client gets back: the JSON on success, a readable error otherwise.
const toText = (res) => (res.ok ? JSON.stringify(res.data) : describeError(res));

// A recommendation repeats its book's catalog details; keep what the model needs
const slimRecommendation = (r) => ({
  id: r.id,
  workId: r.workId,
  title: r.book?.title ?? null,
  authors: r.book?.authors ?? [],
  explanation: r.explanation,
  request: r.request,
  status: r.status,
  ...(r.reason && { reason: r.reason }),
  createdAt: r.createdAt,
  ...(r.decidedAt && { decidedAt: r.decidedAt }),
});

// Accept/reject: the Recommendation service's 404 and 409 mean more than the shared messages say
function decisionText(res) {
  if (res.ok) return JSON.stringify(slimRecommendation(res.data));
  const message = res.data?.error || '';
  if (res.status === 404) {
    return `Error 404 (not found): ${message}. Do not guess ids: use list_my_recommendations for recommendation ids ` +
      'and list_my_shelves for shelf ids.';
  }
  if (res.status === 409) {
    return `Error 409 (conflict): ${message}. Either the recommendation was already accepted or rejected, or the book ` +
      'is already on that shelf (the recommendation then stays proposed). Tell the user; do not retry the same call.';
  }
  return describeError(res);
}

export const tools = [
  // ----- Catalog (Faiz's service): GET /api/books/search (operationId: searchBooks) -----
  {
    definition: {
      name: 'search_books',
      description:
        'Search the book catalog (Open Library) by title, keywords, author or subject. Returns books with their workId ' +
        '(for example "OL27482W"), title, authors and first publish year. Use it to find real workIds before adding a book ' +
        'to a shelf, and whenever the user asks about books that are not on their shelves.',
      parameters: {
        type: 'object',
        properties: {
          q: { type: 'string', description: 'Title or keywords, for example "the hobbit".' },
          author: { type: 'string', description: 'Author name, for example "Ursula K. Le Guin".' },
          subject: { type: 'string', description: 'Subject or genre, for example "mystery" or "fantasy".' },
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Maximum number of results (default 5).' },
        },
      },
    },
    run: async ({ q, author, subject, limit = 5 }) => {
      if (!q && !author && !subject) return 'Error: give at least one of q, author or subject.';
      const query = new URLSearchParams({ limit: String(limit) });
      if (q) query.set('q', q);
      if (author) query.set('author', author);
      if (subject) query.set('subject', subject);
      return toText(await callApi({ path: `/api/books/search?${query}`, tool: 'search_books', auth: false }));
    },
  },

  // ----- Monolith: GET /api/shelves (operationId: listShelves) -----
  {
    definition: {
      name: 'list_my_shelves',
      description:
        "List the signed-in user's shelves with their ids, names and number of books. " +
        'Use it first whenever the user talks about their shelves, and to find the shelf id before adding a book.',
      parameters: { type: 'object', properties: {} },
    },
    run: async () => toText(await callApi({ path: '/api/shelves', tool: 'list_my_shelves' })),
  },

  // ----- Monolith: GET /api/shelves/{shelfId} (operationId: getShelf) -----
  {
    definition: {
      name: 'get_shelf',
      description:
        "Get one of the user's shelves with every book on it: title, authors, reading status (wantToRead, reading, read), " +
        'rating and notes. Use it to see what the user has read or liked before suggesting books.',
      parameters: {
        type: 'object',
        properties: {
          shelfId: { type: 'integer', minimum: 1, description: 'The shelf id from list_my_shelves.' },
        },
        required: ['shelfId'],
      },
    },
    run: async ({ shelfId }) =>
      toText(await callApi({ path: `/api/shelves/${encodeURIComponent(shelfId)}`, tool: 'get_shelf' })),
  },

  // ----- Monolith: POST /api/shelves/{shelfId}/books (operationId: addBookToShelf) -----
  {
    definition: {
      name: 'add_book_to_shelf',
      description:
        "Add a book to one of the user's shelves. This changes the user's data: only use it when the user asked for it. " +
        'Needs a real shelf id (from list_my_shelves) and a real workId (from search_books).',
      parameters: {
        type: 'object',
        properties: {
          shelfId: { type: 'integer', minimum: 1, description: 'The shelf id from list_my_shelves.' },
          workId: { type: 'string', pattern: '^OL[0-9]+W$', description: 'The Open Library workId from search_books, for example "OL27482W".' },
          status: { type: 'string', enum: ['wantToRead', 'reading', 'read'], description: 'Reading status (default wantToRead).' },
        },
        required: ['shelfId', 'workId'],
      },
    },
    run: async ({ shelfId, workId, status = 'wantToRead' }) =>
      toText(await callApi({
        method: 'POST',
        path: `/api/shelves/${encodeURIComponent(shelfId)}/books`,
        body: { workId, status },
        tool: 'add_book_to_shelf',
      })),
  },

  // ----- Catalog (Faiz): GET /api/books/{workId} (operationId: getBook) -----
  {
    definition: {
      name: 'get_book_details',
      description:
        'Get one book from the catalog by its workId: title, authors, first publish year, page count, subjects, ' +
        'a description and a short summary of the author from Wikipedia. Use it when the user wants to know more about ' +
        'a book before reading or adding it. Needs a real workId (from search_books or get_shelf).',
      parameters: {
        type: 'object',
        properties: {
          workId: { type: 'string', pattern: '^OL[0-9]+W$', description: 'The Open Library workId, for example "OL27482W".' },
        },
        required: ['workId'],
      },
    },
    run: async ({ workId }) =>
      toText(await callApi({ path: `/api/books/${encodeURIComponent(workId)}`, tool: 'get_book_details', auth: false })),
  },

  // ----- Reading Stats (Faiz): GET /api/stats/me (operationId: getMyStats) -----
  {
    definition: {
      name: 'get_reading_stats',
      description:
        "Get the signed-in user's reading statistics for one year: books read, pages read, average rating, " +
        'their top subjects and a month-by-month count (always 12 months). A book counts in the year it was marked ' +
        'as read. Use it when the user asks how much they read, what they read most, or how one year compares ' +
        'with another (call it once per year).',
      parameters: {
        type: 'object',
        properties: {
          year: { type: 'integer', minimum: 2000, description: 'A year from 2000 to the current year (default: the current year).' },
        },
      },
    },
    run: async ({ year }) => {
      const query = year === undefined ? '' : `?year=${encodeURIComponent(year)}`;
      return toText(await callApi({ path: `/api/stats/me${query}`, tool: 'get_reading_stats' }));
    },
  },

  // ----- Recommendation (Jacob): GET /api/recommendations (operationId: listRecommendations) -----
  {
    definition: {
      name: 'list_my_recommendations',
      description:
        "List the book recommendations the AI Reading Concierge made for the signed-in user, newest first: the " +
        'recommendation id, the book (workId, title, authors), why it was picked, what the user had asked for, and ' +
        'its status (proposed = still waiting for a decision, accepted = added to a shelf, rejected). Use it when ' +
        'the user asks what was recommended to them, or to find a recommendation id.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['proposed', 'accepted', 'rejected'], description: 'Only recommendations with this status (default: all).' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum number of recommendations, newest first (default 10).' },
        },
      },
    },
    run: async ({ status, limit = 10 }) => {
      const query = status ? `?status=${encodeURIComponent(status)}` : '';
      const res = await callApi({ path: `/api/recommendations${query}`, tool: 'list_my_recommendations' });
      if (!res.ok) return describeError(res);
      const all = res.data.recommendations;
      const recommendations = all.slice(0, limit).map(slimRecommendation);
      return JSON.stringify({ total: all.length, shown: recommendations.length, recommendations });
    },
  },

  // ----- Recommendation (Jacob): PATCH /api/recommendations/{id} (operationId: decideRecommendation) -----
  {
    definition: {
      name: 'accept_recommendation',
      description:
        "Accept one of the AI concierge's recommendations: the book is added to one of the user's shelves (as " +
        "wantToRead) and the recommendation is marked accepted. This changes the user's data: only use it when the " +
        'user asked for it. Needs a proposed recommendation id (from list_my_recommendations) and a real shelf id ' +
        '(from list_my_shelves). If the book is already on that shelf, nothing changes and the recommendation stays proposed.',
      parameters: {
        type: 'object',
        properties: {
          recommendationId: { type: 'integer', minimum: 1, description: 'The recommendation id from list_my_recommendations.' },
          shelfId: { type: 'integer', minimum: 1, description: 'The shelf to add the book to, from list_my_shelves.' },
        },
        required: ['recommendationId', 'shelfId'],
      },
    },
    run: async ({ recommendationId, shelfId }) =>
      decisionText(await callApi({
        method: 'PATCH',
        path: `/api/recommendations/${encodeURIComponent(recommendationId)}`,
        body: { status: 'accepted', shelfId },
        tool: 'accept_recommendation',
      })),
  },

  // ----- Recommendation (Jacob): PATCH /api/recommendations/{id} (operationId: decideRecommendation) -----
  {
    definition: {
      name: 'reject_recommendation',
      description:
        "Reject one of the AI concierge's recommendations. This changes the user's data: only use it when the user " +
        'asked for it. notInterested means the concierge never suggests that book again; notNow means not for 14 ' +
        'days. Needs a proposed recommendation id (from list_my_recommendations).',
      parameters: {
        type: 'object',
        properties: {
          recommendationId: { type: 'integer', minimum: 1, description: 'The recommendation id from list_my_recommendations.' },
          reason: { type: 'string', enum: ['notInterested', 'notNow'], description: 'Why the user rejected it (default notInterested).' },
        },
        required: ['recommendationId'],
      },
    },
    run: async ({ recommendationId, reason = 'notInterested' }) =>
      decisionText(await callApi({
        method: 'PATCH',
        path: `/api/recommendations/${encodeURIComponent(recommendationId)}`,
        body: { status: 'rejected', reason },
        tool: 'reject_recommendation',
      })),
  },
];
