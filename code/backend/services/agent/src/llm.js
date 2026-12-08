// The model behind the agent. Same settings as the AI service (ai-service/config.js):
//   LLM_API_KEY  set: Groq's OpenAI-compatible chat API with tool calling
//   no key, or AI_MOCK=true: the scripted mock planner (src/mockPlanner.js), so the agent runs offline
import { createMockLlm } from './mockPlanner.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function llmConfig(env = process.env) {
  return {
    apiKey: env.LLM_API_KEY || '',
    mock: env.AI_MOCK === 'true' || !env.LLM_API_KEY,
    model: env.LLM_MODEL || 'openai/gpt-oss-120b',
    baseUrl: (env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
    timeoutMs: Number(env.LLM_TIMEOUT_MS || 30000),
  };
}

/**
 * Groq chat completions with tools. Groq's free tier allows 30 requests and 8,000 tokens a minute,
 * so a 429 is expected on longer runs: we wait as long as Groq's retry-after header says (at most
 * 30 s) and try again, up to 4 times. 5xx and timeouts are retried the same way.
 */
export function createGroqLlm({ apiKey, model, baseUrl, timeoutMs = 30000, fetchImpl = fetch, wait = sleep, onWait = () => {} }) {
  const url = `${baseUrl}/chat/completions`;
  const RETRIES = 4;

  return {
    name: `groq ${model}`,
    async chat({ messages, tools }) {
      const body = {
        model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.3,
        ...(model.startsWith('openai/gpt-oss') && { reasoning_effort: 'low' }),
      };
      for (let attempt = 0; ; attempt++) {
        let r;
        try {
          r = await fetchImpl(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (err) {
          if (attempt < RETRIES) { onWait({ reason: 'timeout', seconds: 2 }); await wait(2000); continue; }
          throw new Error(`The model API did not answer (${err.name === 'TimeoutError' ? `no answer within ${timeoutMs} ms` : err.message}).`);
        }

        if (r.ok) {
          const data = await r.json();
          const message = data.choices?.[0]?.message ?? {};
          return { content: message.content ?? '', tool_calls: message.tool_calls ?? [], usage: data.usage };
        }

        const text = await r.text();
        if ((r.status === 429 || r.status >= 500) && attempt < RETRIES) {
          const seconds = Math.min(Number(r.headers.get('retry-after')) || 2 ** (attempt + 1), 30);
          onWait({ reason: r.status === 429 ? 'rate limit' : `server error ${r.status}`, seconds });
          await wait(seconds * 1000);
          continue;
        }
        // The model sometimes writes a tool call Groq cannot parse; asking again usually works
        if (r.status === 400 && /tool call validation|failed to call a function|did not call a tool/i.test(text) && attempt < 1) {
          onWait({ reason: 'invalid tool call from the model', seconds: 0 });
          continue;
        }
        if (r.status === 401) throw new Error('The model API refused the key (401). Check LLM_API_KEY in agent/.env.');
        throw new Error(`The model API returned ${r.status}: ${text.slice(0, 200)}`);
      }
    },
  };
}

/** Picks the model from the environment (or forces the mock with { mock: true }). */
export function createLlm({ env = process.env, mock = false, onWait } = {}) {
  const config = llmConfig(env);
  if (mock || config.mock) return createMockLlm();
  return createGroqLlm({ ...config, onWait });
}
