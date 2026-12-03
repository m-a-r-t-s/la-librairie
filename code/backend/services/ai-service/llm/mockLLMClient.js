// MockLLMClient: stands in for the LLM when the service runs in mock mode (Weekly Report 2, C.3).
// It has the same interface as the live client, so every other step of the chain
// (history, Catalog search, verification) runs for real. Its output is scripted and repeatable.
//
// Interface (shared with the live client):
//   findCandidates({ request, history, tools }) -> { followUpQuestion } or { candidateIds }
//   rankCandidates({ request, history, candidates, problems }) -> { followUpQuestion, picks }
//   summarizeYear({ year, stats, books, problems }) -> { headline, topSubjects, favoriteBook,
//     highlights, suggestionForNextYear }   (My Reading Year)
//     (the chain validates this output with the Zod schemas; the live client's may be invalid)

// The subject that appears most often in the user's favorite books (or in all their books)
function topSubject(history) {
  const books = history.favorites.length ? history.favorites : history.entries;
  const counts = new Map();
  for (const entry of books) {
    for (const subject of entry.subjects) {
      const key = subject.toLowerCase();
      counts.set(key, { subject, count: (counts.get(key)?.count ?? 0) + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.subject ?? null;
}

class MockLLMClient {
  constructor() {
    this.mode = 'mock';
  }

  // Scripted tool use: one searchBooks call for the user's top subject
  async findCandidates({ history, tools }) {
    const subject = topSubject(history);
    if (!subject) {
      return { followUpQuestion: 'What genre do you like, or what is a book you enjoyed?' };
    }
    const search = await tools.searchBooks({ subject, limit: 10 });
    if (!search.ok) return { candidateIds: [] };
    return { candidateIds: search.result.map((book) => book.workId) };
  }

  // Picks the first three verified candidates, with a template explanation
  async rankCandidates({ history, candidates }) {
    const picks = candidates.slice(0, 3).map((book) => ({
      workId: book.workId,
      explanation: explain(book, history),
    }));
    return { followUpQuestion: null, picks };
  }

  // My Reading Year from templates: the numbers come from Reading Stats, the favorite is the
  // highest-rated book (the most recent one on a tie, or the most recent read if none is rated)
  async summarizeYear({ year, stats, books }) {
    const n = stats.booksRead;
    const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
    const topSubjects = stats.topSubjects.slice(0, 5).map((s) => s.subject);
    const top = stats.topSubjects[0];

    const rated = books.filter((b) => b.rating !== null);
    const favorite = rated.length ? rated.reduce((best, b) => (b.rating > best.rating ? b : best)) : books[0];
    const why = favorite.rating !== null
      ? `You gave it ${favorite.rating}/5, your highest rating of the year.`
      : 'Your most recent read of the year.';

    const pages = stats.pagesRead ? `${stats.pagesRead.toLocaleString('en-US')} pages` : null;   // 0: no page counts known
    const highlights = [`You finished ${plural(n, 'book')}${pages ? `: ${pages} in all` : ''}.`];
    if (top) highlights.push(`Your most-read subject was ${top.subject} (${plural(top.count, 'book')}).`);
    const longest = books.filter((b) => b.pageCount).sort((a, b) => b.pageCount - a.pageCount)[0];
    if (longest) highlights.push(`Your longest read was ${longest.title}, at ${longest.pageCount.toLocaleString('en-US')} pages.`);
    const busiest = [...stats.monthly].sort((a, b) => b.booksRead - a.booksRead)[0];
    if (busiest?.booksRead > 1) highlights.push(`${MONTHS[busiest.month - 1]} was your busiest month (${plural(busiest.booksRead, 'book')}).`);
    if (stats.averageRating !== null && highlights.length < 4) highlights.push(`Your average rating was ${stats.averageRating}/5.`);

    return {
      headline: `${year}: ${plural(n, 'book')}${pages ? ` and ${pages}` : ''}`
        + `${stats.averageRating !== null ? `, rated ${stats.averageRating}/5 on average` : ''}`,
      topSubjects,
      favoriteBook: { workId: favorite.workId, why },
      highlights: highlights.slice(0, 4),
      suggestionForNextYear: top
        ? `Keep enjoying ${top.subject.toLowerCase()} next year, and try one book from a subject you haven't read yet.`
        : `Try a book from a new subject next year, and rate the books you finish so your next summary can pick a favorite.`,
    };
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];

// Ties a pick to a favorite book that shares one of its subjects, when there is one
function explain(book, history) {
  const subjects = new Set(book.subjects.map((s) => s.toLowerCase()));
  for (const favorite of history.favorites) {
    const shared = favorite.subjects.find((s) => subjects.has(s.toLowerCase()));
    if (shared) {
      return `Shares the "${shared}" subject with ${favorite.title}, which you rated ${favorite.rating}/5.`;
    }
  }
  const subject = topSubject(history);
  return subject ? `A well-known ${subject.toLowerCase()} book, a subject you read often.` : 'A popular pick.';
}

module.exports = { MockLLMClient };
