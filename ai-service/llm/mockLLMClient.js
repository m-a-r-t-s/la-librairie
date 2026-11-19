// MockLLMClient: stands in for the LLM when the service runs in mock mode (Weekly Report 2, C.3).
// It has the same interface as the live client, so every other step of the chain
// (history, Catalog search, verification) runs for real. Its output is scripted and repeatable.
//
// Interface (shared with the live client):
//   findCandidates({ request, history, tools }) -> { followUpQuestion } or { candidateIds }
//   rankCandidates({ request, history, candidates, problems }) -> { followUpQuestion, picks }
//     (the chain validates this output with the Zod schema; the live client's may be invalid)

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
}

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
