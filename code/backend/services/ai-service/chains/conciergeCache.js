// Short-lived cache of concierge answers, to save LLM calls (cost control).
//
// Key: the user, their request (case and extra spaces ignored) and a fingerprint of their
// shelves (which books, with status and rating) and of the books they rejected. If the user
// adds, rates or removes a book, or rejects a pick, the fingerprint changes and they get a
// fresh answer, so a cached answer never suggests a book they have just shelved or rejected.
//
// Only live and mock answers are kept: a fallback answer is not, so the next request tries the
// provider again. The cache lives in this process's memory (each replica has its own) and
// holds at most MAX_ENTRIES answers, dropping the oldest first.
const crypto = require('crypto');
const config = require('../config');

const MAX_ENTRIES = 500;
const entries = new Map();   // key -> { value, expires }; Map keeps insertion order (oldest first)

const normalize = (text) => text.trim().toLowerCase().replace(/\s+/g, ' ');

function keyFor(userId, request, history) {
  const shelves = history.entries
    .map((e) => `${e.workId}:${e.status}:${e.rating ?? ''}`)
    .concat(history.excludeWorkIds.map((id) => `x:${id}`))
    .concat((history.rejectedWorkIds ?? []).map((id) => `r:${id}`))
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(`${userId}\n${normalize(request)}\n${shelves}`).digest('hex');
}

function get(key) {
  if (!config.conciergeCacheTtlMs) return null;
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    entries.delete(key);
    return null;
  }
  return entry.value;
}

function set(key, value) {
  if (!config.conciergeCacheTtlMs || value.mode === 'fallback') return;
  entries.delete(key);
  entries.set(key, { value, expires: Date.now() + config.conciergeCacheTtlMs });
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
}

module.exports = { keyFor, get, set };
