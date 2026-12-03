// AI Reading Concierge: the tool-calling chain (Phase II Section 7.3, docs/contracts.md section 6).
//
//   1. [Backend] Read the user's history with excludeShelved=true (with the user's token), and
//                the books they rejected (Recommendation service), which are excluded too
//   2. [LLM]     Interpret the request and search for candidates through the tools
//   3. [Backend] Verify each candidate: it came from a tool result, exists in the Catalog,
//                and is not already on one of the user's shelves
//   4. [LLM]     Rank the verified candidates (structured output, checked with Zod, one retry)
//   5. [Backend] Drop any pick that is not on the verified list
//   6. [Backend] Save the picks as "proposed" through the Recommendation service
//
// If the LLM provider is down, slow or rate-limited, the rest of the request runs on the mock
// client and the response says mode: "fallback"; every other step still runs for real.
// If the Recommendation service is down, the picks are still returned, with saved: false and
// no recommendationId (the user sees them but cannot accept them yet).
const config = require('../config');
const services = require('../clients/services');
const { ApiError } = require('../helpers/errors');
const { rankingSchema, describeIssues, WORK_ID } = require('../schemas/concierge');
const { ProviderUnavailableError } = require('../llm/errors');
const { createTools } = require('./tools');
const cache = require('./conciergeCache');
const { stepLogger } = require('./stepLog');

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

// Step 1b: books the user rejected (contracts, section 6): "notInterested" is never suggested
// again, "notNow" not for 14 days after the decision. If the Recommendation service is down,
// the concierge goes on with the shelves alone; it may then suggest a rejected book again.
async function getRejectedWorkIds(auth, now = Date.now()) {
  try {
    const { status, body } = await services.getRejectedRecommendations(auth);
    if (status !== 200 || !Array.isArray(body?.recommendations)) {
      console.error(`Rejected books: the recommendation service returned ${status}`
        + `${body?.error ? `: ${body.error}` : ''}`);
      return [];
    }
    const notNowMs = config.notNowDays * 24 * 60 * 60 * 1000;
    const ids = body.recommendations
      .filter((r) => r.reason === 'notInterested'
        || (r.reason === 'notNow' && now - Date.parse(r.decidedAt) < notNowMs))
      .map((r) => r.workId);
    return [...new Set(ids)];
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    console.error(`Rejected books unavailable, using the shelves only: ${err.message}`);
    return [];
  }
}

// Step 3: our code, not the LLM, decides which candidates are real and new
async function verifyCandidates(candidateIds, { seenWorkIds, excludeWorkIds, markUsed, auth }) {
  const excluded = new Set(excludeWorkIds);
  const unique = [...new Set(candidateIds)]
    .filter((id) => WORK_ID.test(id) && seenWorkIds.has(id) && !excluded.has(id))
    .slice(0, MAX_CANDIDATES_TO_VERIFY);

  const verified = [];
  for (const workId of unique) {
    markUsed('getBookDetails');
    const { status, body } = await services.getBookDetails(workId, auth);
    // A merged work can resolve to a different ID, which may already be on a shelf
    if (status === 200 && !excluded.has(body.workId)) verified.push(body);
  }
  return verified;
}

// Step 6: save the picks for the token's user. Returns the picks with their recommendationId,
// or null if they could not be saved (the answer is still useful without it).
async function savePicks(request, picks, auth) {
  try {
    const { status, body } = await services.saveRecommendations(
      request,
      picks.map(({ workId, explanation }) => ({ workId, explanation })),
      auth
    );
    if (status !== 201 || !Array.isArray(body?.recommendations)) {
      console.error(`Saving picks: the recommendation service returned ${status}`
        + `${body?.error ? `: ${body.error}` : ''}`);
      return null;
    }
    const idOf = new Map(body.recommendations.map((r) => [r.workId, r.id]));
    if (picks.some((p) => !idOf.has(p.workId))) {
      console.error('Saving picks: the recommendation service did not return every pick');
      return null;
    }
    return picks.map((p) => ({ recommendationId: idOf.get(p.workId), ...p }));
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    console.error(`Saving picks failed: ${err.message}`);
    return null;
  }
}

// Runs one LLM step, switching to the mock client for the rest of the request if the provider fails
function createRunner(llm, mock) {
  const state = { mode: llm.mode, usage: { calls: 0, promptTokens: 0, completionTokens: 0 } };
  async function call(method, input) {
    if (state.mode === 'fallback') return mock[method](input);
    try {
      return await llm[method]({ ...input, usage: state.usage });
    } catch (err) {
      if (err instanceof ApiError) throw err;            // e.g. a service it called through a tool is down
      if (!(err instanceof ProviderUnavailableError)) {
        console.error('LLM provider error:', err.message);
        throw new ApiError(502, 'The AI provider returned an error. Please try again.');
      }
      console.warn(`LLM provider unavailable (${err.message}); finishing this request with the mock client`);
      state.mode = 'fallback';
      return mock[method](input);
    }
  }
  return { call, state };
}

// Step 4: ask the LLM to rank, validate its output, retry once with the problems
async function rankWithRetry(call, input) {
  let problems = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const output = await call('rankCandidates', { ...input, problems });
    const parsed = rankingSchema.safeParse(output);
    if (parsed.success) return parsed.data;
    problems = describeIssues(parsed.error);
    console.error(`Ranking output invalid (attempt ${attempt}):`, problems);
  }
  throw new ApiError(502, 'The AI returned an invalid response. Please try again.', problems);
}

async function recommend(llm, mock, { userId, auth }, request) {
  const log = stepLogger(userId);
  // Step 1: history, with the user's token (the monolith only shows a user their own history)
  const { status, body } = await services.getReadingHistory(userId, { excludeShelved: true }, auth);
  if (status === 404 && /^No user found/.test(body?.error ?? '')) {
    throw new ApiError(404, `No user found with ID ${userId}`);
  }
  if (status !== 200) {
    throw new ApiError(502, 'The core API did not return the reading history', [
      `GET /api/users/${userId}/history returned ${status}${body?.error ? `: ${body.error}` : ''}`,
    ]);
  }
  const history = summarizeHistory(body);
  // Rejected books are never verified or picked, and they are part of the cache key, so
  // rejecting a pick also means a cached answer never brings it back
  history.rejectedWorkIds = await getRejectedWorkIds(auth);
  log(`step 1 history: ${history.entries.length} entries, ${history.excludeWorkIds.length} books on shelves, `
    + `${history.rejectedWorkIds.length} rejected`);

  // Same user, same request, same shelves within the last 10 minutes: reuse that answer, no LLM calls
  const cacheKey = cache.keyFor(userId, request, history);
  const cached = cache.get(cacheKey);
  if (cached) {
    log(`answered from cache, no LLM calls (${cached.picks.length} picks)`);
    return { ...cached, cached: true };
  }

  const { tools, toolsUsed, seenWorkIds, markUsed } = createTools(userId, auth, log);
  markUsed('getReadingHistory');
  const { call, state } = createRunner(llm, mock);

  const result = async (followUpQuestion, picks, message) => {
    const savedPicks = picks.length ? await savePicks(request, picks, auth) : null;
    if (picks.length) {
      log(savedPicks
        ? `step 6 save: ${savedPicks.length} picks saved (ids ${savedPicks.map((p) => p.recommendationId).join(', ')})`
        : `step 6 save: not saved (the recommendation service is unavailable or refused them)`);
    }
    log(`done: ${state.mode} mode, ${picks.length} picks, ${followUpQuestion ? 'asked a follow-up question, ' : ''}`
      + `${state.usage.calls} LLM calls, ${state.usage.promptTokens} prompt + `
      + `${state.usage.completionTokens} completion tokens`);
    const value = {
      followUpQuestion,
      picks: savedPicks ?? picks,
      ...(message && { message }),
      toolsUsed: [...toolsUsed],
      mode: state.mode,
      saved: savedPicks !== null,
    };
    // Picks that could not be saved are not cached, so the next request can save them
    if (value.saved || !picks.length) cache.set(cacheKey, value);
    return { ...value, cached: false };
  };

  // Step 2: the LLM interprets the request and searches
  const found = await call('findCandidates', { request, history, tools });
  log(found.followUpQuestion
    ? 'step 2 search: the request is too vague, asking a follow-up question'
    : `step 2 search: ${found.candidateIds?.length ?? 0} candidates (${state.mode} mode)`);
  if (found.followUpQuestion) return result(found.followUpQuestion, []);

  // Step 3: verification
  const verified = await verifyCandidates(found.candidateIds ?? [], {
    seenWorkIds,
    excludeWorkIds: [...history.excludeWorkIds, ...history.rejectedWorkIds],
    markUsed,
    auth,
  });
  log(`step 3 verify: ${verified.length} of ${found.candidateIds?.length ?? 0} candidates verified `
    + `(${verified.map((b) => b.workId).join(', ') || 'none'})`);
  if (!verified.length) return result(null, [], 'No new matches found; try a broader request');

  // Step 4: ranking
  const ranking = await rankWithRetry(call, { request, history, candidates: verified });
  log(`step 4 rank: ${ranking.picks.length} picks (${state.mode} mode)`);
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

  log(`step 5 keep: ${picks.length} of ${ranking.picks.length} picks kept (${picks.map((p) => p.workId).join(', ') || 'none'})`);
  if (!picks.length) return result(null, [], 'No new matches found; try a broader request');
  return result(null, picks);
}

// Whole-request time limit (30 seconds in the Phase II design)
async function runConcierge(llm, mock, user, request) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new ApiError(503, 'The concierge took too long to answer. Please try again.')),
      config.requestTimeoutMs
    );
  });
  try {
    return await Promise.race([recommend(llm, mock, user, request), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { runConcierge, summarizeHistory, getRejectedWorkIds };
