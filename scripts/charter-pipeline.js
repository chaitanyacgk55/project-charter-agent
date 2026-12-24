// scripts/charter-pipeline.js
// The charter-generation pipeline: a bounded REFLECTION loop (draft -> self-critique
// -> revise), the agentic quality pattern the original artifact used, ported
// server-side. Each stage is one SAP AI Core call:
//
//   1. DRAFT   — generate all 11 components + Annex from the SOW (single call).
//   2. REVISE  — give the model its own draft + the SOW back and ask it to audit the
//                draft against every rule and return the COMPLETE corrected charter.
//                Repeated up to `refinePasses` times; stops early once every
//                component is "validated".
//
// Returning the full corrected charter each pass (not deltas) keeps the merge trivial
// and robust. The loop degrades gracefully: if a revise call fails or returns a
// worse/malformed result, the best charter so far is kept. refinePasses = 0 disables
// refinement (pure single-call draft, same as the SAP Code Reviewer).

const { invokeClaude } = require('./aicore-client');

const DRAFT_MAX_TOKENS = 32000;

// Pull the first balanced top-level {...} JSON object out of a model reply.
function extractJsonObject(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) return text.slice(start, i + 1); }
    }
  }
  return null;
}

// Parse a charter object out of a model reply. Throws a tagged error on failure so
// the caller can surface a useful stage + the raw text.
function parseCharter(replyText) {
  const responseText = String(replyText || '');
  const stripped = responseText.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  const jsonText = extractJsonObject(stripped);
  if (!jsonText) {
    const err = new Error('Model did not return a JSON object.');
    err.stage = 'parse'; err.raw = responseText;
    throw err;
  }
  try { return JSON.parse(jsonText); }
  catch (_e) {
    try { return JSON.parse(jsonText.replace(/,\s*([}\]])/g, '$1')); }
    catch (e2) {
      const err = new Error('Charter JSON parse failed: ' + e2.message);
      err.stage = 'parse'; err.raw = jsonText;
      throw err;
    }
  }
}

function sowBlock(files, totalChars) {
  return `===== SOW DOCUMENTS (${files.length} file(s), ${totalChars} chars) =====\n` +
    files.map(f => `### Document: ${f.name}\n${f.text}\n`).join('\n') +
    `\n===== END SOW DOCUMENTS =====\n`;
}

function buildDraftPrompt(project, files, totalChars, schemaSample, brainBlock) {
  return (
    `Project name: ${project}\n\n` +
    `IMPORTANT — SDK MODE:\n` +
    `You are running via the Messages API (SAP Generative AI Hub), NOT a CLI. You have NO file-system access.\n` +
    `The entire SOW and its supporting documents are inlined below. Draft all 11 charter components and the Annex\n` +
    `from ONLY this content, following every rule in your instructions. Return the result as a single JSON object —\n` +
    `no prose, no markdown fences, no preamble, no trailing commentary.\n\n` +
    (schemaSample
      ? `===== OUTPUT SHAPE (follow this JSON schema exactly) =====\n${schemaSample}\n===== END SHAPE =====\n\n`
      : '') +
    (brainBlock || '') +
    sowBlock(files, totalChars) +
    `\nFinal instruction: respond with ONLY the JSON object matching the shape above. ` +
    `Start your reply with "{" and end with "}". No other characters before, after, or around the JSON.`
  );
}

function buildRevisePrompt(project, files, totalChars, charter, brainBlock) {
  return (
    `Project name: ${project}\n\n` +
    `You previously drafted the project charter below from the SOW. Now act as your own strict CRITIC and REVISER.\n` +
    `Audit the draft against EVERY rule in your instructions, line item by line item, and FIX every violation:\n` +
    `  - FINANCIAL EXCLUSION: remove any monetary value, rate, cost, amount, currency or fee column anywhere.\n` +
    `  - NO INVENTION: delete any bullet/row with no real SOW source; remove manufactured series/stand-ins\n` +
    `    (e.g. 'Invoice Month 1..N'); never borrow another section's content.\n` +
    `  - CLAUSE TAGGING: add the inline SOW locator ([SOW §x] / [p12] / [Exhibit 5]) to every extracted statement.\n` +
    `  - SOW SILENCE: where the SOW is silent, ensure the exact phrase "not covered in SOW" or a correctly dropped\n` +
    `    extraction-only line — never an agent-filled default.\n` +
    `  - SCRUBBED identity -> [FILL: …] token at every use; financial fields never get a FILL token.\n` +
    `  - NO AGENT-COMPUTED DATES: a milestone with no SOW date shows 'date per project plan'.\n` +
    `  - MEASURABILITY GATE (comp 2), COMPLETENESS counts (comps 5 & 6), table-vs-bullets format per component.\n` +
    `  - STATUS: set a component to "validated" ONLY when every required line item is truly covered (a correct\n` +
    `    "not covered in SOW", a correctly dropped line, or an honest [FILL: …] all count as covered); otherwise\n` +
    `    "needs-review" with a precise "missing" list.\n` +
    `Keep everything already correct — do NOT drop valid content or components. Refresh the Annex\n` +
    `(coverage, fact registry, consistency checks, fill checklist, PM review notes) and the summary counts to match.\n\n` +
    `Return the COMPLETE corrected charter as ONE JSON object in the SAME schema — no prose, no fences.\n` +
    `Start with "{" and end with "}".\n\n` +
    `===== YOUR PREVIOUS DRAFT (correct it) =====\n${JSON.stringify(charter)}\n===== END PREVIOUS DRAFT =====\n\n` +
    (brainBlock || '') +
    sowBlock(files, totalChars)
  );
}

function components(charter) {
  return Array.isArray(charter && charter.components) ? charter.components : [];
}
function countValidated(charter) {
  return components(charter).filter(c => c && c.status === 'validated').length;
}
function allValidated(charter) {
  const c = components(charter);
  return c.length > 0 && c.every(x => x && x.status === 'validated');
}

// Run the pipeline. `files` = [{ name, text }]. Returns:
//   { charter, usage:{input_tokens,output_tokens}, model, passes:[{stage,validated,total}] }
// Throws a tagged error (err.stage = 'ai-core' | 'parse', err.raw?) only if the FIRST
// draft fails — once a usable draft exists, later failures are swallowed and the best
// draft is returned.
async function runCharterPipeline({ agentBody, project, files, schemaSample, brainBlock = '', refinePasses = 1, log = () => {} }) {
  const totalChars = files.reduce((n, f) => n + f.text.length, 0);
  let totalInput = 0, totalOutput = 0, lastModel = null;
  const accum = (u) => { if (u) { totalInput += u.input_tokens || 0; totalOutput += u.output_tokens || 0; } };
  const passes = [];

  // ── 1. DRAFT ──────────────────────────────────────────────────────────────
  let draftReply;
  try {
    draftReply = await invokeClaude({
      system: agentBody,
      userMessage: buildDraftPrompt(project, files, totalChars, schemaSample, brainBlock),
      maxTokens: DRAFT_MAX_TOKENS,
    });
  } catch (e) { e.stage = 'ai-core'; throw e; }
  accum(draftReply.usage); lastModel = draftReply.model || lastModel;

  let charter = parseCharter(draftReply.text); // may throw { stage:'parse', raw }
  passes.push({ stage: 'draft', validated: countValidated(charter), total: components(charter).length });
  log(`[pipeline] draft: ${countValidated(charter)}/${components(charter).length || 11} components validated`);

  // ── 2. REVISE loop (reflection) ─────────────────────────────────────────────
  const maxPasses = Math.max(0, Math.min(3, Number(refinePasses) || 0));
  for (let i = 1; i <= maxPasses; i++) {
    if (allValidated(charter)) { log(`[pipeline] all components validated — stopping before refine pass ${i}`); break; }
    let revised;
    try {
      const reply = await invokeClaude({
        system: agentBody,
        userMessage: buildRevisePrompt(project, files, totalChars, charter, brainBlock),
        maxTokens: DRAFT_MAX_TOKENS,
      });
      accum(reply.usage); lastModel = reply.model || lastModel;
      revised = parseCharter(reply.text);
    } catch (e) {
      log(`[pipeline] refine pass ${i} failed (${e.message}) — keeping best draft so far`);
      break; // graceful: never lose a usable draft to a failed refine
    }
    // Guard against regression: a revise must not drop components.
    if (components(revised).length < components(charter).length) {
      log(`[pipeline] refine pass ${i} returned fewer components (${components(revised).length} < ${components(charter).length}) — rejected`);
      break;
    }
    charter = revised;
    passes.push({ stage: `refine-${i}`, validated: countValidated(charter), total: components(charter).length });
    log(`[pipeline] refine pass ${i}: ${countValidated(charter)}/${components(charter).length || 11} components validated`);
  }

  return {
    charter,
    usage: { input_tokens: totalInput, output_tokens: totalOutput },
    model: lastModel,
    passes,
  };
}

module.exports = { runCharterPipeline, parseCharter, extractJsonObject };
