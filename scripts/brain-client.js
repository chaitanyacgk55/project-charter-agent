// scripts/brain-client.js
// Thin MCP (Model Context Protocol) client for the "s4pc-mcp" governance brain —
// ported from the SAP Code Reviewer so the Project Charter Agent connects to the
// same brain in the same way.
//
// The brain is an S/4HANA Public Cloud clean-core governance server exposed over
// MCP Streamable HTTP. It is reached in-cluster at BRAIN_MCP_URL (e.g.
// http://brain.s4pc.svc.cluster.local:3002/mcp) and authenticated with an API key
// from BRAIN_API_KEY (both injected from the `brain-access` Secret).
//
// Speaks raw JSON-RPC 2.0 over HTTP (no SDK). Transport is MCP "Streamable HTTP":
//   1. POST initialize            -> server returns an Mcp-Session-Id response header
//   2. POST notifications/initialized (with that session id)
//   3. POST tools/call ...        (reuse the session id on every subsequent call)
// Responses come back as Server-Sent Events ("data: {json}") or plain JSON.
//
// DESIGN RULE: the brain is an *enhancement*, never a hard dependency. Every public
// function degrades gracefully — if the brain is not configured, unreachable, or
// errors, callers get null/empty and charter generation proceeds unchanged.

const DEFAULT_TIMEOUT_MS = Number(process.env.BRAIN_TIMEOUT_MS || 30000);
const PROTOCOL_VERSION = '2025-06-18';

function cfg() {
  return {
    url: process.env.BRAIN_MCP_URL || '',
    apiKey: process.env.BRAIN_API_KEY || '',
    // Auth defaults to the `x-api-key` header with NO scheme prefix. Required for
    // in-cluster calls: the s4pc Istio mesh reserves `Authorization` for JWT
    // validation, so an opaque API key there is rejected ("Jwt is not in the form
    // of Header.Payload.Signature"). Overridable if the brain changes its scheme.
    authHeader: process.env.BRAIN_AUTH_HEADER || 'x-api-key',
    authPrefix: process.env.BRAIN_AUTH_PREFIX != null ? process.env.BRAIN_AUTH_PREFIX : '',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}

function isBrainEnabled() {
  const c = cfg();
  return Boolean(c.url && c.apiKey);
}

let sessionId = null;
let connected = false;
let idCounter = 0;
const nextId = () => ++idCounter;

function authHeaders() {
  const c = cfg();
  const h = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' };
  h[c.authHeader] = `${c.authPrefix}${c.apiKey}`;
  if (sessionId) h['Mcp-Session-Id'] = sessionId;
  return h;
}

// Parse an MCP HTTP response body that may be SSE ("data: {...}") or plain JSON.
function parseRpcBody(text) {
  const trimmed = (text || '').trimStart();
  const messages = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) messages.push(...parsed);
      else messages.push(parsed);
    } catch { /* fall through to SSE parse */ }
  }
  if (messages.length === 0) {
    let dataBuf = [];
    const flush = () => {
      if (dataBuf.length) {
        try { messages.push(JSON.parse(dataBuf.join('\n'))); } catch { /* ignore non-JSON events */ }
        dataBuf = [];
      }
    };
    for (const line of (text || '').split(/\r?\n/)) {
      if (line.startsWith('data:')) dataBuf.push(line.slice(5).replace(/^ /, ''));
      else if (line === '') flush();
    }
    flush();
  }
  return messages.find(m => m && (m.result !== undefined || m.error !== undefined)) || messages[0] || null;
}

async function rpc(method, params, { notification = false } = {}) {
  const c = cfg();
  const body = { jsonrpc: '2.0', method };
  if (!notification) body.id = nextId();
  if (params !== undefined) body.params = params;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), c.timeoutMs);
  let res;
  try {
    res = await fetch(c.url, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body), signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }

  const sid = res.headers.get('mcp-session-id');
  if (sid) sessionId = sid;

  if (notification) {
    if (!res.ok && res.status !== 202) {
      const t = await res.text().catch(() => '');
      throw new Error(`brain ${method} failed: HTTP ${res.status} ${t.slice(0, 200)}`);
    }
    return null;
  }

  const text = await res.text();
  if (!res.ok) throw new Error(`brain ${method} failed: HTTP ${res.status} — ${text.slice(0, 300)}`);
  const msg = parseRpcBody(text);
  if (!msg) throw new Error(`brain ${method}: could not parse response (${text.slice(0, 200)})`);
  if (msg.error) throw new Error(`brain ${method} error: ${msg.error.message || JSON.stringify(msg.error)}`);
  return msg.result;
}

async function connect() {
  if (connected) return;
  await rpc('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'project-charter-agent', version: '1.0.0' },
  });
  try { await rpc('notifications/initialized', undefined, { notification: true }); } catch { /* non-fatal */ }
  connected = true;
}

function resetSession() { sessionId = null; connected = false; }

// Call a tool by name. Returns the MCP result object. Retries once on a session error.
async function callTool(name, args = {}) {
  if (!isBrainEnabled()) throw new Error('brain not configured (BRAIN_MCP_URL / BRAIN_API_KEY unset)');
  const attempt = async () => { await connect(); return rpc('tools/call', { name, arguments: args }); };
  try {
    return await attempt();
  } catch (e) {
    const m = String(e.message || '');
    if (/session/i.test(m) || /HTTP 40[04]/.test(m)) { resetSession(); return await attempt(); }
    throw e;
  }
}

// Flatten an MCP tool result's content blocks into plain text.
function toolText(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    try { return JSON.stringify(result.structuredContent); } catch { /* fall through */ }
  }
  const blocks = Array.isArray(result.content) ? result.content : [];
  return blocks.map(b => (b && b.type === 'text' ? b.text : (typeof b === 'string' ? b : ''))).filter(Boolean).join('\n').trim();
}

// ─── Convenience wrappers (the brain tools most relevant to a project charter) ──
const searchReleasedApis = (query, area) =>
  callTool('search_released_apis', area ? { query, area } : { query }).then(toolText);
const searchScopeItems = (query, limit) =>
  callTool('search_scope_items', { query, ...(limit ? { limit } : {}) }).then(toolText);
const lookupProcess = (scope_item) =>
  callTool('lookup_process', { scope_item }).then(toolText);
const extensibilityAdvisor = (requirement) =>
  callTool('extensibility_advisor', { requirement }).then(toolText);
const searchBrain = (query, top_k) =>
  callTool('search_brain', { query, ...(top_k ? { top_k } : {}) }).then(toolText);
const findSimilarDelivery = (description, top_k) =>
  callTool('find_similar_delivery', { description, ...(top_k ? { top_k } : {}) }).then(toolText);

// Lightweight connectivity probe: does initialize succeed? (used by /api/health?brain=1)
async function ping() {
  if (!isBrainEnabled()) return { ok: false, reason: 'not-configured' };
  try { resetSession(); await connect(); return { ok: true, sessionId }; }
  catch (e) { return { ok: false, reason: e.message }; }
}

module.exports = {
  isBrainEnabled, callTool, toolText, ping,
  searchReleasedApis, searchScopeItems, lookupProcess, extensibilityAdvisor, searchBrain, findSimilarDelivery,
};
