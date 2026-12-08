# Reading agent (bonus)

A goal-driven agent that completes a multi-step task for a reader by using our
[MCP server](../mcp-server)'s tools. You give it a goal in plain words; it loops (the model picks
tools, the agent runs them through MCP, the results go back to the model) until the goal is done or
it hits the step cap.

```
goal ──> model ──tool calls──> allowlist check ──> MCP server ──> gateway ──> our services
           ^                                                                   |
           └──────────────────── tool results (trimmed) ───────────────────────┘
         (repeats at most --max-steps times; every step is logged)
```

It starts the MCP server as a child process over stdio, like any MCP client, so every action is a
REST call through the gateway with the server's JWT (signed in as `MCP_LOGIN`, `reader1` by default).
The agent never talks to the services or the database directly.

## Guardrails

| Guardrail | How |
|---|---|
| Iteration cap | At most `--max-steps` model turns (default 8, `AGENT_MAX_STEPS`, 1–20). The run then stops with status `cap` and exit code 2. |
| Tool allowlist | `src/allowlist.js`. The model only sees allowlisted tools, and every call is checked again before it runs; anything else is refused, logged as `BLOCKED`, and the model is told why. |
| Read-only by default | Read tools: `search_books`, `get_book_details`, `list_my_shelves`, `get_shelf`, `get_reading_stats`, `list_my_recommendations`. `add_book_to_shelf` only with `--allow-writes`. `accept_recommendation` and `reject_recommendation` are never allowed: deciding on the concierge's recommendations is the user's call. |
| Confirmation | Before any change, the agent shows what it wants to do and asks `Allow this change? (y/N)`. Only "y" runs it; "no" (or no terminal to ask) means the call never runs, and the model is told. `--yes` approves without asking, for scripts. |
| Write limit | At most 1 change per run, even with `--allow-writes`. |
| Calls per step | At most 4 tool calls per model turn. |
| Step log | Every step goes to `logs/agent-<runId>.jsonl` (one JSON object per event) and to the terminal: the model turn (tools picked, time, tokens), each tool call (arguments, ok or error, time, result), the user's answer to each confirmation, blocked calls, the end. |

## The model

Same settings as the AI service: with `LLM_API_KEY` set, it uses Groq's OpenAI-compatible API with tool
calling (`LLM_MODEL`, default `openai/gpt-oss-120b`). Groq's free tier allows 8,000 tokens a minute,
so tool results are trimmed before they go back to the model, and on a 429 the agent waits as long as
Groq says and tries again (the log shows `waiting N s`).

Without a key (or with `AI_MOCK=true`, or `--mock`), a **mock planner** stands in for the model. It
answers the way a model does (tool calls, then a final answer) and goes through the same loop,
allowlist, cap and log, but it follows one fixed plan for the demo goal (find a book of a subject that
is not on the user's shelves and add it to a shelf). The real model handles any goal.

## Run it

The stack must be running (`docker compose up` in `code/`).

```
cd code
npm install                                 # once: installs the agent and the MCP server
cd backend/services/agent
cp .env.example .env                        # optional: put your Groq key in LLM_API_KEY
npm run demo                                # the demo goal, may add one book (asks you first)
npm run demo:read-only                      # the same goal, may only look
node src/agent.js "How many pages did I read in 2026, and what is my top subject?"
node src/agent.js "Which books on my Favorites shelf did I rate 5?" --max-steps 4
npm test                                    # 27 tests of the loop and guardrails (no network)
```

Options: `--max-steps N`, `--allow-writes`, `--yes`, `--mock`. The answer is printed on stdout; the step log
on stderr.

## Example run (mock planner)

```
[agent] run 20261207-225919-fbd2: "Find me a fantasy book I have not read yet and add it to my To Read shelf" (mode mock planner, max 8 steps, tools: search_books, list_my_shelves, get_shelf, add_book_to_shelf, get_book_details, get_reading_stats, list_my_recommendations; not allowed: accept_recommendation, reject_recommendation)
[step 1] model -> list_my_shelves, get_reading_stats (0 ms)
[step 1]   list_my_shelves {} -> ok (92 ms) {"shelves":[{"id":1,"name":"Favorites","entryCount":1,...
[step 1]   get_reading_stats {} -> ok (6 ms) {"year":2026,"booksRead":1,"pagesRead":310,...
[step 2] model -> get_shelf, get_shelf, get_shelf (1 ms)
[step 2]   get_shelf {"shelfId":1} -> ok (6 ms) ...
[step 3] model -> search_books (0 ms)
[step 3]   search_books {"subject":"fantasy","limit":10} -> ok (7 ms) ...
[step 4] model -> get_book_details (0 ms)
[step 4]   get_book_details {"workId":"OL45804W"} -> ok (5 ms) ...
[step 5] model -> add_book_to_shelf (0 ms)

  The agent: Adding "The Name of the Wind" by Patrick Rothfuss (2007), workId OL45804W to your "To Read" shelf.
  It wants to call add_book_to_shelf {"shelfId":2,"workId":"OL45804W","status":"wantToRead"}. Allow this change? (y/N) y
[step 5]   user APPROVED add_book_to_shelf {"shelfId":2,"workId":"OL45804W","status":"wantToRead"}
[step 5]   add_book_to_shelf {"shelfId":2,"workId":"OL45804W","status":"wantToRead"} -> ok (6 ms) ...
[step 6] model -> final answer (0 ms)
[agent] done after 6 step(s), 8 tool call(s)

Added "The Name of the Wind" by Patrick Rothfuss (2007), workId OL45804W to your "To Read" shelf as want to read. It matches fantasy (the subject you asked for) and is not on any of your shelves (you have 2 books shelved).
```

## Files

| File | What it does |
|---|---|
| `src/agent.js` | Command line: reads the options, starts the MCP server, runs the loop, prints the answer |
| `src/loop.js` | The loop and its guardrails (`runAgent`) |
| `src/allowlist.js` | Which tools the agent may use |
| `src/llm.js` | Groq client (tool calling, retries) and model selection |
| `src/mockPlanner.js` | The offline stand-in for the model |
| `src/log.js` | The step log (JSONL file and terminal) |
| `test/loop.test.js` | Tests for the loop, cap, allowlist, confirmation, write limit, logging, mock planner and Groq client |
