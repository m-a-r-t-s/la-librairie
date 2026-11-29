// Request validation for the Recommendation service, in the same style as the monolith's helpers.
// Each function throws an ApiError(400) with a clear message, or returns clean values.
const { ApiError } = require('./errors');

const WORK_ID = /^OL\d+W$/;
const MAX_REQUEST_LENGTH = 500;
const MAX_EXPLANATION_LENGTH = 300;
const MAX_PICKS = 5;

function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }
}

function rejectUnknownFields(body, allowed) {
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown field(s): ${unknown.join(', ')}`, [`Allowed fields: ${allowed.join(', ')}`]);
  }
}

// POST /internal/recommendations body: { request, picks: [{ workId, explanation }] }
function parseCreateBody(body) {
  requireObject(body);
  rejectUnknownFields(body, ['request', 'picks']);
  const problems = [];

  const request = typeof body.request === 'string' ? body.request.trim() : '';
  if (!request) problems.push('request is required: the text the user asked the concierge');
  else if (request.length > MAX_REQUEST_LENGTH) problems.push(`request must be at most ${MAX_REQUEST_LENGTH} characters`);

  if (!Array.isArray(body.picks) || body.picks.length < 1 || body.picks.length > MAX_PICKS) {
    problems.push(`picks must be a list of 1 to ${MAX_PICKS} picks`);
  } else {
    body.picks.forEach((pick, i) => {
      if (!pick || typeof pick !== 'object' || Array.isArray(pick)) {
        problems.push(`picks[${i}] must be an object with workId and explanation`);
        return;
      }
      const extra = Object.keys(pick).filter((key) => !['workId', 'explanation'].includes(key));
      if (extra.length) problems.push(`picks[${i}] has unknown field(s): ${extra.join(', ')}`);
      if (!WORK_ID.test(String(pick.workId))) problems.push(`picks[${i}].workId must be an Open Library work ID, e.g. OL27448W`);
      if (typeof pick.explanation !== 'string' || !pick.explanation.trim()) {
        problems.push(`picks[${i}].explanation is required`);
      } else if (pick.explanation.trim().length > MAX_EXPLANATION_LENGTH) {
        problems.push(`picks[${i}].explanation must be at most ${MAX_EXPLANATION_LENGTH} characters`);
      }
    });
  }
  if (problems.length) throw new ApiError(400, 'Invalid request body', problems);

  // The same book twice in one answer is saved once
  const picks = [];
  for (const pick of body.picks) {
    if (!picks.some((p) => p.workId === pick.workId)) {
      picks.push({ workId: pick.workId, explanation: pick.explanation.trim() });
    }
  }
  return { request, picks };
}

const STATUSES = ['proposed', 'accepted', 'rejected'];

// GET /api/recommendations query: optional ?status=proposed|accepted|rejected
function parseListQuery(query) {
  const unknown = Object.keys(query).filter((key) => key !== 'status');
  if (unknown.length) {
    throw new ApiError(400, `Unknown query parameter(s): ${unknown.join(', ')}`, ['Allowed parameters: status']);
  }
  if (query.status === undefined) return {};
  if (Array.isArray(query.status)) {
    throw new ApiError(400, 'Each query parameter may appear only once: status');
  }
  if (!STATUSES.includes(query.status)) {
    throw new ApiError(400, 'Invalid query parameters', [`status must be one of: ${STATUSES.join(', ')}`]);
  }
  return { status: query.status };
}

const MAX_INT = 2147483647;   // PostgreSQL INTEGER upper bound
const REASONS = ['notInterested', 'notNow'];

// A numeric ID from the URL or body (e.g. :id, shelfId), as a number
function parseId(value, name) {
  const id = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(id) || id < 1 || id > MAX_INT) {
    throw new ApiError(400, `${name} must be a positive whole number`);
  }
  return id;
}

// PATCH /api/recommendations/:id body:
//   { status: "accepted", shelfId }  or  { status: "rejected", reason?: "notInterested" | "notNow" }
function parseDecisionBody(body) {
  requireObject(body);
  rejectUnknownFields(body, ['status', 'shelfId', 'reason']);

  if (body.status === 'accepted') {
    if (body.reason !== undefined) throw new ApiError(400, 'Invalid request body', ['reason is only for rejected recommendations']);
    if (body.shelfId === undefined) throw new ApiError(400, 'Invalid request body', ['shelfId is required to accept: the shelf to add the book to']);
    return { status: 'accepted', shelfId: parseId(body.shelfId, 'shelfId') };
  }
  if (body.status === 'rejected') {
    if (body.shelfId !== undefined) throw new ApiError(400, 'Invalid request body', ['shelfId is only for accepted recommendations']);
    const reason = body.reason ?? 'notInterested';
    if (!REASONS.includes(reason)) throw new ApiError(400, 'Invalid request body', [`reason must be one of: ${REASONS.join(', ')}`]);
    return { status: 'rejected', reason };
  }
  throw new ApiError(400, 'Invalid request body', ['status must be accepted or rejected']);
}

module.exports = {
  parseCreateBody, parseListQuery, parseDecisionBody, parseId, requireObject, rejectUnknownFields, WORK_ID, STATUSES,
};
