// The La LibrAIrie reading agent (command line).
//
//   node src/agent.js "<goal>" [--max-steps N] [--allow-writes] [--yes] [--mock]
//   npm run demo              (the demo goal, allowed to add one book)
//   npm run demo:read-only    (the same goal; the agent may only look)
//
// It starts our MCP server (../mcp-server) as a child process over stdio, so it uses the same tools
// any MCP client sees, signed in as MCP_LOGIN. Each run is logged to logs/agent-<runId>.jsonl.
import './env.js';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createInterface as createPrompt } from 'node:readline/promises';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { runAgent, DEFAULT_MAX_STEPS, MAX_STEPS_LIMIT } from './loop.js';
import { createLogger } from './log.js';
import { createLlm } from './llm.js';

const AGENT_DIR = fileURLToPath(new URL('..', import.meta.url));
const USAGE = `Usage: node src/agent.js "<goal>" [--max-steps N] [--allow-writes] [--yes] [--mock]

  --max-steps N    iteration cap: at most N model turns (1-${MAX_STEPS_LIMIT}, default ${DEFAULT_MAX_STEPS} or AGENT_MAX_STEPS)
  --allow-writes   let the agent add one book to a shelf, after you confirm it (default: read-only,
                   or AGENT_ALLOW_WRITES=true)
  --yes            approve that change without asking (for scripts; without a terminal and
                   without --yes, every change is declined)
  --mock           use the mock planner even if LLM_API_KEY is set

Example: node src/agent.js "Find me a fantasy book I have not read yet and add it to my To Read shelf" --allow-writes`;

function parseArgs(argv, env) {
  const opts = {
    goal: [],
    maxSteps: Number(env.AGENT_MAX_STEPS || DEFAULT_MAX_STEPS),
    allowWrites: env.AGENT_ALLOW_WRITES === 'true',
    yes: false,
    mock: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--allow-writes') opts.allowWrites = true;
    else if (a === '--mock') opts.mock = true;
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else if (a === '--max-steps') opts.maxSteps = Number(argv[++i]);
    else if (a.startsWith('--max-steps=')) opts.maxSteps = Number(a.split('=')[1]);
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else opts.goal.push(a);
  }
  opts.goal = opts.goal.join(' ').trim();
  return opts;
}

// Only what the MCP server needs: its own .env covers the rest, and the LLM key stays with the agent.
function serverEnv(env) {
  const keys = ['API_URL', 'MCP_LOGIN', 'MCP_PASSWORD', 'MCP_TIMEOUT_MS'];
  return Object.fromEntries(keys.filter((k) => env[k]).map((k) => [k, env[k]]));
}

// Asks in the terminal before any change. Only "y" or "yes" approves it.
async function askUser({ tool, args, reason }) {
  if (!process.stdin.isTTY) {
    process.stderr.write(`  No terminal to ask for confirmation, so ${tool} was declined (add --yes to approve it).\n`);
    return false;
  }
  const rl = createPrompt({ input: process.stdin, output: process.stderr });
  try {
    if (reason) process.stderr.write(`\n  The agent: ${reason}\n`);
    const answer = await rl.question(`  It wants to call ${tool} ${JSON.stringify(args)}. Allow this change? (y/N) `);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function connectMcp(serverPath) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd: dirname(dirname(serverPath)),
    env: serverEnv(process.env),
    stderr: 'pipe',
  });
  // The server logs each tool call on stderr ("[mcp] ..."); our own log covers that, so show only the rest
  createInterface({ input: transport.stderr }).on('line', (line) => {
    if (!line.startsWith('[mcp] ') || process.env.AGENT_DEBUG === 'true') process.stderr.write(`  [mcp-server] ${line}\n`);
  });
  const client = new Client({ name: 'la-librairie-agent', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2), process.env);
  if (opts.help || !opts.goal) {
    console.error(USAGE);
    process.exit(opts.help ? 0 : 1);
  }

  const runId = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) +
    `-${Math.random().toString(36).slice(2, 6)}`;
  const log = createLogger({ runId, file: join(AGENT_DIR, 'logs', `agent-${runId}.jsonl`) });
  const llm = createLlm({ mock: opts.mock, onWait: ({ reason, seconds }) => log({ event: 'wait', reason, seconds }) });
  const serverPath = resolve(AGENT_DIR, process.env.MCP_SERVER || '../mcp-server/src/server.js');

  let mcp;
  try {
    mcp = await connectMcp(serverPath);
  } catch (err) {
    console.error(`Could not start the MCP server (${serverPath}): ${err.message}. Did you run "npm install" in code/?`);
    process.exit(1);
  }

  try {
    const result = await runAgent({
      goal: opts.goal, llm, mcp, log, allowWrites: opts.allowWrites, maxSteps: opts.maxSteps,
      confirm: opts.yes ? async () => true : askUser,
    });
    console.log(`\n${result.answer ?? `The run failed: ${result.error}`}\n`);
    console.error(`[agent] status ${result.status}, ${result.steps} step(s), ${result.toolCalls} tool call(s), ` +
      `${result.writes} change(s). Log: ${log.file}`);
    process.exitCode = result.status === 'done' ? 0 : result.status === 'cap' ? 2 : 1;
  } catch (err) {
    console.error(`[agent] ${err.message}`);
    process.exitCode = 1;
  } finally {
    await mcp.close();
  }
}

main().catch((err) => {
  console.error(`[agent] ${err.message}`);
  process.exitCode = 1;
});
