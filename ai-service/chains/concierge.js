// AI Reading Concierge: the tool-calling chain (Phase II Section 7.3, Weekly Report 2 C.2).
//
//   1. [Backend] Read the user's history with excludeShelved=true
//   2. [LLM]     Interpret the request and search for candidates through the tools
//   3. [Backend] Verify each candidate: it came from a tool result, exists in the Catalog,
//                and is not already on one of the user's shelves
//   4. [LLM]     Rank the verified candidates (structured output, checked with Zod, one retry)
//   5. [Backend] Drop any pick that is not on the verified list
//
// Not yet built: saving picks as "proposed" through the Recommendation service.
const config = require('../config');
const services = require('../clients/services');
const { ApiError } = require('../helpers/errors');
const { rankingSchema, describeIssues, WORK_ID } = require('../schemas/concierge');
const { createTools } = require('./tools');

const MAX_CANDIDATES_TO_VERIFY = 10;
const FAVORITE_MIN_RATING = 4;

// The parts of the history the LLM needs. Usernames and emails never reach the LLM.
function summarizeHistory(history) {
  const entries = history.entries.map((e) => ({
    workId: e.workId,
    title: e.book.title,
    authors: e.book.authors,
    subjects: e.book.subjects,
    pageCount: e.book.pageCount,
    status: e.status,
    rating: e.rating,
    notes: e.notes,
  }));
  const favorites = entries
    .filter((e) => e.rating !== null && e.rating >= FAVORITE_MIN_RATING)
    .sort((a, b) => b.rating - a.rating);
  return { entries, favorites, excludeWorkIds: history.excludeWorkIds ?? [] };
}

// Step 3: our code, not the LLM, decides which candidates are real and new
async function verifyCandidates(candidateIds, { seenWorkIds, excludeWorkIds, markUsed }) {
  const excluded = new Set(excludeWorkIds);
  const unique = [...new Set(candidateIds)]
    .filter((id) => WORK_ID.test(id) && seenWorkIds.has(id) && !excluded.has(id))
    .slice(0, MAX_CANDIDATES_TO_VERIFY);

  const verified = [];
  for (const workId of unique) {
    markUsed('getBookDetails');
    const { status, body } = await services.getBookDetails(workId);
    // A merged work can resolve to a different ID, which may already be on a shelf
    if (status === 200 && !excluded.has(body.workId)) verified.push(body);
  }
  return verified;
}

// Step 4: ask the LLM to rank, validate its output, retry once with the problems
async function rankWithRetry(llm, input) {
  let problems = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const output = await llm.rankCandidates({ ...input, problems });
    const parsed = rankingSchema.safeParse(output);
    if (parsed.success) return parsed.data;
    problems = describeIssues(parsed.error);
    console.error(`Ranking output invalid (attempt ${attempt}):`, problems);
  }
  throw new ApiError(502, 'The AI returned an invalid response. Please try again.', problems);
}

async function recommend(llm, userId, request) {
  // Step 1: history (also confirms the user exists)
  const { status, body } = await services.getReadingHistory(userId, { excludeShelved: true });
  // Only the monolith's "No user found" means the user is missing. Any other 404 (for example
  // "Route ... not found" from an out-of-date monolith) is a problem with the core API, not the request.
  if (status === 404 && /^No user found/.test(body?.error ?? '')) {
    throw new ApiError(404, `No user found with ID ${userId}`);
  }
  if (status !== 200) {
    throw new ApiError(502, 'The core API did not return the reading history', [
      `GET /api/users/${userId}/history returned ${status}${body?.error ? `: ${body.error}` : ''}`,
    ]);
  }
  const history = summarizeHistory(body);

  const { tools, toolsUsed, seenWorkIds, markUsed } = createTools(userId);
  markUsed('getReadingHistory');

  const result = (followUpQuestion, picks, message) => ({
    userId,
    request,
    followUpQuestion,
    picks,
    ...(message && { message }),
    toolsUsed: [...toolsUsed],
    mode: llm.mode,
    saved: false,   // picks are not stored yet; the Recommendation service is next
  });

  // Step 2: the LLM interprets the request and searches
  const found = await llm.findCandidates({ request, history, tools });
  if (found.followUpQuestion) return result(found.followUpQuestion, []);

  // Step 3: verification
  const verified = await verifyCandidates(found.candidateIds ?? [], {
    seenWorkIds,
    excludeWorkIds: history.excludeWorkIds,
    markUsed,
  });
  if (!verified.length) return result(null, [], 'No new matches found; try a broader request');

  // Step 4: ranking
  const ranking = await rankWithRetry(llm, { request, history, candidates: verified });
  if (ranking.followUpQuestion && !ranking.picks.length) return result(ranking.followUpQuestion, []);

  // Step 5: keep only verified picks, once each, and attach the book details we verified
  const byId = new Map(verified.map((book) => [book.workId, book]));
  const picks = [];
  for (const pick of ranking.picks) {
    const book = byId.get(pick.workId);
    if (!book || picks.some((p) => p.workId === pick.workId)) continue;
    picks.push({ workId: pick.workId, explanation: pick.explanation, book });
    if (picks.length === config.maxPicks) break;
  }

  if (!picks.length) return result(null, [], 'No new matches found; try a broader request');
  return result(null, picks);
}

// Whole-request time limit (30 seconds in the Phase II design)
async function runConcierge(llm, userId, request) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new ApiError(503, 'The concierge took too long to answer. Please try again.')),
      config.requestTimeoutMs
    );
  });
  try {
    return await Promise.race([recommend(llm, userId, request), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { runConcierge, summarizeHistory };
