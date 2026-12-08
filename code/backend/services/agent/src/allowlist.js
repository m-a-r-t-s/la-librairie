// The tool allowlist: the only MCP tools the agent may use.
//
// The MCP server offers more tools than the agent needs. The agent sees and may call only the tools
// listed here, and the loop checks every call against the list again before it runs (the model could
// still ask for a tool it was not shown). Anything else is refused and logged as "blocked".

/** Read-only tools: always allowed. */
export const READ_TOOLS = [
  'search_books',
  'get_book_details',
  'list_my_shelves',
  'get_shelf',
  'get_reading_stats',
  'list_my_recommendations',
];

/** Tools that change the user's data: allowed only with --allow-writes (AGENT_ALLOW_WRITES=true). */
export const WRITE_TOOLS = ['add_book_to_shelf'];

// Never allowed, even with --allow-writes: accept_recommendation and reject_recommendation decide on
// the AI concierge's recommendations, which is the user's call in the app, not the agent's.

/** Returns the set of tool names this run may use. */
export function buildAllowlist({ allowWrites = false } = {}) {
  return new Set(allowWrites ? [...READ_TOOLS, ...WRITE_TOOLS] : READ_TOOLS);
}

export const isWriteTool = (name) => WRITE_TOOLS.includes(name);
