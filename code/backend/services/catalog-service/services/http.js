// Shared HTTP helper for the external APIs (Open Library, Google Books, Wikipedia):
// one GET with a timeout, an optional retry, and an optional overall deadline
// (docs/contracts.md, section 5: "External APIs: timeouts and fallbacks").
const HEADERS = { 'User-Agent': 'LaLibrAIrie/1.0 (TCSS 559 student project)', Accept: 'application/json' };

/** Why an external call failed: kind is "timeout", "network" or "status" (with the HTTP status) */
class UpstreamError extends Error {
  constructor(api, kind, status) {
    super(`${api} ${kind === 'status' ? `returned ${status}` : kind === 'timeout' ? 'timed out' : 'could not be reached'}`);
    this.api = api;
    this.kind = kind;
    this.status = status;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET a JSON resource.
 *   returns the parsed body, or null on 404
 *   throws UpstreamError on a timeout, a network error, another non-2xx status, or a body that isn't JSON
 * options:
 *   timeoutMs   per attempt
 *   retries     extra attempts (default 0)
 *   retryDelayMs
 *   retryOn     (err) => boolean, which failures are worth another try (default: all)
 *   deadline    a Date.now() value; no attempt runs (or lasts) past it
 */
async function getJson(api, url, { timeoutMs, retries = 0, retryDelayMs = 0, retryOn = () => true, deadline = Infinity } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const left = deadline - Date.now();
    if (left <= 0) throw new UpstreamError(api, 'timeout');
    const limit = Math.min(timeoutMs, left);

    try {
      return await attemptOnce(api, url, limit);
    } catch (err) {
      const again = attempt < retries && retryOn(err) && deadline - Date.now() > retryDelayMs;
      if (!again) throw err;
      await sleep(retryDelayMs);
    }
  }
}

async function attemptOnce(api, url, timeoutMs) {
  let response;
  try {
    response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new UpstreamError(api, err.name === 'TimeoutError' || err.name === 'AbortError' ? 'timeout' : 'network');
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new UpstreamError(api, 'status', response.status);
  try {
    return await response.json();
  } catch {
    throw new UpstreamError(api, 'status', 502);
  }
}

/** Open Library's retry rule: server errors (5xx) and network errors; not timeouts (the 3 s are spent) or 4xx */
const transient = (err) => err.kind === 'network' || (err.kind === 'status' && err.status >= 500);

/** Wikipedia's retry rule: anything but a 4xx answer (its timeout is short: 2 s) */
const notClientError = (err) => !(err.kind === 'status' && err.status < 500);

module.exports = { getJson, UpstreamError, transient, notClientError };
