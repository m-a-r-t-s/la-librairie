// A small HTTP client for the La LibrAIrie gateway.
// It signs in once, keeps the JWT and sends it on every request, like the frontend does,
// so every tool call goes through the gateway's routing and the services' own checks.
// It never talks to the database directly.

const API_URL = (process.env.API_URL || 'http://localhost:8080').replace(/\/$/, '');
const LOGIN = process.env.MCP_LOGIN || 'reader1';
const PASSWORD = process.env.MCP_PASSWORD || 'reader1-password';
const TIMEOUT_MS = Number(process.env.MCP_TIMEOUT_MS || 15000);

let token = null;

async function login() {
  let r;
  try {
    r = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client': 'mcp' },
      body: JSON.stringify({ login: LOGIN, password: PASSWORD }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error(`Cannot reach the La LibrAIrie gateway at ${API_URL}. Is "docker compose up" running in code/?`);
  }
  if (!r.ok) throw new Error(`Sign-in failed (${r.status}). Check MCP_LOGIN and MCP_PASSWORD.`);
  token = (await r.json()).token;
}

/**
 * Calls the API through the gateway. Returns { status, ok, data } and never throws for
 * HTTP errors (4xx/5xx): the tool decides how to describe an error to the model.
 * Set auth: false for public endpoints such as the book search.
 */
export async function callApi({ method = 'GET', path, body, tool = '', auth = true }) {
  if (auth && !token) await login();
  const send = () => fetch(API_URL + path, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      'X-Client': 'mcp',
      'X-Tool': tool,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let r;
  try {
    r = await send();
    if (auth && r.status === 401) { await login(); r = await send(); } // token expired: sign in again once
  } catch (err) {
    return { status: 0, ok: false, data: { error: err.name === 'TimeoutError' ? `No answer within ${TIMEOUT_MS} ms` : err.message } };
  }
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, ok: r.ok, data };
}
