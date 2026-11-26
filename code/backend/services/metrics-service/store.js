// In-memory event store for the Metrics service (docs/contracts.md, section 7: no database).
//
// Keeps the last MAX_AGE_MS of events in two arrays (requests and AI chains), oldest first.
// Old events are dropped as new ones arrive, and the arrays are capped at MAX_EVENTS each,
// so memory stays bounded however busy the system gets. A restart starts from zero, which is
// fine for a live dashboard.
const MAX_AGE_MS = 60 * 60 * 1000;   // 1 hour: the longest window the dashboard can ask for
const MAX_EVENTS = 200_000;          // per list (roughly 50 MB at most)

function createStore({ now = () => Date.now() } = {}) {
  const requests = [];
  const ai = [];

  function prune(list) {
    const cutoff = now() - MAX_AGE_MS;
    let drop = 0;
    while (drop < list.length && list[drop].time < cutoff) drop += 1;
    if (list.length - drop > MAX_EVENTS) drop = list.length - MAX_EVENTS;
    if (drop > 0) list.splice(0, drop);
  }

  // Events can arrive slightly out of order (they're sent without waiting), so insert in place.
  function insert(list, event) {
    let i = list.length;
    while (i > 0 && list[i - 1].time > event.time) i -= 1;
    list.splice(i, 0, event);
    prune(list);
  }

  // The events with from <= time < to (binary search for the start, since the lists are sorted)
  function between(list, from, to) {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].time < from) lo = mid + 1; else hi = mid;
    }
    const out = [];
    for (let i = lo; i < list.length && list[i].time < to; i += 1) out.push(list[i]);
    return out;
  }

  return {
    addRequest: (event) => insert(requests, event),
    addAi: (event) => insert(ai, event),
    requestsBetween: (from, to) => between(requests, from, to),
    aiBetween: (from, to) => between(ai, from, to),
    counts: () => ({ requests: requests.length, ai: ai.length }),
    now,
  };
}

module.exports = { createStore, MAX_AGE_MS, MAX_EVENTS };
