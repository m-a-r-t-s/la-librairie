// Saved My Reading Year results, one per user and year, kept in memory.
//
// This is a cache for the AI service's My Reading Year chain (contracts section 6): it saves
// its result here, and next time reuses it without an LLM call while the stats still match.
// Losing it (a restart) only costs one new LLM call, so it needs no database. The oldest
// entries are dropped beyond MAX_ENTRIES to keep memory bounded.
const MAX_ENTRIES = 10_000;

function createReadingYearStore() {
  const saved = new Map();   // "userId:year" -> result (insertion order = oldest first)
  const key = (userId, year) => `${userId}:${year}`;

  return {
    get: (userId, year) => saved.get(key(userId, year)) ?? null,
    put(userId, year, result) {
      saved.delete(key(userId, year));            // re-insert, so it counts as the newest
      saved.set(key(userId, year), result);
      if (saved.size > MAX_ENTRIES) saved.delete(saved.keys().next().value);
      return result;
    },
    size: () => saved.size,
  };
}

module.exports = { createReadingYearStore, MAX_ENTRIES };
