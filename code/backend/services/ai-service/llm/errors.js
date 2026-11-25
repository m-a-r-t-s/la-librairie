// Thrown by a live LLM client when the provider is down, slow or rate-limited (HTTP 429).
// The concierge catches it and finishes the request with the mock client ("fallback" mode).
class ProviderUnavailableError extends Error {
  constructor(message, { status, retryAfter } = {}) {
    super(message);
    this.name = 'ProviderUnavailableError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

module.exports = { ProviderUnavailableError };
