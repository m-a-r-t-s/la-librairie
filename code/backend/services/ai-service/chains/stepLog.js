// Step logging for the AI chains: one line per step and per tool call, so a request can be
// followed in `docker compose logs ai-service`. Each line has the chain, the user ID and the time
// since the request started:
//   concierge user=1 +412ms tool searchBooks {"subject":"fantasy"} -> 10 books
// It logs tool names and arguments (what the LLM chose to search for), counts and work IDs;
// never the user's request text, notes or token.
const MAX_LENGTH = 80;

const shorten = (text) => (text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text);

function stepLogger(userId, chain = 'concierge') {
  const started = Date.now();
  const log = (message) => console.log(`${chain} user=${userId} +${Date.now() - started}ms ${message}`);
  log.args = (input) => shorten(JSON.stringify(input ?? {}));
  return log;
}

module.exports = { stepLogger };
