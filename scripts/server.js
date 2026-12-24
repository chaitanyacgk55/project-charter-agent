// Local/BTP HTTP server for the Project Charter Agent.
// Serves public/charter.html and exposes:
//   PUT    /api/upload/<project>/<filename>  -> malware-scan then store an SOW file
//   DELETE /api/upload/<project>/<filename>  -> remove one stored file
//   POST   /api/reset   { project }          -> clear a project's uploads
//   POST   /api/generate { project }         -> extract text, call SAP AI Core
//                                               (Gen AI Hub), return the charter JSON
//   GET    /api/status?project=...           -> whether a charter JSON exists
//   GET    /api/health                       -> AI Core / HANA / malware status
//   GET    /reports/<file>                   -> download the generated charter JSON
//
// The agent's system prompt lives in .claude/agents/project-charter-agent.md; we
// read it and pass it as `system`. All LLM calls go through SAP Generative AI Hub
// via aicore-client.js. There is NO built-in auth — the approuter (XSUAA) in front
// provides access control.

try { require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') }); }
catch { /* dotenv optional — on Kyma env comes from the Secret, not a .env file */ }
const { runCharterPipeline } = require('./charter-pipeline');
const brain = require('./brain-client');
const { runBrainEnrichment } = require('./brain-enrich');
const malware = require('./malware-client');
const hanaLogger = require('./hana-logger');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { URL } = require('url');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 5858);
const AGENT_FILE = path.join(ROOT, '.claude', 'agents', 'project-charter-agent.md');
const SCHEMA_FILE = path.join(ROOT, 'samples', 'example-charter.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

// ─── Text extraction ────────────────────────────────────────────────────────
// Minimal .docx text extractor using Node's built-in zlib. A .docx is a ZIP whose
// main payload is word/document.xml.
function extractDocxText(buf) {
  const EOCD_SIG = 0x06054b50, CDFH_SIG = 0x02014b50, LFH_SIG = 0x04034b50;
  let eocd = -1;
  const maxBack = Math.min(buf.length, 66000);
  for (let i = buf.length - 22; i >= buf.length - maxBack; i--) {
    if (i < 0) break;
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a ZIP / .docx — EOCD not found');
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdEnd = cdOffset + cdSize;
  let p = cdOffset, docEntry = null;
  while (p + 46 <= cdEnd) {
    if (buf.readUInt32LE(p) !== CDFH_SIG) break;
    const compMethod = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localHdr = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    if (name === 'word/document.xml') { docEntry = { compMethod, compSize, localHdr }; break; }
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (!docEntry) throw new Error('word/document.xml not found inside .docx');
  if (buf.readUInt32LE(docEntry.localHdr) !== LFH_SIG) throw new Error('malformed .docx (bad local header)');
  const lhNameLen = buf.readUInt16LE(docEntry.localHdr + 26);
  const lhExtraLen = buf.readUInt16LE(docEntry.localHdr + 28);
  const dataStart = docEntry.localHdr + 30 + lhNameLen + lhExtraLen;
  const payload = buf.slice(dataStart, dataStart + docEntry.compSize);
  const xmlBuf = docEntry.compMethod === 0 ? payload : zlib.inflateRawSync(payload);
  const xml = xmlBuf.toString('utf8');
  const normalized = xml
    .replace(/<w:p[\s>][^>]*>/g, '\n')
    .replace(/<w:br\s*\/?>/g, '\n')
    .replace(/<w:tab\s*\/?>/g, '\t')
    .replace(/<[^>]+>/g, '');
  return normalized
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Legacy .doc / fallback binary-to-text.
function extractDocText(buf) {
  const u16 = [];
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const code = buf.readUInt16LE(i);
    if (code === 0x09 || code === 0x0A || code === 0x0D || (code >= 0x20 && code <= 0x7E)) {
      u16.push(String.fromCharCode(code));
    } else if (u16.length && u16[u16.length - 1] !== '\n') {
      u16.push('\n');
    }
  }
  const text = u16.join('').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length > 200) return text;
  return buf.toString('latin1').replace(/[^\x09\x0A\x0D\x20-\x7E]+/g, ' ').trim();
}

// Extract readable text from one uploaded SOW file (best-effort).
function extractText(abs, name) {
  const ext = path.extname(name).toLowerCase();
  const buf = fs.readFileSync(abs);
  try {
    if (ext === '.docx') return extractDocxText(buf);
    if (ext === '.doc') return extractDocText(buf);
    if (['.txt', '.md', '.csv', '.tsv', '.json', '.xml', '.htm', '.html'].includes(ext)) {
      return buf.toString('utf8');
    }
    // Unknown/binary (pdf, pptx, xlsx): fall back to a byte-to-text scrape. This is
    // lossy; for best results upload a .docx or paste the SOW text in the UI.
    return extractDocText(buf);
  } catch (e) {
    console.warn(`[extract] ${name}: ${e.message} — using fallback scrape`);
    try { return extractDocText(buf); } catch { return ''; }
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────
function sanitizeProject(name) {
  return String(name || '').trim().replace(/\s+/g, '-').replace(/[^a-zA-Z0-9._-]/g, '');
}

// Identify the logged-in author for audit logging. The approuter forwards the
// XSUAA token (forwardAuthToken); decode the JWT payload. Best-effort — null if
// absent/unparseable. No signature check needed: auth already happened at the approuter.
function extractAuthor(req) {
  const hdr = req.headers['x-forwarded-user'] || req.headers['x-cf-username'];
  if (hdr) return String(hdr).slice(0, 256);
  const auth = req.headers['authorization'] || req.headers['Authorization'] || '';
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const who = payload.email || payload.user_name || payload.given_name || payload.sub || null;
    return who ? String(who).slice(0, 256) : null;
  } catch { return null; }
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function serveStatic(res, relPath) {
  const abs = path.join(ROOT, relPath);
  if (!abs.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
  fs.stat(abs, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404).end('not found'); return; }
    const ext = path.extname(abs).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(abs).pipe(res);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function loadAgentInstructions() {
  try {
    const raw = fs.readFileSync(AGENT_FILE, 'utf8');
    // Strip YAML frontmatter if present.
    return raw.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  } catch { return null; }
}

function loadSchemaSample() {
  try { return fs.readFileSync(SCHEMA_FILE, 'utf8'); } catch { return null; }
}

function collectSowFiles(uploadDir) {
  const out = [];
  for (const entry of fs.readdirSync(uploadDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(uploadDir, entry.name);
    const text = extractText(abs, entry.name);
    if (text && text.trim()) out.push({ name: entry.name, text: text.trim() });
  }
  return out;
}

// Buffer the request body, scan it for malware, and only write it to disk if clean.
//   - malware detected       -> 422, rejected (not stored)
//   - scan error/unreachable  -> fail-closed by default (503); MALWARE_SCAN_REQUIRED=false -> fail-open
//   - scanning disabled       -> stored (no scanner configured)
function receiveScanAndStore(req, res, target, publicPath) {
  const chunks = [];
  let size = 0, aborted = false;
  const MAX = Number(process.env.UPLOAD_MAX_BYTES || 100 * 1024 * 1024);
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX) { aborted = true; try { req.destroy(); } catch {} }
    else chunks.push(c);
  });
  req.on('error', () => { aborted = true; });
  req.on('end', async () => {
    if (aborted) return sendJson(res, 413, { ok: false, error: 'file too large' });
    const buf = Buffer.concat(chunks);

    if (malware.isEnabled()) {
      const r = await malware.scanBuffer(buf, path.basename(target));
      if (r.ok && r.malwareDetected) {
        console.warn(`[upload][malware] BLOCKED ${publicPath}: ${r.finding || 'threat detected'}`);
        return sendJson(res, 422, {
          ok: false, malware: true,
          error: `Malware detected (${r.finding || 'threat'}). Upload rejected.`,
        });
      }
      if (!r.ok) {
        const failClosed = process.env.MALWARE_SCAN_REQUIRED !== 'false';
        console.warn(`[upload][malware] scan error for ${publicPath}: ${r.error} (failClosed=${failClosed})`);
        if (failClosed) {
          return sendJson(res, 503, {
            ok: false,
            error: 'Malware scan unavailable — upload rejected (fail-closed): ' + r.error,
          });
        }
        console.warn(`[upload][malware] storing UNSCANNED (fail-open): ${publicPath}`);
      } else {
        console.log(`[upload][malware] clean (${r.scanSize ?? buf.length}B): ${publicPath}`);
      }
    }

    try { fs.writeFileSync(target, buf); }
    catch (e) { return sendJson(res, 500, { ok: false, error: 'write failed: ' + e.message }); }
    sendJson(res, 200, { ok: true, path: publicPath });
  });
}

// PUT /api/upload/<project>/<filename>
function handleUpload(req, res, url) {
  const parts = url.pathname.replace(/^\/api\/upload\//, '').split('/').filter(Boolean);
  if (parts.length < 2) return sendJson(res, 400, { ok: false, error: 'project and filename required' });
  const project = sanitizeProject(decodeURIComponent(parts[0]));
  if (!project) return sendJson(res, 400, { ok: false, error: 'invalid project name' });
  const filename = decodeURIComponent(parts.slice(1).join('/'));
  if (filename.includes('/') || filename.includes('\\') || filename === '.' || filename === '..') {
    return sendJson(res, 400, { ok: false, error: 'invalid filename' });
  }
  const dir = path.join(ROOT, 'uploads', project);
  try { fs.mkdirSync(dir, { recursive: true }); }
  catch (e) { return sendJson(res, 500, { ok: false, error: 'mkdir failed: ' + e.message }); }
  const target = path.join(dir, filename);
  if (!target.startsWith(dir + path.sep)) return sendJson(res, 400, { ok: false, error: 'path escapes directory' });
  return receiveScanAndStore(req, res, target, `uploads/${project}/${filename}`);
}

// DELETE /api/upload/<project>/<filename>
function handleDeleteUpload(req, res, url) {
  const parts = url.pathname.replace(/^\/api\/upload\//, '').split('/').filter(Boolean);
  if (parts.length < 2) return sendJson(res, 400, { ok: false, error: 'project and filename required' });
  const project = sanitizeProject(decodeURIComponent(parts[0]));
  const filename = decodeURIComponent(parts.slice(1).join('/'));
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    return sendJson(res, 400, { ok: false, error: 'invalid filename' });
  }
  const target = path.join(ROOT, 'uploads', project, filename);
  try { if (fs.existsSync(target)) fs.unlinkSync(target); }
  catch (e) { return sendJson(res, 500, { ok: false, error: e.message }); }
  sendJson(res, 200, { ok: true });
}

// POST /api/reset  { project }
async function handleReset(req, res) {
  let body;
  try { body = await readBody(req); } catch { return sendJson(res, 400, { ok: false, error: 'invalid JSON' }); }
  const project = sanitizeProject(body.project);
  if (!project) return sendJson(res, 400, { ok: false, error: 'project required' });
  const dir = path.join(ROOT, 'uploads', project);
  try {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    sendJson(res, 200, { ok: true });
  } catch (e) { sendJson(res, 500, { ok: false, error: e.message }); }
}

// POST /api/generate  { project, pastedText? }
async function handleGenerate(req, res) {
  let body;
  try { body = await readBody(req); }
  catch { return sendJson(res, 400, { ok: false, error: 'invalid JSON body' }); }

  const project = sanitizeProject(body.project);
  if (!project) return sendJson(res, 400, { ok: false, error: 'project name required' });

  const agentBody = loadAgentInstructions();
  if (!agentBody) {
    return sendJson(res, 500, { ok: false, error: 'Missing .claude/agents/project-charter-agent.md' });
  }

  const uploadDir = path.join(ROOT, 'uploads', project);
  let files = [];
  if (fs.existsSync(uploadDir)) files = collectSowFiles(uploadDir);

  const pasted = typeof body.pastedText === 'string' ? body.pastedText.trim() : '';
  if (pasted) files.push({ name: '(pasted SOW text)', text: pasted });

  if (files.length === 0) {
    return sendJson(res, 400, {
      ok: false,
      error: `No SOW content for "${project}". Upload a document or paste the SOW text first.`,
    });
  }

  const totalChars = files.reduce((n, f) => n + f.text.length, 0);
  const approxTokens = Math.round(totalChars / 4);
  console.log(`[generate] project="${project}" — ${files.length} docs, ${totalChars} chars (~${approxTokens} tokens)`);
  if (approxTokens > 170_000) {
    console.warn(`[generate] WARNING: SOW is very large (~${approxTokens} tokens). May exceed model context.`);
  }

  // How many draft->critique->revise reflection passes to run. Request body wins,
  // else the CHARTER_REFINE_PASSES env (default 1), clamped to 0..3 by the pipeline.
  const refinePasses = (body.refinePasses != null && Number.isFinite(Number(body.refinePasses)))
    ? Number(body.refinePasses)
    : Number(process.env.CHARTER_REFINE_PASSES ?? 1);

  // Content-addressed cache (reports/.cache/<hash>.json). The pass count and whether
  // the brain is in play are part of the key, so changing either re-runs instead of
  // serving a stale/lower-effort cached charter.
  const sourceHash = crypto.createHash('sha256')
    .update(`passes=${refinePasses};brain=${brain.isBrainEnabled() ? 1 : 0}\n` + files.map(f => f.name + '\n' + f.text).join('\n====\n'))
    .digest('hex');
  const cacheDir = path.join(ROOT, 'reports', '.cache');
  const cachePath = path.join(cacheDir, `${sourceHash}.json`);
  const charterPath = path.join(ROOT, 'reports', `${project}-charter.json`);

  let charter = null, cacheHit = false, usage = null, model = null, passes = null;
  if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (cached && cached._sourceHash === sourceHash) {
        charter = cached; cacheHit = true; passes = cached._passes || null;
        console.log(`[generate] cache HIT hash=${sourceHash.slice(0, 12)}…`);
      }
    } catch {}
  }

  if (!cacheHit) {
    const schemaSample = loadSchemaSample();

    // Governance-brain grounding (best-effort). If the brain is configured, verify
    // SOW-named SAP identifiers + fetch clean-core governance context and inject it
    // into the prompts — ANNEX-only, never changing the SOW-derived charter body.
    let brainBlock = '', brainUsed = false;
    if (brain.isBrainEnabled()) {
      try {
        const enr = await runBrainEnrichment(files, (m) => console.log(m));
        brainBlock = enr.block; brainUsed = enr.used;
        console.log(`[generate][brain] ${enr.used ? 'facts injected' : 'no facts'} (${enr.stats})`);
      } catch (e) { console.warn(`[generate][brain] enrichment failed (continuing without brain): ${e.message}`); }
    }

    console.log(`[generate] running pipeline for project="${project}" (refinePasses=${refinePasses}, brain=${brainUsed})`);
    let result;
    try {
      result = await runCharterPipeline({
        agentBody, project, files, schemaSample, brainBlock, refinePasses,
        log: (m) => console.log(m),
      });
    } catch (e) {
      if (e.stage === 'parse') {
        try { fs.writeFileSync(path.join(ROOT, 'reports', `${project}-charter.log.txt`), String(e.raw || '')); } catch {}
        return sendJson(res, 502, {
          ok: false, stage: 'parse',
          error: e.message + ' See reports/' + project + '-charter.log.txt for the raw response.',
          preview: String(e.raw || '').slice(0, 1000),
        });
      }
      return sendJson(res, 502, { ok: false, stage: e.stage || 'ai-core', error: 'AI Core call failed: ' + e.message });
    }

    charter = result.charter;
    usage = result.usage || null;
    model = result.model || null;
    passes = result.passes || null;

    charter._sourceHash = sourceHash;
    charter._backend = 'aicore';
    charter._passes = passes;
    charter._brainUsed = brainUsed;
    charter.generatedAt = charter.generatedAt || new Date().toISOString();

    try { fs.mkdirSync(path.dirname(charterPath), { recursive: true }); } catch {}
    fs.writeFileSync(charterPath, JSON.stringify(charter, null, 2), 'utf8');
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(charter, null, 2), 'utf8');
    } catch (e) { console.warn('[generate] cache write failed:', e.message); }
    console.log(`[generate] wrote charter path=${charterPath} (${(passes || []).map(p => p.stage).join(' -> ')})`);
  } else {
    // Refresh the per-project file from cache.
    charter.project = project;
    try { fs.mkdirSync(path.dirname(charterPath), { recursive: true }); fs.writeFileSync(charterPath, JSON.stringify(charter, null, 2), 'utf8'); } catch {}
  }

  // Derive summary counts (trust the model's summary but recompute defensively).
  const components = Array.isArray(charter.components) ? charter.components : [];
  const validated = components.filter(c => c.status === 'validated').length;
  const needsReview = components.filter(c => c.status !== 'validated').length;
  const fillTokens = (charter.annex && Array.isArray(charter.annex.fillChecklist))
    ? charter.annex.fillChecklist.length
    : (charter.summary && charter.summary.fillTokens) || 0;

  // Best-effort audit logging (never blocks the response).
  if (hanaLogger.isEnabled()) {
    const author = extractAuthor(req);
    hanaLogger.logCharter({
      generatedAt: charter.generatedAt,
      project,
      sowReference: charter.sowReference,
      componentsTotal: components.length || 11,
      validated, needsReview, fillTokens,
      sourceHash, cached: cacheHit, author,
    })
      .then(r => console.log(`[generate][audit] ${r.ok ? 'row written' : 'skipped: ' + (r.skipped || r.error)}`))
      .catch(e => console.warn('[generate][audit] unexpected:', e.message));

    const agentTokens = usage ? ((usage.input_tokens || 0) + (usage.output_tokens || 0)) : 0;
    const passLabel = passes ? ` [${passes.length} pass${passes.length === 1 ? '' : 'es'}]` : '';
    const agentMsg = cacheHit
      ? `Served from cache: ${validated}/${components.length || 11} components validated, ${fillTokens} FILL tokens.`
      : `Charter generated${passLabel}, output JSON valid: ${validated}/${components.length || 11} components validated, ${needsReview} need review, ${fillTokens} FILL tokens.`;
    hanaLogger.logAgentAudit({
      user: author,
      agentName: 'project-charter-agent',
      llmModel: cacheHit ? '(cache)' : (model || process.env.AICORE_DEPLOYMENT_ID || null),
      tokens: agentTokens,
      message: agentMsg,
    })
      .then(r => console.log(`[generate][agent-audit] ${r.ok ? 'row written' : 'skipped: ' + (r.skipped || r.error)}`))
      .catch(e => console.warn('[generate][agent-audit] unexpected:', e.message));
  }

  return sendJson(res, 200, {
    ok: true,
    project,
    cached: cacheHit,
    sourceHash: sourceHash.slice(0, 12),
    charterUrl: `/reports/${project}-charter.json`,
    passes: passes ? passes.map(p => p.stage) : null,
    brainUsed: Boolean(charter._brainUsed),
    summary: { total: components.length || 11, validated, needsReview, fillTokens },
    charter,
  });
}

function handleStatus(req, res, url) {
  const project = sanitizeProject(url.searchParams.get('project'));
  if (!project) return sendJson(res, 400, { ok: false, error: 'project required' });
  const charterPath = path.join(ROOT, 'reports', `${project}-charter.json`);
  const exists = fs.existsSync(charterPath);
  sendJson(res, 200, { ok: true, charter: exists, charterUrl: exists ? `/reports/${project}-charter.json` : null });
}

// ─── Routing ─────────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }

  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/charter.html')) {
      return serveStatic(res, 'public/charter.html');
    }
    if (req.method === 'GET' && url.pathname.startsWith('/reports/')) {
      return serveStatic(res, url.pathname.replace(/^\//, ''));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/public/')) {
      return serveStatic(res, url.pathname.replace(/^\//, ''));
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      return handleStatus(req, res, url);
    }
    if (req.method === 'PUT' && url.pathname.startsWith('/api/upload/')) {
      return handleUpload(req, res, url);
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/upload/')) {
      return handleDeleteUpload(req, res, url);
    }
    if (req.method === 'POST' && url.pathname === '/api/reset') {
      return handleReset(req, res);
    }
    if (req.method === 'POST' && url.pathname === '/api/generate') {
      return handleGenerate(req, res);
    }
    if (req.method === 'GET' && url.pathname === '/api/health') {
      const required = ['AICORE_CLIENT_ID', 'AICORE_CLIENT_SECRET', 'AICORE_AUTH_URL', 'AICORE_BASE_URL', 'AICORE_DEPLOYMENT_ID'];
      const missing = required.filter(k => !process.env[k]);
      // Optional live brain probe: /api/health?brain=1 tries an MCP initialize.
      let brainStatus = { configured: brain.isBrainEnabled() };
      if (url.searchParams.get('brain') === '1' && brain.isBrainEnabled()) {
        brainStatus = { configured: true, ...(await brain.ping()) };
      }
      return sendJson(res, 200, {
        ok: missing.length === 0,
        aiCoreConfigured: missing.length === 0,
        aiCoreMissing: missing,
        aiCoreDeployment: process.env.AICORE_DEPLOYMENT_ID || null,
        aiCoreResourceGroup: process.env.AICORE_RESOURCE_GROUP || 'default',
        brain: brainStatus,
        hana: { configured: hanaLogger.isEnabled() },
        malware: { configured: malware.isEnabled(), failClosed: process.env.MALWARE_SCAN_REQUIRED !== 'false' },
        platform: process.platform,
        agentFile: fs.existsSync(AGENT_FILE),
        schemaSample: fs.existsSync(SCHEMA_FILE),
      });
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  } catch (e) {
    console.error('[server] unhandled:', e);
    try { sendJson(res, 500, { ok: false, error: e.message }); } catch {}
  }
});

server.listen(PORT, () => {
  console.log(`Project Charter Agent UI running on http://localhost:${PORT}/`);
  const required = ['AICORE_CLIENT_ID', 'AICORE_CLIENT_SECRET', 'AICORE_AUTH_URL', 'AICORE_BASE_URL', 'AICORE_DEPLOYMENT_ID'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length) {
    console.warn(`[health] WARNING: AI Core credentials missing: ${missing.join(', ')}`);
  } else {
    console.log(`[health] AI Core configured: deployment=${process.env.AICORE_DEPLOYMENT_ID}, group=${process.env.AICORE_RESOURCE_GROUP || 'default'}`);
  }
  console.log(`[health] HANA audit: ${hanaLogger.isEnabled() ? 'configured' : 'disabled'}; malware scan: ${malware.isEnabled() ? 'configured' : 'disabled'}; brain: ${brain.isBrainEnabled() ? 'configured' : 'disabled'}`);
  console.log(`[health] charter pipeline: draft + ${Number(process.env.CHARTER_REFINE_PASSES ?? 1)} refine pass(es) (reflection)`);
  if (!fs.existsSync(AGENT_FILE)) console.warn(`[health] WARNING: agent file missing: ${AGENT_FILE}`);
});
