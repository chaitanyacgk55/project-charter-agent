// scripts/brain-enrich.js
// Optional governance-brain grounding for the Project Charter Agent — the charter
// analogue of the SAP Code Reviewer's brain pre-pass.
//
// Before drafting, if the brain is configured, this queries the s4pc clean-core
// governance brain for (a) general governance context relevant to the SOW's SAP
// scope, and (b) verification of any released OData APIs (API_*) NAMED IN THE SOW.
// It returns a context block that the pipeline injects into the draft prompt.
//
// CRITICAL INVARIANT: the charter body is STRICTLY SOW-DERIVED. Brain facts must
// NEVER add content to the 11 components — they are grounding/verification only and
// belong in the ANNEX (governanceChecks / pmReviewNotes). The injected block says so.
//
// Best-effort: any failure (brain down, tool missing, timeout) yields an empty block
// and the charter proceeds exactly as if the brain were not configured.

const brain = require('./brain-client');

function distinct(arr) { return Array.from(new Set(arr)); }

// Pull released-OData-API-style identifiers (e.g. API_SALES_ORDER_SRV) from the SOW.
function extractApiNames(text) {
  const m = text.match(/\bAPI_[A-Z0-9_]{3,}\b/g) || [];
  return distinct(m).slice(0, 8);
}

// A short governance query built from the SOW's most scope-bearing lines, so the
// brain returns context relevant to THIS engagement (not a generic dump).
function buildGovQuery(text) {
  const lines = text.split(/\r?\n/)
    .filter(l => /\b(scope|integration|interface|migration|extensib|fiori|localization|line of business|lob|module|S\/4|clean[- ]core|RICEFW|BAdI|API)\b/i.test(l))
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 12);
  const basis = (lines.join(' ') || text.slice(0, 600)).slice(0, 600);
  return `S/4HANA Public Cloud clean-core governance considerations for this engagement scope: ${basis}`;
}

// Run the enrichment. Returns { block, used, stats }. Never throws.
async function runBrainEnrichment(files, log = () => {}) {
  if (!brain.isBrainEnabled()) return { block: '', used: false, stats: 'not-configured' };

  const sowText = files.map(f => f.text).join('\n');
  const apis = extractApiNames(sowText);
  const facts = [];

  // 1. General governance context for the engagement scope.
  try {
    const ctx = await brain.searchBrain(buildGovQuery(sowText), 6);
    if (ctx && ctx.trim()) facts.push(`GENERAL GOVERNANCE CONTEXT (clean-core):\n${ctx.trim().slice(0, 4000)}`);
  } catch (e) { log(`[brain] searchBrain skipped: ${e.message}`); }

  // 2. Verify released OData APIs named in the SOW.
  for (const api of apis) {
    try {
      const r = await brain.searchReleasedApis(api);
      if (r && r.trim()) facts.push(`API CHECK — ${api}:\n${r.trim().slice(0, 800)}`);
    } catch (e) { log(`[brain] searchReleasedApis(${api}) skipped: ${e.message}`); }
  }

  if (facts.length === 0) return { block: '', used: false, stats: `apis=${apis.length}, no-facts` };

  const block =
    `\n===== VERIFIED GOVERNANCE CONTEXT (S/4HANA clean-core brain) =====\n` +
    `The facts below come from the organization's governance brain. They concern SAP\n` +
    `identifiers NAMED IN THE SOW and general clean-core governance for this engagement.\n` +
    `USE RULES (mandatory):\n` +
    `  1. Do NOT add any of this content to the 11 charter components — the charter body\n` +
    `     stays STRICTLY SOW-DERIVED. These facts are grounding/verification only.\n` +
    `  2. Put brain-derived verification and governance flags in the ANNEX ONLY:\n` +
    `     - add an "annex.governanceChecks" array, each item { "check": "...", "verdict":\n` +
    `       "confirmed|not-found|flag", "detail": "...", "source": "[brain]" };\n` +
    `     - you MAY add a clause-cited note to "annex.pmReviewNotes" when the brain\n` +
    `       contradicts or cannot confirm an SOW-named API/scope item.\n` +
    `  3. Tag every brain-derived annex item with "[brain]". Never let it change a charter\n` +
    `     component's status, bullets, or tables.\n\n` +
    facts.join('\n\n') +
    `\n===== END VERIFIED GOVERNANCE CONTEXT =====\n`;

  return { block, used: true, stats: `apis=${apis.length}, facts=${facts.length}` };
}

module.exports = { runBrainEnrichment };
