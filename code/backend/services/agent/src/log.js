// Step logging: every step of a run is written twice.
//   - one JSON line per event in logs/agent-<runId>.jsonl (for the report, or to replay a run)
//   - one readable line on stderr, so you can watch the agent work
// stdout is kept for the final answer only.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const short = (value, max = 160) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

function readable(e) {
  const step = e.step === undefined ? '' : `[step ${e.step}] `;
  switch (e.event) {
    case 'start':
      return `[agent] run ${e.runId}: "${e.goal}" (mode ${e.mode}, max ${e.maxSteps} steps, tools: ${e.allowedTools.join(', ')}` +
        `${e.hiddenTools?.length ? `; not allowed: ${e.hiddenTools.join(', ')}` : ''})`;
    case 'llm':
      return `${step}model -> ${e.toolCalls.length ? e.toolCalls.join(', ') : 'final answer'} (${e.ms} ms` +
        `${e.tokens ? `, ${e.tokens.prompt} + ${e.tokens.completion} tokens` : ''})`;
    case 'tool':
      return `${step}  ${e.tool} ${short(e.args, 100)} -> ${e.ok ? 'ok' : 'error'} (${e.ms} ms) ${short(e.result)}`;
    case 'blocked':
      return `${step}  BLOCKED ${e.tool} ${short(e.args, 100)}: ${e.reason}`;
    case 'final':
      return `[agent] done after ${e.steps} step(s), ${e.toolCalls} tool call(s)`;
    case 'cap':
      return `[agent] STOPPED: reached the cap of ${e.maxSteps} steps without a final answer`;
    case 'confirm':
      return `${step}  user ${e.approved ? 'APPROVED' : 'DECLINED'} ${e.tool} ${short(e.args, 100)}`;
    case 'wait':
      return `[agent] model API: ${e.reason}, waiting ${e.seconds} s and trying again`;
    case 'error':
      return `${step}ERROR ${e.message}`;
    default:
      return `${step}${e.event} ${short(e)}`;
  }
}

/**
 * Creates a logger. file: the JSONL path (null to skip the file, as in the tests).
 * Every entry gets a timestamp and the run id. Returns log(entry), with log.entries kept in memory.
 */
export function createLogger({ runId, file = null, stream = process.stderr } = {}) {
  if (file) mkdirSync(dirname(file), { recursive: true });
  const entries = [];
  const log = (entry) => {
    const e = { ts: new Date().toISOString(), runId, ...entry };
    entries.push(e);
    if (file) appendFileSync(file, `${JSON.stringify(e)}\n`);
    if (stream) stream.write(`${readable(e)}\n`);
    return e;
  };
  log.entries = entries;
  log.file = file;
  return log;
}
