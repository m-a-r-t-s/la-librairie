// Reading statistics for one user and one year, computed from their "read" history entries.
//
// When was a book read? The shelves keep no "finished on" date, so a book counts for the
// year and month of its entry's last update (updatedAt): marking it "read" is usually that
// last change. Dates are taken in UTC.
// A book on several shelves counts once: the most recently updated entry decides its date,
// and its rating is the latest one given.
const TOP_SUBJECTS = 5;

const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits;

/** One entry per book (workId): the latest entry, with the latest non-null rating */
function uniqueBooks(entries) {
  const byWork = new Map();
  const newestFirst = [...entries].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  for (const entry of newestFirst) {
    const seen = byWork.get(entry.workId);
    if (!seen) byWork.set(entry.workId, { ...entry });
    else if (seen.rating == null && entry.rating != null) seen.rating = entry.rating;
  }
  return [...byWork.values()];
}

function computeStats(entries, year) {
  const books = uniqueBooks(entries.filter((e) => e.status === 'read'))
    .filter((e) => new Date(e.updatedAt).getUTCFullYear() === year);

  const pages = (e) => (Number.isInteger(e.book?.pageCount) && e.book.pageCount > 0 ? e.book.pageCount : 0);
  const ratings = books.map((e) => e.rating).filter((r) => Number.isInteger(r));

  // Subjects are counted case-insensitively, so "Fantasy" and "fantasy" count together; the
  // most used spelling is shown (on a tie, the capitalized one)
  const subjectCounts = new Map();   // "fantasy" -> { count, spellings: Map("Fantasy" -> 1, ...) }
  for (const e of books) {
    const seenInBook = new Set();
    for (const raw of e.book?.subjects ?? []) {
      const spelling = String(raw).trim();
      const key = spelling.toLowerCase();
      if (!key || seenInBook.has(key)) continue;
      seenInBook.add(key);
      const current = subjectCounts.get(key) ?? { count: 0, spellings: new Map() };
      current.count += 1;
      current.spellings.set(spelling, (current.spellings.get(spelling) ?? 0) + 1);
      subjectCounts.set(key, current);
    }
  }
  const bestSpelling = (spellings) => [...spellings]
    .sort(([a, n], [b, m]) => m - n || (a < b ? -1 : a > b ? 1 : 0))[0][0];

  const monthly = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, booksRead: 0, pagesRead: 0 }));
  for (const e of books) {
    const m = monthly[new Date(e.updatedAt).getUTCMonth()];
    m.booksRead += 1;
    m.pagesRead += pages(e);
  }

  return {
    year,
    booksRead: books.length,
    pagesRead: books.reduce((total, e) => total + pages(e), 0),
    averageRating: ratings.length ? round(ratings.reduce((a, b) => a + b, 0) / ratings.length, 2) : null,
    topSubjects: [...subjectCounts.values()]
      .map(({ count, spellings }) => ({ subject: bestSpelling(spellings), count }))
      .sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject))
      .slice(0, TOP_SUBJECTS),
    monthly,
  };
}

module.exports = { computeStats, uniqueBooks };
