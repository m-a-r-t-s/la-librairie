// The agent loop: goal -> (model picks tools -> we run them through MCP -> results go back) -> answer.
//
// Guardrails, all enforced here rather than left to the model:
//   - iteration cap: at most maxSteps model turns, then the run stops (status "cap")
//   - tool allowlist: the model only sees allowlisted tools, and every call is checked again
//   - write limit: at most maxWrites calls that change data (add_book_to_shelf) per run
//   - confirmation: before any change, confirm() asks the user; a "no" means the call never runs
//   - at most MAX_CALLS_PER_STEP tool calls per model turn
//   - every step is logged (model turn, each tool call with its arguments, result and timing)
import { buildAllowlist, isWriteTool } from './allowlist.js';

export const MAX_CALLS_PER_STEP = 4;
export const DEFAULT_MAX_STEPS = 8;
export const MAX_STEPS_LIMIT = 20;
const RESULT_CHARS = 2500; // tool results sent back to the model are trimmed to save tokens

export function systemPrompt({ maxSteps, allowWrites, today }) {
  return [
    'You are the La LibrAIrie reading agent. You complete one goal for the signed-in reader by calling the',
    "library's tools, then you stop.",
    `Today is ${today}.`,
    'Rules:',
    "- Look before you act: read the user's shelves (and reading stats, when they help) before choosing a book.",
    '- Use only ids that a tool returned: shelf ids from list_my_shelves, workIds from search_books or get_shelf. Never guess an id.',
    "- Do not pick a book that is already on one of the user's shelves.",
    allowWrites
      ? "- You may change the user's data only as the goal asks, and add at most one book."
      : '- This run is read-only: you cannot add books. If the goal asks you to add one, say which book you would add and that adding is turned off for this run.',
    '- If a tool returns an error, read it and adjust; do not repeat the same failing call.',
    `- You have at most ${maxSteps} steps (each of your replies is one step). When the goal is done, or cannot be done,`,
    '  reply with a short final answer and no tool call: what you did, the book (title, author, workId), the shelf, and why you picked it.',
  ].join('\n');
}

/** MCP tool definitions -> the OpenAI-compatible "tools" format (Groq uses it too). */
export const toOpenAiTools = (mcpTools) =>
  mcpTools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description ?? '', parameters: t.inputSchema ?? { type: 'object', properties: {} } },
  }));

const DROP_KEYS = new Set(['coverUrl', 'coverId', 'createdAt', 'updatedAt', 'addedAt']);

// Lists inside an item (a book's subjects, authors) keep at most 5 entries; the outer lists keep `items`
function slim(value, items, depth = 0) {
  if (Array.isArray(value)) return value.slice(0, depth > 1 ? Math.min(items, 5) : items).map((v) => slim(v, items, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !DROP_KEYS.has(k)).map(([k, v]) => [k, slim(v, items, depth + 1)]));
  }
  if (typeof value === 'string' && value.length > 300) return `${value.slice(0, 300)}...`;
  return value;
}

/**
 * Shortens a tool result for the model: drops cover/timestamp fields, long text and long lists.
 * JSON stays valid JSON: if it is still too long, lists keep fewer items (12, 6, 3, then 1; 12 so a year of monthly stats stays whole).
 */
export function compactResult(text) {
  let data;
  try { data = JSON.parse(text); } catch { /* not JSON (an error message) */ }
  if (data !== undefined) {
    for (const items of [12, 6, 3, 1]) {
      const out = JSON.stringify(slim(data, items));
      if (out.length <= RESULT_CHARS) return out;
    }
  }
  return text.length > RESULT_CHARS ? `${text.slice(0, RESULT_CHARS)}... (trimmed)` : text;
}

const resultText = (res) => (res.content ?? []).map((c) => c.text ?? '').join('\n');

/**
 * Runs one goal to completion or to the cap.
 *   llm: { name, chat({ messages, tools }) -> { content, tool_calls, usage? } }
 *   mcp: { listTools(), callTool({ name, arguments }) }   (an MCP Client, or a fake in the tests)
 *   log: from createLogger()
 *   confirm: async ({ tool, args, reason }) -> true/false, asked before every call that changes data
 *            (the command line asks in the terminal; without confirm, allowWrites alone allows it)
 * Returns { status: 'done' | 'cap' | 'error', answer, steps, toolCalls, writes }.
 */
export async function runAgent({
  goal, llm, mcp, log,
  allowWrites = false, maxSteps = DEFAULT_MAX_STEPS, maxWrites = 1, confirm = null,
  today = new Date().toISOString().slice(0, 10),
}) {
  if (!goal?.trim()) throw new Error('Give the agent a goal.');
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > MAX_STEPS_LIMIT) {
    throw new Error(`maxSteps must be a whole number from 1 to ${MAX_STEPS_LIMIT}.`);
  }

  const allowlist = buildAllowlist({ allowWrites });
  const { tools: offered } = await mcp.listTools();
  const visible = offered.filter((t) => allowlist.has(t.name));
  const tools = toOpenAiTools(visible);
  log({
    event: 'start', goal, mode: llm.name, maxSteps, allowWrites,
    allowedTools: visible.map((t) => t.name),
    hiddenTools: offered.filter((t) => !allowlist.has(t.name)).map((t) => t.name),
  });

  const messages = [
    { role: 'system', content: systemPrompt({ maxSteps, allowWrites, today }) },
    { role: 'user', content: goal },
  ];
  let toolCalls = 0;
  let writes = 0;

  // Asks the user before a change and logs the answer; an error while asking counts as "no"
  const confirmWrite = async ({ step, name, args, reason }) => {
    let approved = false;
    try { approved = (await confirm({ tool: name, args, reason: reason || '' })) === true; } catch { approved = false; }
    log({ event: 'confirm', step, tool: name, args, approved });
    return approved;
  };

  for (let step = 1; step <= maxSteps; step++) {
    const started = Date.now();
    let reply;
    try {
      reply = await llm.chat({ messages, tools });
    } catch (err) {
      log({ event: 'error', step, message: err.message });
      return { status: 'error', answer: null, error: err.message, steps: step, toolCalls, writes };
    }
    const calls = reply.tool_calls ?? [];
    log({
      event: 'llm', step, ms: Date.now() - started,
      toolCalls: calls.map((c) => c.function?.name),
      ...(reply.usage && { tokens: { prompt: reply.usage.prompt_tokens, completion: reply.usage.completion_tokens } }),
    });

    if (calls.length === 0) {
      const answer = (reply.content ?? '').trim() || '(the model ended without an answer)';
      log({ event: 'final', step, steps: step, toolCalls, writes, answer });
      return { status: 'done', answer, steps: step, toolCalls, writes };
    }

    messages.push({ role: 'assistant', content: reply.content || null, tool_calls: calls });

    for (const [i, call] of calls.entries()) {
      const name = call.function?.name ?? '';
      let args = {};
      let content;
      try {
        args = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        content = 'Error: the arguments were not valid JSON. Send a JSON object.';
      }

      const refuse = (reason) => {
        log({ event: 'blocked', step, tool: name, args, reason });
        return `Error: ${reason}`;
      };

      if (content) {
        log({ event: 'tool', step, tool: name, args: call.function?.arguments, ok: false, ms: 0, result: content });
      } else if (i >= MAX_CALLS_PER_STEP) {
        content = refuse(`at most ${MAX_CALLS_PER_STEP} tool calls per step; this call was skipped. Call it again in the next step if you still need it.`);
      } else if (!allowlist.has(name)) {
        content = refuse(`the tool "${name}" is not allowed for this agent. Allowed tools: ${[...allowlist].join(', ')}.`);
      } else if (isWriteTool(name) && writes >= maxWrites) {
        content = refuse(`this run may change the user's data at most ${maxWrites} time(s), and that limit is reached.`);
      } else if (isWriteTool(name) && confirm && !(await confirmWrite({ step, name, args, reason: reply.content }))) {
        content = refuse('the user said no to this change. Do not try it again; tell the user what you would have done.');
      } else {
        const t0 = Date.now();
        let ok = false;
        try {
          const res = await mcp.callTool({ name, arguments: args });
          content = resultText(res);
          ok = !res.isError;
        } catch (err) {
          content = `Error: the tool call failed (${err.message}).`;
        }
        toolCalls += 1;
        if (ok && isWriteTool(name)) writes += 1;
        log({ event: 'tool', step, tool: name, args, ok, ms: Date.now() - t0, result: content.slice(0, 300) });
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: compactResult(content) });
    }
  }

  const answer = `I stopped after ${maxSteps} steps without finishing the goal. Try a simpler goal or a higher --max-steps.`;
  log({ event: 'cap', maxSteps, toolCalls, writes });
  return { status: 'cap', answer, steps: maxSteps, toolCalls, writes };
}
