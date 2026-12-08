// Tests for the agent loop and its guardrails, with a fake MCP server and a fake (or mock) model.
// Run: npm test   (no network, no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, toOpenAiTools, compactResult, MAX_CALLS_PER_STEP } from '../src/loop.js';
import { buildAllowlist } from '../src/allowlist.js';
import { createLogger } from '../src/log.js';
import { createMockLlm } from '../src/mockPlanner.js';
import { createGroqLlm } from '../src/llm.js';

// ----- fakes -----

const SHELVES = {
  1: { id: 1, name: 'Favorites', entries: [{ workId: 'OL27482W', status: 'read', book: { title: 'The Hobbit' } }] },
  2: { id: 2, name: 'To Read', entries: [{ workId: 'OL1W', status: 'wantToRead', book: { title: 'Already Here' } }] },
  3: { id: 3, name: 'Book Club', entries: [] },
};

/** A fake MCP client: the same tool names as our server, canned answers, and a record of every call. */
function fakeMcp({ failAdd = false } = {}) {
  const names = ['search_books', 'list_my_shelves', 'get_shelf', 'add_book_to_shelf', 'get_book_details',
    'get_reading_stats', 'list_my_recommendations', 'accept_recommendation', 'reject_recommendation'];
  const calls = [];
  const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], isError: false });
  const error = (text) => ({ content: [{ type: 'text', text }], isError: true });
  return {
    calls,
    async listTools() {
      return { tools: names.map((name) => ({ name, description: `${name} tool`, inputSchema: { type: 'object', properties: {} } })) };
    },
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      switch (name) {
        case 'list_my_shelves':
          return ok({ shelves: Object.values(SHELVES).map(({ id, name: n, entries }) => ({ id, name: n, entryCount: entries.length })) });
        case 'get_shelf':
          return SHELVES[args.shelfId] ? ok(SHELVES[args.shelfId]) : error('Error 404 (not found): No shelf found');
        case 'get_reading_stats':
          return ok({ year: 2026, booksRead: 1, topSubjects: [{ subject: 'Fantasy', count: 1 }], monthly: [] });
        case 'search_books':
          return ok({ count: 3, results: [
            { workId: 'OL1W', title: 'Already Here', authors: ['A'], coverUrl: 'https://x/1.jpg' },
            { workId: 'OL27482W', title: 'The Hobbit', authors: ['J.R.R. Tolkien'] },
            { workId: 'OL45804W', title: 'The Name of the Wind', authors: ['Patrick Rothfuss'], firstPublishYear: 2007 },
          ] });
        case 'get_book_details':
          return ok({ workId: args.workId, title: 'The Name of the Wind', authors: ['Patrick Rothfuss'], pageCount: 662, description: 'x'.repeat(1000) });
        case 'add_book_to_shelf':
          return failAdd ? error('Error 409 (conflict): The book is already on this shelf.') : ok({ shelfId: args.shelfId, workId: args.workId, status: args.status });
        default:
          return ok({});
      }
    },
  };
}

let n = 0;
const toolCall = (name, args = {}) => ({ id: `call_${++n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } });

/** A fake model that replies from a script, and keeps what it was sent. */
function scriptedLlm(replies) {
  const seen = [];
  return {
    name: 'scripted',
    seen,
    async chat({ messages, tools }) {
      seen.push({ messages: structuredClone(messages), tools });
      return replies[seen.length - 1] ?? { content: 'done', tool_calls: [] };
    },
  };
}

const quietLog = () => createLogger({ runId: 'test', stream: null });

// ----- the loop -----

test('completes a multi-step goal: tool results go back to the model, then a final answer ends the run', async () => {
  const mcp = fakeMcp();
  const llm = scriptedLlm([
    { content: '', tool_calls: [toolCall('list_my_shelves')] },
    { content: '', tool_calls: [toolCall('get_shelf', { shelfId: 2 })] },
    { content: 'Your To Read shelf has 1 book: Already Here.', tool_calls: [] },
  ]);
  const log = quietLog();
  const result = await runAgent({ goal: 'What is on my To Read shelf?', llm, mcp, log });

  assert.equal(result.status, 'done');
  assert.equal(result.steps, 3);
  assert.equal(result.toolCalls, 2);
  assert.match(result.answer, /Already Here/);
  assert.deepEqual(mcp.calls.map((c) => c.name), ['list_my_shelves', 'get_shelf']);
  assert.deepEqual(mcp.calls[1].args, { shelfId: 2 });
  // the model's third turn saw both tool results, matched to its tool call ids
  const last = llm.seen[2].messages;
  const toolMessages = last.filter((m) => m.role === 'tool');
  assert.equal(toolMessages.length, 2);
  assert.match(toolMessages[1].content, /Already Here/);
  assert.equal(toolMessages[0].tool_call_id, last[2].tool_calls[0].id);
});

test('logs every step: start, each model turn, each tool call with its arguments and result, and the end', async () => {
  const log = quietLog();
  const llm = scriptedLlm([{ content: '', tool_calls: [toolCall('get_shelf', { shelfId: 1 })] }, { content: 'ok', tool_calls: [] }]);
  await runAgent({ goal: 'g', llm, mcp: fakeMcp(), log });

  assert.deepEqual(log.entries.map((e) => e.event), ['start', 'llm', 'tool', 'llm', 'final']);
  const tool = log.entries[2];
  assert.equal(tool.step, 1);
  assert.equal(tool.tool, 'get_shelf');
  assert.deepEqual(tool.args, { shelfId: 1 });
  assert.equal(tool.ok, true);
  assert.equal(typeof tool.ms, 'number');
  assert.match(tool.result, /The Hobbit/);
  assert.ok(log.entries.every((e) => e.runId === 'test' && e.ts));
});

test('iteration cap: stops after maxSteps model turns even if the model keeps calling tools', async () => {
  const llm = { name: 'loops forever', chat: async () => ({ content: '', tool_calls: [toolCall('list_my_shelves')] }) };
  const log = quietLog();
  const result = await runAgent({ goal: 'g', llm, mcp: fakeMcp(), log, maxSteps: 3 });

  assert.equal(result.status, 'cap');
  assert.equal(result.steps, 3);
  assert.equal(result.toolCalls, 3);
  assert.equal(log.entries.filter((e) => e.event === 'llm').length, 3);
  assert.equal(log.entries.at(-1).event, 'cap');
});

test('rejects a maxSteps outside 1-20', async () => {
  for (const maxSteps of [0, 21, 2.5]) {
    await assert.rejects(runAgent({ goal: 'g', llm: scriptedLlm([]), mcp: fakeMcp(), log: quietLog(), maxSteps }), /maxSteps/);
  }
});

// ----- the allowlist -----

test('the model only sees allowlisted tools: read-only by default, add_book_to_shelf only with allowWrites', async () => {
  const readOnly = scriptedLlm([]);
  await runAgent({ goal: 'g', llm: readOnly, mcp: fakeMcp(), log: quietLog() });
  const seen = readOnly.seen[0].tools.map((t) => t.function.name);
  assert.ok(seen.includes('search_books') && seen.includes('get_reading_stats'));
  assert.ok(!seen.includes('add_book_to_shelf'));
  assert.ok(!seen.includes('accept_recommendation') && !seen.includes('reject_recommendation'));

  const writes = scriptedLlm([]);
  await runAgent({ goal: 'g', llm: writes, mcp: fakeMcp(), log: quietLog(), allowWrites: true });
  const seenWithWrites = writes.seen[0].tools.map((t) => t.function.name);
  assert.ok(seenWithWrites.includes('add_book_to_shelf'));
  assert.ok(!seenWithWrites.includes('accept_recommendation'));
});

test('a call to a tool outside the allowlist is blocked, logged, and never reaches the MCP server', async () => {
  const mcp = fakeMcp();
  const log = quietLog();
  const llm = scriptedLlm([
    { content: '', tool_calls: [toolCall('accept_recommendation', { recommendationId: 1, shelfId: 2 }), toolCall('add_book_to_shelf', { shelfId: 2, workId: 'OL45804W' })] },
    { content: 'I cannot do that here.', tool_calls: [] },
  ]);
  const result = await runAgent({ goal: 'accept my recommendation', llm, mcp, log });

  assert.equal(result.status, 'done');
  assert.equal(mcp.calls.length, 0);
  const blocked = log.entries.filter((e) => e.event === 'blocked');
  assert.deepEqual(blocked.map((e) => e.tool), ['accept_recommendation', 'add_book_to_shelf']);
  // the model is told why, so it can adjust
  const toolMessages = llm.seen[1].messages.filter((m) => m.role === 'tool');
  assert.match(toolMessages[0].content, /not allowed for this agent/);
});

test('write limit: with allowWrites, only one change per run', async () => {
  const mcp = fakeMcp();
  const log = quietLog();
  const llm = scriptedLlm([
    { content: '', tool_calls: [toolCall('add_book_to_shelf', { shelfId: 2, workId: 'OL45804W' })] },
    { content: '', tool_calls: [toolCall('add_book_to_shelf', { shelfId: 3, workId: 'OL45804W' })] },
    { content: 'done', tool_calls: [] },
  ]);
  const result = await runAgent({ goal: 'g', llm, mcp, log, allowWrites: true });

  assert.equal(result.writes, 1);
  assert.equal(mcp.calls.filter((c) => c.name === 'add_book_to_shelf').length, 1);
  assert.match(log.entries.find((e) => e.event === 'blocked').reason, /at most 1/);
});

test('confirmation: the user is asked before a change; "yes" runs it and the answer is logged', async () => {
  const mcp = fakeMcp();
  const log = quietLog();
  const asked = [];
  const llm = scriptedLlm([
    { content: 'Adding it to To Read.', tool_calls: [toolCall('add_book_to_shelf', { shelfId: 2, workId: 'OL45804W' })] },
    { content: 'done', tool_calls: [] },
  ]);
  const result = await runAgent({ goal: 'g', llm, mcp, log, allowWrites: true, confirm: async (q) => { asked.push(q); return true; } });

  assert.deepEqual(asked, [{ tool: 'add_book_to_shelf', args: { shelfId: 2, workId: 'OL45804W' }, reason: 'Adding it to To Read.' }]);
  assert.equal(result.writes, 1);
  assert.equal(mcp.calls.length, 1);
  assert.equal(log.entries.find((e) => e.event === 'confirm').approved, true);
});

test('confirmation: "no" (or an error while asking) means the change never runs, and the model is told', async () => {
  for (const confirm of [async () => false, async () => { throw new Error('no terminal'); }]) {
    const mcp = fakeMcp();
    const log = quietLog();
    const llm = scriptedLlm([
      { content: '', tool_calls: [toolCall('add_book_to_shelf', { shelfId: 2, workId: 'OL45804W' })] },
      { content: 'OK, I did not add it.', tool_calls: [] },
    ]);
    const result = await runAgent({ goal: 'g', llm, mcp, log, allowWrites: true, confirm });

    assert.equal(mcp.calls.length, 0);
    assert.equal(result.writes, 0);
    assert.equal(log.entries.find((e) => e.event === 'confirm').approved, false);
    assert.match(llm.seen[1].messages.at(-1).content, /said no/);
  }
});

test('confirmation is only asked for changes, never for read tools', async () => {
  let asked = 0;
  const llm = scriptedLlm([{ content: '', tool_calls: [toolCall('list_my_shelves'), toolCall('get_shelf', { shelfId: 1 })] }, { content: 'ok', tool_calls: [] }]);
  await runAgent({ goal: 'g', llm, mcp: fakeMcp(), log: quietLog(), allowWrites: true, confirm: async () => { asked += 1; return true; } });
  assert.equal(asked, 0);
});

test(`at most ${MAX_CALLS_PER_STEP} tool calls run per step; extra calls get an answer but do not run`, async () => {
  const mcp = fakeMcp();
  const many = Array.from({ length: MAX_CALLS_PER_STEP + 2 }, (_, i) => toolCall('get_shelf', { shelfId: (i % 3) + 1 }));
  const llm = scriptedLlm([{ content: '', tool_calls: many }, { content: 'ok', tool_calls: [] }]);
  await runAgent({ goal: 'g', llm, mcp, log: quietLog() });

  assert.equal(mcp.calls.length, MAX_CALLS_PER_STEP);
  // every tool call id still gets a tool message (the API requires one per call)
  assert.equal(llm.seen[1].messages.filter((m) => m.role === 'tool').length, many.length);
});

test('a tool error and invalid JSON arguments go back to the model as text; the run goes on', async () => {
  const llm = scriptedLlm([
    { content: '', tool_calls: [toolCall('get_shelf', { shelfId: 99 }), { id: 'bad', type: 'function', function: { name: 'get_shelf', arguments: '{shelfId:' } }] },
    { content: 'That shelf does not exist.', tool_calls: [] },
  ]);
  const result = await runAgent({ goal: 'g', llm, mcp: fakeMcp(), log: quietLog() });
  assert.equal(result.status, 'done');
  const [notFound, badJson] = llm.seen[1].messages.filter((m) => m.role === 'tool');
  assert.match(notFound.content, /404/);
  assert.match(badJson.content, /not valid JSON/);
});

test('a model API failure ends the run with status error, logged', async () => {
  const llm = { name: 'down', chat: async () => { throw new Error('The model API returned 500'); } };
  const log = quietLog();
  const result = await runAgent({ goal: 'g', llm, mcp: fakeMcp(), log });
  assert.equal(result.status, 'error');
  assert.equal(log.entries.at(-1).event, 'error');
});

// ----- helpers -----

test('toOpenAiTools turns MCP tool definitions into function tools', () => {
  const [tool] = toOpenAiTools([{ name: 'get_shelf', description: 'One shelf', inputSchema: { type: 'object', properties: { shelfId: { type: 'integer' } }, required: ['shelfId'] } }]);
  assert.deepEqual(tool, { type: 'function', function: { name: 'get_shelf', description: 'One shelf', parameters: { type: 'object', properties: { shelfId: { type: 'integer' } }, required: ['shelfId'] } } });
});

test('compactResult drops cover and timestamp fields and shortens long text; error text is kept', () => {
  const out = JSON.parse(compactResult(JSON.stringify({ title: 'T', coverUrl: 'u', addedAt: 'd', description: 'x'.repeat(1000) })));
  assert.deepEqual(Object.keys(out), ['title', 'description']);
  assert.ok(out.description.length < 410);
  assert.equal(compactResult('Error 404 (not found): x'), 'Error 404 (not found): x');
});

// Like a real Open Library search: 10 books with many long subjects (about 5,000 characters)
const longSearch = () => ({
  query: { subject: 'fantasy', limit: 10 }, count: 10, source: 'openlibrary',
  results: Array.from({ length: 10 }, (_, i) => ({
    workId: `OL${8400950 + i}W`, title: `Fantasy Book ${i}`, authors: ['Some Author'], firstPublishYear: 2001, pageCount: 500,
    subjects: Array.from({ length: 10 }, (_, j) => `Fiction, fantasy, subject number ${j}`),
  })),
});

test('compactResult keeps a long result valid JSON by keeping fewer items, never cut mid-text', () => {
  const text = JSON.stringify(longSearch());
  assert.ok(text.length > 2500);
  const out = compactResult(text);
  assert.ok(out.length <= 2500);
  const data = JSON.parse(out); // throws if the JSON was cut
  assert.ok(data.results.length >= 3);
  assert.ok(data.results.every((b) => b.workId && b.subjects.length <= 5));
});

test('compactResult keeps all 12 months of reading stats', () => {
  const stats = { year: 2026, monthly: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, booksRead: 0, pagesRead: 0 })) };
  assert.equal(JSON.parse(compactResult(JSON.stringify(stats))).monthly.length, 12);
});

test('mock planner works with real-sized search results', async () => {
  const mcp = fakeMcp();
  const search = mcp.callTool.bind(mcp);
  mcp.callTool = async (req) => (req.name === 'search_books'
    ? (mcp.calls.push({ name: req.name, args: req.arguments }), { content: [{ type: 'text', text: JSON.stringify(longSearch()) }], isError: false })
    : search(req));
  const result = await runAgent({
    goal: 'Find me a fantasy book I have not read yet and add it to my To Read shelf', llm: createMockLlm(), mcp, log: quietLog(), allowWrites: true,
  });
  assert.equal(result.status, 'done');
  assert.deepEqual(mcp.calls.at(-1), { name: 'add_book_to_shelf', args: { shelfId: 2, workId: 'OL8400950W', status: 'wantToRead' } });
});

test('buildAllowlist never includes accept/reject_recommendation', () => {
  for (const allowWrites of [false, true]) {
    const list = buildAllowlist({ allowWrites });
    assert.ok(!list.has('accept_recommendation') && !list.has('reject_recommendation'));
  }
});

// ----- the mock planner, through the real loop -----

test('mock planner with writes: reads shelves and stats, skips books already shelved, adds one to To Read', async () => {
  const mcp = fakeMcp();
  const log = quietLog();
  const result = await runAgent({
    goal: 'Find me a fantasy book I have not read yet and add it to my To Read shelf',
    llm: createMockLlm(), mcp, log, allowWrites: true,
  });

  assert.equal(result.status, 'done');
  assert.deepEqual(mcp.calls.map((c) => c.name), [
    'list_my_shelves', 'get_reading_stats', 'get_shelf', 'get_shelf', 'get_shelf', 'search_books', 'get_book_details', 'add_book_to_shelf',
  ]);
  assert.deepEqual(mcp.calls.at(-1).args, { shelfId: 2, workId: 'OL45804W', status: 'wantToRead' });
  assert.match(result.answer, /Added "The Name of the Wind" by Patrick Rothfuss .* "To Read"/);
  assert.equal(result.steps, 6);
});

test('mock planner read-only: picks the same book but does not add it, and says why', async () => {
  const mcp = fakeMcp();
  const result = await runAgent({
    goal: 'Find me a fantasy book I have not read yet and add it to my To Read shelf',
    llm: createMockLlm(), mcp, log: quietLog(),
  });
  assert.equal(result.status, 'done');
  assert.ok(!mcp.calls.some((c) => c.name === 'add_book_to_shelf'));
  assert.match(result.answer, /The Name of the Wind.*read-only/);
});

test('mock planner: when the user says no, it names the book and says it did not add it', async () => {
  const mcp = fakeMcp();
  let reason;
  const result = await runAgent({
    goal: 'Find me a fantasy book I have not read yet and add it to my To Read shelf', llm: createMockLlm(), mcp, log: quietLog(),
    allowWrites: true, confirm: async (q) => { reason = q.reason; return false; },
  });
  assert.match(reason, /The Name of the Wind/);
  assert.ok(!mcp.calls.some((c) => c.name === 'add_book_to_shelf'));
  assert.match(result.answer, /The Name of the Wind.*You said no/);
});

test('mock planner reports a failed add instead of claiming success', async () => {
  const result = await runAgent({
    goal: 'Find me a fantasy book and add it to my To Read shelf', llm: createMockLlm(), mcp: fakeMcp({ failAdd: true }), log: quietLog(), allowWrites: true,
  });
  assert.match(result.answer, /failed: Error 409/);
});

test('mock planner stops at the cap like any model', async () => {
  const result = await runAgent({ goal: 'Find me a fantasy book', llm: createMockLlm(), mcp: fakeMcp(), log: quietLog(), maxSteps: 2 });
  assert.equal(result.status, 'cap');
});

// ----- the Groq client (fake fetch, no network) -----

const response = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test('Groq client sends model, tools and key, and returns the tool calls', async () => {
  let sent;
  const llm = createGroqLlm({
    apiKey: 'k', model: 'openai/gpt-oss-120b', baseUrl: 'https://api.groq.com/openai/v1',
    fetchImpl: async (url, init) => { sent = { url, init }; return response(200, { choices: [{ message: { content: null, tool_calls: [toolCall('list_my_shelves')] } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }); },
  });
  const reply = await llm.chat({ messages: [{ role: 'user', content: 'hi' }], tools: [] });
  assert.equal(sent.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(sent.init.headers.Authorization, 'Bearer k');
  const body = JSON.parse(sent.init.body);
  assert.equal(body.model, 'openai/gpt-oss-120b');
  assert.equal(body.reasoning_effort, 'low');
  assert.equal(reply.tool_calls[0].function.name, 'list_my_shelves');
  assert.equal(reply.usage.prompt_tokens, 10);
});

test('Groq client waits on 429 as retry-after says, then succeeds', async () => {
  const waits = [];
  let attempts = 0;
  const llm = createGroqLlm({
    apiKey: 'k', model: 'm', baseUrl: 'https://x',
    wait: async (ms) => waits.push(ms),
    fetchImpl: async () => (++attempts === 1 ? response(429, { error: 'rate limit' }, { 'retry-after': '3' }) : response(200, { choices: [{ message: { content: 'hi' } }] })),
  });
  const reply = await llm.chat({ messages: [], tools: [] });
  assert.equal(reply.content, 'hi');
  assert.deepEqual(waits, [3000]);
});

test('Groq client gives a clear error for a bad key', async () => {
  const llm = createGroqLlm({ apiKey: 'bad', model: 'm', baseUrl: 'https://x', fetchImpl: async () => response(401, { error: 'Invalid API Key' }) });
  await assert.rejects(llm.chat({ messages: [], tools: [] }), /LLM_API_KEY/);
});
