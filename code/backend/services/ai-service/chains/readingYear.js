// My Reading Year: a fixed chain (Phase II Section 7.4, docs/contracts.md section 6).
//
//   1. [Backend] The year's stats and the saved result (Reading Stats, with the user's token).
//                If a result was saved in the same mode and its stats still match, return it:
//                cached: true, no LLM call.
//   2. [Backend] The books the user read that year (the monolith's history, status=read), counted
//                like Reading Stats counts them: entries last updated in that year, each book once
//   3. [LLM]     One call writes the headline, top subjects, favorite book, highlights and a
//                suggestion; checked with Zod, and the favorite must be one of the year's books
//                (one retry with the problems)
//   4. [Backend] Save the result in Reading Stats, and answer
//
// If the LLM provider is down, slow or rate-limited, the mock client answers (mode: "fallback");
// a fallback answer is not saved, so the next request tries the provider again.
const services = require('../clients/services');
const { ApiError } = require('../helpers/errors');
const { readingYearSchema } = require('../schemas/readingYear');
const { describeIssues } = require('../schemas/concierge');
const { createRunner, runChain } = require('./runner');
const { stepLogger } = require('./stepLog');

// The numbers the answer is based on; a saved answer is reused only while they still match
const summaryStats = (stats) => ({
  booksRead: stats.booksRead,
  pagesRead: stats.pagesRead,
  averageRating: stats.averageRating,
});
const sameStats = (a, b) => !!a && !!b
  && a.booksRead === b.booksRead && a.pagesRead === b.pagesRead && a.averageRating === b.averageRating;

// Step 2: the books read that year, newest first, each once (its most recently updated entry)
function booksReadIn(year, entries) {
  const books = [];
  const seen = new Set();
  const newestFirst = [...entries].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  for (const e of newestFirst) {
    if (new Date(e.updatedAt).getUTCFullYear() !== year || seen.has(e.workId)) continue;
    seen.add(e.workId);
    books.push({
      workId: e.workId,
      title: e.book.title,
      authors: e.book.authors,
      subjects: e.book.subjects ?? [],
      pageCount: e.book.pageCount ?? null,
      rating: e.rating ?? null,
      notes: e.notes ?? null,
    });
  }
  return books;
}

// Step 3: one LLM call, validated; the favorite must be a book read that year
async function summarizeWithRetry(call, { year, stats, books }) {
  const workIds = new Set(books.map((b) => b.workId));
  let problems = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const output = await call('summarizeYear', { year, stats, books, problems });
    const parsed = readingYearSchema.safeParse(output);
    problems = parsed.success ? [] : describeIssues(parsed.error);
    if (parsed.success && !workIds.has(parsed.data.favoriteBook.workId)) {
      problems.push(`favoriteBook.workId must be one of the books read in ${year}: ${[...workIds].join(', ')}`);
    }
    if (!problems.length) return parsed.data;
    console.error(`Reading Year output invalid (attempt ${attempt}):`, problems);
  }
  throw new ApiError(502, 'The AI returned an invalid response. Please try again.', problems);
}

async function summarize(llm, mock, { userId, auth }, year, runState) {
  const log = stepLogger(userId, 'reading-year');

  // Step 1: the stats and the saved result
  const [statsRes, savedRes] = await Promise.all([
    services.getStats(year, auth),
    services.getSavedReadingYear(year, auth),
  ]);
  if (statsRes.status !== 200) {
    throw new ApiError(502, 'The reading stats service did not return the stats', [
      `GET /api/stats/me?year=${year} returned ${statsRes.status}${statsRes.body?.error ? `: ${statsRes.body.error}` : ''}`,
    ]);
  }
  const stats = statsRes.body;
  const numbers = summaryStats(stats);
  const saved = savedRes.status === 200 ? savedRes.body : null;
  if (savedRes.status !== 200 && savedRes.status !== 404) {
    console.error(`Saved Reading Year: the reading stats service returned ${savedRes.status}`);
  }
  log(`step 1 stats ${year}: ${stats.booksRead} books, ${stats.pagesRead} pages, average ${stats.averageRating ?? 'none'}; `
    + `saved: ${saved ? `yes (${saved.mode} mode)` : 'no'}`);

  // A saved answer in the same mode, for the same numbers: no LLM call
  if (saved && saved.mode === llm.mode && sameStats(saved.stats, numbers)) {
    log('answered from the saved result, no LLM call');
    return { ...saved, cached: true };
  }

  // Step 2: the books read that year
  const history = await services.getReadingHistory(userId, { status: 'read' }, auth);
  if (history.status !== 200) {
    throw new ApiError(502, 'The core API did not return the reading history', [
      `GET /api/users/${userId}/history?status=read returned ${history.status}`
      + `${history.body?.error ? `: ${history.body.error}` : ''}`,
    ]);
  }
  const books = booksReadIn(year, history.body.entries);
  log(`step 2 books: ${books.length} read in ${year}`);

  // Nothing read that year: a fixed answer, no LLM call, nothing saved
  if (!books.length) {
    log('done: no books read, no LLM call');
    return {
      year,
      stats: numbers,
      headline: `No books marked as read in ${year} yet`,
      topSubjects: [],
      favoriteBook: null,
      highlights: [],
      suggestionForNextYear: 'Mark the books you finish as read on your shelves, and your Reading Year will appear here.',
      mode: llm.mode,
      cached: false,
    };
  }

  // Step 3: one LLM call
  const { call, state } = createRunner(llm, mock, runState);
  const output = await summarizeWithRetry(call, { year, stats, books });
  const favorite = books.find((b) => b.workId === output.favoriteBook.workId);
  log(`step 3 summary: favorite ${favorite.workId}, ${output.highlights.length} highlights (${state.mode} mode)`);

  const result = {
    year,
    stats: numbers,
    headline: output.headline,
    topSubjects: output.topSubjects,
    favoriteBook: { workId: favorite.workId, title: favorite.title, why: output.favoriteBook.why },
    highlights: output.highlights,
    suggestionForNextYear: output.suggestionForNextYear,
    mode: state.mode,
  };

  // Step 4: save it, unless it is a fallback answer; a failed save doesn't fail the request
  if (state.mode === 'fallback') {
    log('step 4 save: skipped (fallback answer)');
  } else {
    try {
      const { status } = await services.saveReadingYear(year, result, auth);
      log(status === 200 ? 'step 4 save: saved in Reading Stats' : `step 4 save: not saved (Reading Stats returned ${status})`);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      log(`step 4 save: not saved (${err.message})`);
    }
  }
  log(`done: ${state.mode} mode, ${state.usage.calls} LLM calls, ${state.usage.promptTokens} prompt + `
    + `${state.usage.completionTokens} completion tokens`);
  return { ...result, cached: false };
}

const runReadingYear = (llm, mock, user, year) =>
  runChain('reading-year', llm, 'My Reading Year took too long to answer. Please try again.',
    (state) => summarize(llm, mock, user, year, state));

module.exports = { runReadingYear, booksReadIn, sameStats };
