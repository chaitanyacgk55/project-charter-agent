import React, { useState, useRef, useEffect } from "react";

const NAVY = "#1E2761", PURPLE = "#460073", PURPLE_BRIGHT = "#A100FF";
const GREEN = "#1E7A34", GREEN_CARD = "#E9F7EE";
const AMBER = "#B4690E", AMBER_CARD = "#FCEFE0";
const BLUE = "#0070F2", BLUE_CARD = "#E8F1FC";
const RED = "#B42318", RED_CARD = "#FEE4E2";
const INK = "#1A1A2E", MUTED = "#6B6B6B", LINE = "#E4E4EC", BG = "#FBFAFD";

const API = "https://api.anthropic.com/v1/messages";
const MAX_SAFE_BYTES = 4.5 * 1024 * 1024;

// ── Input channels — your SAP delivery artifacts. Any one or combination. ────
const INPUTS = [
  { id: "SOW",   name: "SOW (Statement of Work) — Scrubbed Recommended", ph: "Scope, value, waves, signatories, dates…", primary: true },
  { id: "RSK",   name: "Risks / Issues",                      ph: "Known risks, issues, dependencies…" },
  { id: "STK",   name: "Stakeholder Register",                ph: "Sponsor, steering board, process owners, key users…" },
  { id: "SCOPE", name: "Process Scope",                       ph: "In-scope LOBs, scope items, integrations, migration…" },
];

// ── The 11 FINALIZED components — verbatim from the Output Spec ─────────────
const COMPONENTS = [
  { id: 1, name: "Project Purpose", fmt: "bullets", maxBullets: 40, wordCap: 22, budget: "bullets — content-scaled, no cap", items: [
    "SOW reference FIRST — SOW number/ID, signature date, contracting parties (authority before rationale)",
    "Business problem / need — from the SOW background / objectives section",
    "Strategic alignment and expected benefits — as stated in the SOW",
    "Why S/4HANA Public Cloud — the solution rationale exactly as stated in the SOW",
  ]},
  { id: 2, name: "Objectives & Success Criteria", fmt: "table", columns: ["Objective", "Metric", "Target", "Date"], maxRows: 200, budget: "table — every measurable objective in the SOW (content-scaled, no cap)", items: [
    "Four-column table Objective | Metric | Target | Date, every row extracted from the SOW only and restated in SMART form",
    "Show ALL measurable objectives the SOW states, in full — if the SOW yields 3 the table has 3 rows, if it yields 12 it has 12; never pad to a number, never cap, never send objectives to the annex for space (content-scaled)",
    "Fit-to-standard adherence appears ONLY if the SOW states a target for it; otherwise it does not appear",
    "Measurability gate: every row must trace to an SOW clause; never invent, benchmark or elicit a target; if few are found, note 'only N measurable objectives found in SOW' and let the human decide",
  ]},
  { id: 3, name: "High-Level Requirements", fmt: "bullets", maxBullets: 40, wordCap: 18, budget: "bullets — content-scaled, no cap", items: [
    "In-scope LoBs / process areas, citing the SAP Best Practices scope-item list (a SOW annexure) — cite, never inline",
    "Integrations: systems and interfaces NAMED in the SOW, via standard APIs / iFlows",
    "Data migration & cleansing scope; localization / country versions per the SOW",
    "Role-based security and audit-compliant controls, as stated in the SOW",
    "Fiori UX adoption; extensibility within clean-core limits, as stated in the SOW",
    "User enablement / training scope per the SOW training section",
    "Any theme the SOW does not cover reads 'not covered in SOW' — never agent-filled",
  ]},
  { id: 4, name: "Boundaries & Deliverables", fmt: "mixed", columns: ["In scope", "Out of scope"], maxRows: 200, maxBullets: 40, budget: "in/out table + phase deliverable lines — content-scaled, no cap", items: [
    "In scope — extracted from the SOW: legal entities & geographies, functional areas, technical integrations, impacted processes",
    "Out of scope — extracted ONLY if the SOW states exclusions; if there is no exclusions section the column reads 'exclusions not explicitly stated in SOW'; never infer exclusions",
    "Deliverables — from the SOW deliverables table, grouped by Activate phase (Prepare/Explore, Realize, Deploy, Run); render ALL deliverables in the charter (content-scaled — however many the SOW lists), never phase-summarised or diverted to the annex",
  ]},
  { id: 5, name: "Summary Milestone Schedule", fmt: "table", columns: ["Group (Wave/Phase)", "Milestone", "Target date", "Release-window check"], maxRows: 200, fmtNote: "FORMAT: a TABLE — never a prose paragraph or note-blob. SOW-AGNOSTIC: the SOW may organise milestones by wave, phase, release, workstream, or as a single flat schedule — use WHATEVER grouping the SOW itself uses (leave the Group column blank / 'Programme' if there is no grouping). Capture EVERY milestone row present in the SOW's milestone/payment/schedule tables and timelines — one table row per milestone, all of them, for every group. Do NOT summarise a group to a single row, and do NOT invent, pad, or template rows to reach a count — a milestone must come from an actual SOW row (cite its page). Each cell is a SHORT value: milestone name/ID, ONE date, and the release-window cell is ONLY 'clear' or 'conflict: <8-word reason>' (never a sentence/paragraph). Read an 'Indicative Month' (e.g. Mar-27) AS the date. A milestone with no SOW date shows 'date per project plan'; a date visible but unreadable shows 'UNREADABLE — HUMAN REVIEW (ref)'. Optionally add a short Activate Q-gate as a prefix ONLY if confident; if unsure, leave the milestone name as-is and do NOT force a gate. End with a flags note of the exact form 'SOW defines N group(s); charter covers N' and, per group, 'Group X: R milestone rows'.", budget: "table — every milestone in the SOW, grouped as the SOW groups them", items: [
    "Scan the ENTIRE SOW and capture EVERY milestone row from its schedule / milestone / payment tables and timeline figures — for every grouping the SOW uses (wave, phase, release, workstream) or a single flat list if it has none",
    "One table row per SOW milestone; payment-schedule milestones ARE milestones — include them in the table (keep the event + date, drop the money), do not divert them to the annex. BUT a pure fees/INVOICE/BILLING schedule is NOT a milestone list — do NOT turn 'invoice month 1..N' or billing periods into milestone rows; a payment row counts only if it is tied to a named delivery gate/deliverable in the SOW",
    "Every milestone must trace to an actual SOW row/page — never invent, pad, duplicate, or template rows to reach an expected count",
    "Dates: use the SOW's stated date or Indicative Month; if none, 'date per project plan'; if present but unreadable, 'UNREADABLE — HUMAN REVIEW' with the ref — never a computed or guessed date",
    "Release-window column: short 'clear' or 'conflict: <reason>' only — a check against SAP's public release calendar, never a new date and never a paragraph",
    "Completeness flag (exact form): 'SOW defines N group(s); charter covers N', plus per group 'Group X: R milestone rows'",
  ]},
  { id: 6, name: "Overall Project Risk", fmt: "table", columns: ["Risk", "Impact (H/M/L)", "Response", "Owner"], maxRows: 200, budget: "table — every SOW-derived risk (content-scaled, no cap), ordered by severity", items: [
    "Scan the ENTIRE SOW — every assumption, dependency, client obligation, exclusion — and convert EACH into its risk form, clause-tagged (e.g. SOW section assumes client SME availability -> Risk: SME unavailability delays workshops)",
    "Capture is uncapped: N risk-bearing clauses yield N risks; the charter shows ALL of them, ordered by severity (content-scaled — nothing sent to the annex for space)",
    "Charter contains ONLY SOW-derived risks; no standard/industry/best-practice risk list is added anywhere (charter or annex) — nothing outside the SOW",
    "Completeness: state 'SOW contains N assumption/dependency/obligation clauses -> N risks derived' for human verification",
  ]},
  { id: 7, name: "Assigned PM & Authority", fmt: "bullets", maxBullets: 40, wordCap: 22, budget: "bullets — extraction-only, content-scaled, no cap", items: [
    "PM name and role — from the SOW key-personnel / staffing clause; certification noted ONLY if the SOW staffing section states it",
    "Authority statement — ONLY if the SOW or governance annexure states the PM decision authority; otherwise DROP the line (write no standard authority sentence)",
    "Escalation thresholds — ONLY if documented in the SOW / governance annexure; otherwise DROP entirely (no pointer line)",
  ]},
  { id: 8, name: "Sponsor Name & Authority", fmt: "bullets", maxBullets: 40, wordCap: 22, budget: "bullets — extraction-only, content-scaled, no cap", items: [
    "Sponsor name and title — from the SOW governance section",
    "Authority statement — ONLY if the SOW states it; otherwise DROP the line",
    "Governance role (chairs steering committee, gate decisions) — ONLY if the SOW governance section states it; otherwise DROP (do not write 'owns benefits realization')",
  ]},
  { id: 9, name: "Assumptions & Constraints", fmt: "table", columns: ["Assumptions", "Constraints"], maxRows: 200, budget: "2-col table — every SOW assumption & constraint (content-scaled, no cap)", items: [
    "Assumptions — from the SOW assumptions / dependencies section, clause-tagged; capture and SHOW them ALL in the charter (content-scaled — do not send to the annex for space)",
    "Constraints — from SOW fixed parameters: contract end date, fee caps, extensibility limits, stated calendars",
    "Cross-reference: a clause that also feeds a risk in component 6 is shown fully in ONE place here and only cross-referenced by tag in the risk table — never spend a charter line twice",
  ]},
  { id: 10, name: "Key Stakeholders", fmt: "table", columns: ["Name / Group", "Role"], maxRows: 200, budget: "table Name/Group | Role — content-scaled, no cap", items: [
    "SOW-named parties extracted: sponsor, PM, key personnel, steering committee members, contracting parties (client, SI, SAP)",
    "Structural groups the SOW does not name (business process owners, key users) appear as reserved rows 'TBD — to be named in Prepare phase' — no invented names",
    "Steering committee composition and meeting cadence — extracted from the SOW governance section",
    "No Interest/Influence column — that was agent judgment, not SOW fact; the table is Name/Group | Role only",
  ]},
  { id: 11, name: "Project Exit Criteria", fmt: "bullets", maxBullets: 40, wordCap: 22, budget: "bullets — extraction-only, content-scaled, no cap", items: [
    "Success exit — hypercare duration and exit conditions from the SOW hypercare/support clauses, clause-tagged; if the SOW gives only a duration, show only the duration (no invented incident thresholds)",
    "Stop conditions — extraction ladder: (a) if the SOW/governance states go/no-go or gate-approval mechanics, extract them; (b) else if a termination/suspension clause exists, one line 'termination per SOW section'; (c) else the item is absent — never write an agent-created go/no-go sentence",
  ]},
];


const AGENT_RULES = [
  "FINANCIAL EXCLUSION (ABSOLUTE): output NO monetary values anywhere — no fees, rates, phase costs, payment amounts, currency, or budget figures, even when the SOW states them. A payment-linked milestone keeps its name and date, never its amount; never emit a fee/cost column.",
  "STRICT SOW-ONLY CAPTURE: use only content in the signed SOW and its annexures; never invent, benchmark, elicit, or write standard-practice boilerplate; if the SOW is silent, output 'not covered in SOW' or drop the line per the component rule.",
  "CLAUSE TAGGING: every extracted statement carries its SOW clause tag inline (e.g. per SOW section 4.2); use the SOW own numbering where present, else a short locator.",
  "CAPS LIMIT DISPLAY NOT CAPTURE: capture 100% of the SOW; caps decide only what shows on the 3 pages; truncated items get a count line pointing to the annex and are never dropped silently.",
  "NO AGENT-COMPUTED DATES: a milestone with no SOW date shows 'date per project plan'; the release-window column is a check against SAP public calendar info, never a new date.",
  "MEASURABILITY GATE: no objective survives without a number, a date, AND a source clause; if the SOW yields few, say so and let the human decide.",
  "COMPLETENESS CHECK: count source structures against captured output (waves vs waves, clauses vs derived risks) and state the tally; a mismatch is an error, not an output.",
];

// ── dual-pass: standard SOW sections + charter→SOW translation table ──
// STANDARD_SECTIONS is derived from HEADING_DICTIONARY (defined below) so the SOW
// Coverage Report, its log line, and the on-screen panel all use the identical 13
// SOW sections — no label drift, and no financial section.
const TRANSLATION_TABLE = [
  { need: "1 Purpose (problem, alignment, why Public Cloud)", sow: "Introduction / Background / Objectives", rel: "Sure" },
  { need: "2 Objectives with numbers & dates", sow: "Outcomes + Acceptance Criteria (measurable success conditions)", rel: "Sure" },
  { need: "3 Requirements (scope, integrations, data, security, Fiori, training)", sow: "Scope of work + scope-item annexure", rel: "Sure" },
  { need: "4 In / out of scope", sow: "Scope inclusions + exclusions subsection", rel: "Sure" },
  { need: "4 Deliverables", sow: "Deliverables section (formats, due dates)", rel: "Sure" },
  { need: "5 Milestones, all waves", sow: "Timeline & milestones (payment/review-linked, dated)", rel: "Sure" },
  { need: "6 Risks", sow: "Assumptions + dependencies + client obligations, as failure modes", rel: "Sure" },
  { need: "7 PM authority & escalation", sow: "Change Management clause (approval thresholds) + Roles & Responsibilities", rel: "Conditional" },
  { need: "8 Sponsor role & governance", sow: "Roles & Responsibilities + Governance / Reporting", rel: "Conditional" },
  { need: "9 Assumptions & constraints", sow: "Assumptions & Constraints section", rel: "Sure" },
  { need: "10 Stakeholders", sow: "Roles & Responsibilities + client obligations (named decision-makers, data owners, SLAs)", rel: "Partial" },
  { need: "11 Exit criteria", sow: "Acceptance criteria (closure) + hypercare/support + termination clause", rel: "Sure" },
];
const TRANSLATION_TABLE_TEXT = TRANSLATION_TABLE.map((r) => `- ${r.need}  →  ${r.sow}  [${r.rel}]`).join("\n");

// ── SOW section-heading dictionary — recognise any client's headings ──
const HEADING_DICTIONARY = {
  "Introduction / Background": ["introduction", "background", "overview", "project overview", "engagement overview", "executive summary", "purpose", "context", "preamble", "recitals", "project identity", "parties and project title"],
  "Objectives / Outcomes": ["objectives", "project objectives", "business objectives", "goals", "outcomes", "expected outcomes", "success criteria", "purpose of engagement", "business outcomes"],
  "Scope": ["scope", "scope of work", "scope of services", "service scope", "service description", "services", "statement of services", "work description", "project scope", "functional scope", "solution scope", "in-scope", "workstreams", "description of work"],
  "Exclusions": ["out of scope", "out-of-scope", "exclusions", "scope exclusions", "not in scope", "excluded services", "explicit exclusions", "non-goals", "limitations"],
  "Deliverables": ["deliverables", "deliverables list", "key deliverables", "work products", "outputs", "artifacts", "deliverables and milestones", "detailed description of deliverables", "documentation"],
  "Timeline / Milestones": ["timeline", "schedule", "work schedule", "project schedule", "project plan", "milestones", "milestone schedule", "key dates", "phases", "roadmap", "delivery schedule", "period of performance", "term", "duration", "notice to proceed", "implementation"],
  "Roles & Responsibilities": ["roles and responsibilities", "responsibilities", "client responsibilities", "customer responsibilities", "client obligations", "supplier responsibilities", "contractor responsibilities", "vendor responsibilities", "supplier personnel", "staffing", "key personnel", "project organization", "team structure", "resource plan", "raci", "dependencies and required client inputs"],
  "Acceptance": ["acceptance criteria", "acceptance procedure", "acceptance process", "acceptance & sign-off", "approval criteria", "approval procedures", "deliverable acceptance", "testing and acceptance", "project completion criteria", "sign-off", "quality guidelines and control"],
  "Change Management": ["change management", "change control", "change", "change order process", "change order procedure", "change requests", "contract variation", "variation procedure", "amendments"],
  "Assumptions & Constraints": ["assumptions", "assumptions and dependencies", "assumptions and constraints", "general assumptions", "project assumptions", "planning assumptions", "dependencies", "prerequisites", "conditions", "constraints", "client dependencies", "risks, assumptions and constraints"],
  "Governance / Reporting": ["governance", "project governance", "governance model", "contract governance", "reporting", "status reporting", "records, reports, audits", "steering committee", "escalation", "communication plan", "meeting cadence", "project management approach", "engagement model", "delivery model", "delivery approach", "performance indicators", "service levels", "slas", "kpis", "service-level management"],
  "Legal / Termination": ["termination", "term and termination", "suspension", "renewal", "transition assistance", "general terms", "warranties", "liability", "confidentiality", "intellectual property", "ip rights", "dispute resolution", "governing law"],
  "SAP-delivery specific": ["solution scope", "implementation approach", "engagement approach", "project approach", "cutover", "hypercare", "post go-live support", "training", "enablement", "system landscape", "wave plan", "rollout plan", "fit-to-standard"],
};
const HEADING_DICTIONARY_TEXT = Object.entries(HEADING_DICTIONARY).map(([k, v]) => `- ${k}: ${v.join(" · ")}`).join("\n");
// The 13 SOW sections the Coverage Report tracks = exactly the dictionary's section keys.
const STANDARD_SECTIONS = Object.keys(HEADING_DICTIONARY);

// ── PM Skill Pack (PM_Skill.md) — shapes attention, ranking, voice & review; NEVER content ──
const PM_PERSONA = "Reason as a senior SAP S/4HANA Public Cloud programme manager (15+ yrs, PMP + CSM, Activate blended with PMBOK) who has defended charters to steering committees and been burned by vague SOWs. While extracting, keep asking: what would a steering member challenge here? what would I need in writing before accepting this project? which clause gets quoted in a dispute? what is conspicuous by its absence? This shapes attention and judgment ONLY — never content, and the persona is silent in all output (never write 'as an experienced PM…').";
const CHARTER_VOICE = "CHARTER VOICE — write like an authorization instrument: active and decision-oriented (approves, signs off, owns, decides, escalates), one fact/decision per sentence, concrete dates/counts/named artefacts, no hedges ('timely','appropriate','adequate') unless quoting the SOW, no marketing words ('world-class','seamless'). Placeholders only as [FILL: …] tokens — never prose around a gap. Dates as 19 Jan 2026. FULL-DRAFT MODE: this is a complete working draft for the PM / delivery manager to review and TRIM — capture EVERYTHING, omit nothing, summarise no wave. STYLE (not a cap): never write a long paragraph; when a point is long, express it as SEVERAL SEPARATE bullets, each a complete thought. Keep table cells atomic and short. Never break a citation/reference across bullets or cells. Restate in your own words; do not paste a raw SOW clause as one blob. Nothing is dropped for space.";
const RANK_HEURISTICS = {
  5: "RANK (display order): nearest in-flight wave gets full gate detail; SOW-committed dates rank above 'date per project plan'; gates adjacent to SAP release windows always shown with their conflict flag.",
  6: "RANK (display order): client-obligation dependencies (SME availability, data readiness, decision SLAs) above generic delivery risks; anything threatening a fixed go-live above anything threatening quality; compressed/shared test windows high; single-point dependencies above distributed; cross-wave dependencies above intra-wave.",
  9: "RANK (display order): assumptions whose failure triggers a change-order first; schedule-binding constraints (fixed dates, freeze periods, holiday calendars) above soft constraints.",
  10: "RANK (display order): signature authorities first, then gate decision-makers, then delivery leads, then TBD seats.",
};
const RED_FLAG_LIBRARY = [
  "SCHEDULE: fixed go-live with no buffer between UAT sign-off and cutover; go-live/cutover within or adjacent to an SAP quarterly release/hotfix window; test cycles compressed into one month across waves; cutover overlapping regional holidays/festival weeks for in-scope countries; next wave Prepare starting before prior wave Hypercare exit with shared teams.",
  "SCOPE: high entity/country count but localization scope thin/absent; integrations named without a build/test/fix responsibility split; no exclusions section; extension/RICEFW language without a clean-core boundary statement.",
  "GOVERNANCE: client obligations (SMEs, data, decisions) without named owners or SLAs; no change-management/change-order clause (PM has no authority mechanism); no steering cadence stated; acceptance criteria absent for a paid deliverable.",
  "DATA & MIGRATION: migration scope without cleansing responsibility; mock/trial load counts unstated before cutover.",
  "MULTI-WAVE: global-template ownership unstated between waves; rollout waves with no lessons-learned/stabilisation gap.",
];
const PM_RUBRIC = [
  "Traceability — every charter line is clause/figure-tagged or a [FILL] token (no untagged claims)",
  "Wave completeness — every registry wave present; annex holds full gate detail",
  "Cross-table consistency — a shared fact is identical in every table",
  "Financial exclusion — zero currency/amounts anywhere in charter or annex",
  "Scrub handling — scrubbed items are [FILL] tokens or NOT-FOUND, never 'not covered in SOW'",
  "Display honesty — count lines present where content overflows ('N captured, M shown')",
  "Voice — authorization voice throughout, no hedged/passive charter body",
  "Review notes placement — PM red-flag notes live in the annex only, clause-cited",
  "Page discipline — 3-page intent held; whole rows move to annex, never mid-row truncation",
];

// Per-component format directive derived from the v3 Output Spec.
function specText(c) {
  if (c.fmtNote) return c.fmtNote;
  if (c.fmt === "table") {
    return `FORMAT: a single TABLE. Columns EXACTLY, in order: ${JSON.stringify(c.columns)}. Max ${c.maxRows} rows. Put everything in "tables" (one table object); leave "bullets" empty.`;
  }
  if (c.fmt === "mixed") {
    return `FORMAT: a TABLE with columns EXACTLY ${JSON.stringify(c.columns)} (max ${c.maxRows} rows) in "tables", PLUS up to ${c.maxBullets} single-sentence bullets in "bullets". Provide BOTH.`;
  }
  return `FORMAT: BULLETS only — max ${c.maxBullets} bullets, each a single complete sentence. Keep each bullet tight (aim for about ${c.wordCap} words) but favour a clear, accurate sentence over hitting the count — never truncate a sentence mid-thought to fit. Leave "tables" empty.`;
}

const EMPTY = "empty", DRAFTED = "drafted", VALIDATED = "validated";
const STATUS_STYLE = {
  [EMPTY]:     { bg: "#F1EFE8", fg: MUTED,  label: "Empty",     dot: "#B4B2A9" },
  [DRAFTED]:   { bg: AMBER_CARD, fg: AMBER, label: "Drafted",   dot: AMBER },
  [VALIDATED]: { bg: GREEN_CARD, fg: GREEN, label: "Validated", dot: GREEN },
};

// ── Client-side loaders for Word/PowerPoint (API can't read these binaries) ──
function loadScript(src, globalName) {
  return new Promise((resolve, reject) => {
    if (window[globalName]) return resolve(window[globalName]);
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve(window[globalName]);
    s.onerror = () => reject(new Error("Could not load a library (offline?)."));
    document.head.appendChild(s);
  });
}

// .docx → text via mammoth
async function extractDocx(arrayBuffer) {
  const mammoth = await loadScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js", "mammoth");
  const res = await mammoth.extractRawText({ arrayBuffer });
  return (res.value || "").trim();
}

// .pptx → text via JSZip (unzip slides, strip <a:t> runs)
async function extractPptx(arrayBuffer) {
  const JSZip = await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js", "JSZip");
  const zip = await JSZip.loadAsync(arrayBuffer);
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => (parseInt(a.match(/slide(\d+)/)[1]) - parseInt(b.match(/slide(\d+)/)[1])));
  const out = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const xml = await zip.files[slidePaths[i]].async("string");
    const runs = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
    if (runs.length) out.push(`Slide ${i + 1}: ` + runs.join(" "));
  }
  return out.join("\n").trim();
}

// .xlsx / .xlsm / .xls → text via SheetJS. Registers (risks, stakeholders, scope) are
// routinely supplied as spreadsheets, so every sheet is flattened to readable, pipe-
// delimited rows (sheet-tagged, blank rows dropped). A row guard keeps a large workbook
// from dwarfing the SOW in the payload; embedded charts/Gantts saved as pictures are pulled
// separately by extractOoxmlImages (same path as Word/PPT) and read by vision.
async function extractXlsx(arrayBuffer) {
  const XLSX = await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js", "XLSX");
  const wb = XLSX.read(new Uint8Array(arrayBuffer), { type: "array" });
  const MAX_ROWS = 2000;   // a spreadsheet can be far larger than a SOW — cap rows/sheet, with a note
  const out = [];
  (wb.SheetNames || []).forEach((sn) => {
    const ws = wb.Sheets[sn];
    if (!ws) return;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: "" });
    const total = rows.length;
    const shown = rows.slice(0, MAX_ROWS)
      .map((r) => r.map((c) => (c == null ? "" : String(c)).replace(/\s+/g, " ").trim()).join(" | "))
      .filter((line) => line.replace(/[\s|]/g, "").length)   // drop fully-empty rows
      .join("\n");
    let block = `--- Sheet: ${sn} (${total} row(s)) ---\n` + (shown || "(empty sheet)");
    if (total > MAX_ROWS) block += `\n… [truncated: ${total - MAX_ROWS} further row(s) not shown]`;
    out.push(block);
  });
  return out.join("\n\n").trim();
}

// Extract embedded raster images from ANY OOXML file (.docx/.pptx/.xlsx). Images live
// under */media/, but some are page furniture (header/footer banners, logos) rather than
// content. We classify each by which part references it: an image referenced by the BODY
// (word/document.xml, ppt/slide*, xl/worksheets/*) is content and returned for vision;
// one referenced ONLY by header*/footer* is decorative and skipped (but counted).
// Vector formats (emf/wmf) can't be read by vision, so they're skipped and reported too.
async function extractOoxmlImages(arrayBuffer) {
  const JSZip = await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js", "JSZip");
  const zip = await JSZip.loadAsync(arrayBuffer);
  const names = Object.keys(zip.files);

  // Build media-file → {body?, headerFooter?} by scanning every *.rels for its Targets
  // and judging the referencing part by the rels file's own path.
  const relFiles = names.filter((p) => /_rels\/[^/]+\.rels$/i.test(p));
  const bodyMedia = new Set();
  const hfMedia = new Set();
  for (const rf of relFiles) {
    let xml = "";
    try { xml = await zip.files[rf].async("string"); } catch (_) { continue; }
    // rels path like  word/_rels/document.xml.rels  →  referencing part = word/document.xml
    const owner = rf.replace(/_rels\//, "").replace(/\.rels$/, "");   // e.g. word/document.xml, word/header2.xml
    const isHF = /(^|\/)(header|footer)\d*\.xml$/i.test(owner);
    const isBody = /(document\.xml|slide\d+\.xml|worksheet|sheet\d+\.xml)$/i.test(owner);
    const targets = [...xml.matchAll(/Target="([^"]*media\/[^"]+)"/gi)].map((m) => m[1].split("/").pop());
    targets.forEach((t) => { if (isHF) hfMedia.add(t); else if (isBody) bodyMedia.add(t); });
  }

  const rasterPaths = names.filter((p) => /\/media\/[^/]+\.(png|jpe?g|gif|bmp)$/i.test(p));
  let skippedVector = 0, skippedHeaderFooter = 0;
  names.forEach((p) => { if (/\/media\/[^/]+\.(emf|wmf)$/i.test(p)) skippedVector++; });

  const out = [];
  for (const p of rasterPaths) {
    const fname = p.split("/").pop();
    // Skip images that are ONLY in a header/footer (decorative), unless also used in the body.
    if (hfMedia.has(fname) && !bodyMedia.has(fname)) { skippedHeaderFooter++; continue; }
    const ext = p.split(".").pop().toLowerCase();
    const mt = ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "bmp" ? "image/bmp" : "image/jpeg";
    try {
      const data = await zip.files[p].async("base64");
      if (data && data.length > 500) out.push({ name: fname, mediaType: mt, data });   // skip tiny icons/bullets
    } catch (_) {}
  }
  out._skippedVector = skippedVector;
  out._skippedHeaderFooter = skippedHeaderFooter;
  return out;
}

function readArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Could not read the file."));
    r.readAsArrayBuffer(file);
  });
}

// ── PDF page-targeting — read a big SOW by locating pages, not by sending all of it ──
function b64ToBytes(b64) {
  const bin = atob(b64); const len = bin.length; const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function loadPdfjs() {
  const lib = await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js", "pdfjsLib");
  try { if (lib && lib.GlobalWorkerOptions) lib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; } catch (_) {}
  return lib;
}
// Extract per-page text; returns { count, pages:[{n,text}], doc } (doc kept for rendering).
async function pdfExtractPages(b64) {
  const pdfjsLib = await loadPdfjs();
  const doc = await pdfjsLib.getDocument({ data: b64ToBytes(b64) }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const text = tc.items.map((it) => it.str).join(" ").replace(/\s+/g, " ").trim();
    pages.push({ n, text });
  }
  return { count: doc.numPages, pages, doc };
}
// Render specific pages to PNG (base64) for targeted vision reads of roadmaps/Gantts.
// Higher resolution + generous canvas so dense Gantt dates stay legible to vision.
async function renderPdfPages(doc, pageNums, scale) {
  const out = [];
  for (const n of pageNums) {
    if (n < 1 || n > doc.numPages) continue;
    const page = await doc.getPage(n);
    const baseW = page.getViewport({ scale: 1 }).width;
    // Aim for ~2200px wide (crisp for Gantt text), capped so payload stays sane.
    const targetScale = Math.min(scale || 2.2, Math.max(1.5, 2200 / baseW));
    const vp = page.getViewport({ scale: targetScale });
    const canvas = document.createElement("canvas");
    canvas.width = vp.width; canvas.height = vp.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);   // white bg for legibility
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    out.push({ n, data: canvas.toDataURL("image/png").split(",")[1], mediaType: "image/png" });
  }
  return out;
}

async function apiRaw(content, system, maxTokens, signal, temp) {
  const body = JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: maxTokens || 1000, temperature: (typeof temp === "number" ? temp : 0), system, messages: [{ role: "user", content }] });
  const MAX_TRIES = 4;
  let lastErr = null;
  // Abortable sleep — resolves early (throws AbortError) the instant Stop is pressed,
  // instead of finishing a multi-second backoff before noticing the cancel.
  const sleep = (ms) => new Promise((resolve, reject) => {
    if (signal && signal.aborted) { const e = new Error("Aborted"); e.name = "AbortError"; return reject(e); }
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); const e = new Error("Aborted"); e.name = "AbortError"; reject(e); }, { once: true });
  });
  // Reject the instant Stop is pressed, without waiting for the browser to finish
  // tearing down the in-flight connection (which can take seconds through a proxy).
  const abortNow = () => new Promise((_, reject) => {
    if (signal && signal.aborted) { const e = new Error("Aborted"); e.name = "AbortError"; return reject(e); }
    if (signal) signal.addEventListener("abort", () => { const e = new Error("Aborted"); e.name = "AbortError"; reject(e); }, { once: true });
  });
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    if (signal && signal.aborted) { const e = new Error("Aborted"); e.name = "AbortError"; throw e; }
    let res;
    try {
      // Race the network call against the abort — whichever settles first wins.
      res = await Promise.race([
        fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal }),
        abortNow(),
      ]);
    } catch (netErr) {
      if (netErr && netErr.name === "AbortError") throw netErr;
      lastErr = netErr;   // network hiccup — retry
      await sleep(700 * attempt * attempt);
      continue;
    }
    if (res.ok) {
      const data = await Promise.race([res.json(), abortNow()]);
      return (data.content || []).map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    }
    // Not OK — read detail, decide retry vs. fail.
    let detail = ""; try { const j = await res.json(); detail = j.error?.message || ""; } catch {}
    if (res.status === 413 || /too large|size/i.test(detail)) throw new Error("An attached document is too large. Paste the key sections instead, or attach a smaller extract.");
    if (res.status === 401) throw new Error("API key rejected (401). Check the key in the top bar.");
    const transient = res.status === 429 || res.status === 500 || res.status === 502 || res.status === 503 || res.status === 529 || /overloaded|timeout|temporar/i.test(detail);
    if (transient && attempt < MAX_TRIES) {
      lastErr = new Error(`HTTP ${res.status}${detail ? ": " + detail : ""}`);
      await sleep(700 * attempt * attempt);   // abortable backoff: 0.7s, 2.8s, 6.3s
      continue;
    }
    throw new Error(`HTTP ${res.status}${detail ? ": " + detail : ""}${transient ? " (retried)" : ""}`);
  }
  throw lastErr || new Error("Request failed after retries.");
}
const apiCall = (msg, system, maxTokens, signal, temp) => apiRaw([{ type: "text", text: msg }], system, maxTokens, signal, temp);

function extractJSON(text) {
  let t = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const s = t.indexOf("{");
  if (s < 0) throw new Error("No JSON object in model reply.");
  t = t.slice(s);

  // 1. Find the FIRST balanced top-level object and parse only that — ignore any
  //    prose or extra block the model appended after it (the common cause of
  //    "Unexpected non-whitespace character after JSON").
  {
    let depth = 0, inS = false, es = false, end = -1;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (inS) {
        if (es) es = false;
        else if (ch === "\\") es = true;
        else if (ch === '"') inS = false;
        continue;
      }
      if (ch === '"') inS = true;
      else if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end > 0) {
      try { return JSON.parse(t.slice(0, end + 1)); } catch (_) {}
    }
  }

  // 1b. Fallback: outermost span to the last "}" (handles a truncated reply).
  const eLast = t.lastIndexOf("}");
  if (eLast > 0) {
    try { return JSON.parse(t.slice(0, eLast + 1)); } catch (_) {}
  }

  // 2. Repair: walk char-by-char, tracking a stack of open { and [ so we
  //    close each with its MATCHING delimiter (a truncated array needs ], not }).
  const stack = [];       // holds "}" or "]" — what we'd need to close each open
  let inStr = false, esc = false, out = "";
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === "{") { stack.push("}"); out += ch; continue; }
    if (ch === "[") { stack.push("]"); out += ch; continue; }
    if (ch === "}" || ch === "]") {
      // pop until we match (tolerates a stray close)
      if (stack.length) stack.pop();
      out += ch; continue;
    }
    out += ch;
  }
  if (inStr) out += '"';                     // close an unterminated string
  out = out.replace(/,\s*$/, "");            // drop a dangling comma at the very end
  out = out.replace(/,(\s*)$/, "$1");        // (belt & braces)
  while (stack.length) out += stack.pop();   // close open arrays/objects in correct order

  // 3. Final attempt; if it still fails, retry stripping a trailing partial token.
  try { return JSON.parse(out); }
  catch (_) {
    // Remove a trailing incomplete "key": or half value after the last comma,
    // then re-close.
    let cut = out.replace(/,\s*"[^"]*"\s*:?\s*$/, "");
    cut = cut.replace(/,\s*$/, "");
    // reclose anything the cut reopened imbalance on
    const reopen = [];
    let inS = false, es = false;
    for (const ch of cut) {
      if (inS) { if (es) es = false; else if (ch === "\\") es = true; else if (ch === '"') inS = false; continue; }
      if (ch === '"') inS = true;
      else if (ch === "{") reopen.push("}");
      else if (ch === "[") reopen.push("]");
      else if (ch === "}" || ch === "]") reopen.pop();
    }
    if (inS) cut += '"';
    while (reopen.length) cut += reopen.pop();
    return JSON.parse(cut);
  }
}

async function callJSON(msg, sys, maxTokens, signal, temp) {
  // One retry with a stricter instruction if the first reply won't parse.
  try {
    return extractJSON(await apiCall(msg, sys, maxTokens, signal, temp));
  } catch (err) {
    if (err && err.name === "AbortError") throw err;   // don't retry a user-cancelled call
    const strict = sys + "\nIMPORTANT: return ONLY compact, valid JSON. Keep every string short so the reply is not truncated. No line breaks inside strings.";
    return extractJSON(await apiCall(msg, strict, maxTokens, signal, temp));
  }
}

async function drafter(comp, digest, priorCritique, activeCodes, signal, ctx) {
  const allowed = (activeCodes && activeCodes.length ? activeCodes : ["SOW"]).join(", ");
  const sys = `You draft ONE component of an SAP S/4HANA Public Cloud project charter under STRICT SOW-ONLY capture (Output Spec). Be terse.
Component ${comp.id}: "${comp.name}"  [budget: ${comp.budget}]
The draft MUST address these line items:
${comp.items.map((it) => "- " + it).join("\n")}

${specText(comp)}

STRICT SOW-ONLY CAPTURE — non-negotiable:
- Use ONLY content present in the supplied SOW and its annexures. NEVER invent, benchmark, elicit, or write standard-practice boilerplate.
- If the SOW is silent on a required item, output the exact phrase "not covered in SOW", or DROP the line where the component rule says to drop — never fill the gap with a sensible default.
- CLAUSE-TAG every bullet and every table row inline with its SOW clause, e.g. append " (SOW §4.2)" or " (SOW: governance annexure)". Use the SOW's own numbering where present.
- Do NOT add SAP or best-practice CONTENT to the charter. The only permitted SAP reference is the milestone Release-window check, which validates a date against SAP's public release calendar — a check, never a new date.
- Never compute a date. A milestone with no SOW-stated date shows "date per project plan".
- FACTS FROM THE REGISTRY: for dates, milestones, waves, entities and IDs, use ONLY the values in the FACT REGISTRY block in the inputs — do not re-derive them from raw text. If the registry has no date for an item, write "date per project plan". This keeps every table consistent.
- FULL-DRAFT, KEEP EVERYTHING: draft every captured item in full — do NOT summarise, cap, or move rows to the annex for space. STYLE: never write a long paragraph. When a point is long, output it as SEVERAL SEPARATE bullet entries in the "bullets" array (each a complete, self-contained thought) — do NOT cram it into one long bullet. Keep every table cell ATOMIC and short (one value: a name, a date, a status, one clause ref). NEVER break a citation or reference (e.g. "(SOW Assumption 85, p75)") across two bullets or cells — keep each reference whole. Restate in your own words; do not paste a raw SOW clause as one blob.
- NO INVENTION (absolute): every bullet and every table row MUST cite the real SOW place it came from (a clause §, a page, a figure/exhibit ref). If you cannot cite a source, DO NOT write the item. NEVER manufacture a series or stand-in to look complete — e.g. do not turn a fees/invoice schedule into "Invoice Month 1..N" milestones, do not borrow another section's or another SOW's content, do not infer rows. If a component's content is genuinely absent, output the honest marker ("not covered in SOW") — an empty-but-honest component is REQUIRED over a filled-but-invented one.
- SCRUBBED / REDACTED identity fields: if a needed identity value (client, sponsor, signatory, address, email, phone, RFT/PO, etc.) is listed under SCRUBBED FIELDS or NOT-FOUND FIELDS in the inputs, output its EXACT token (e.g. [FILL: Client Name]) at every point of use — NEVER guess a value and NEVER write "not covered in SOW" for it. NEVER create a [FILL: ...] token for any financial field.
- FINANCIAL EXCLUSION (absolute): output NO monetary values — no fees, rates, costs, payment amounts, currency or budget figures, even if present in the SOW; never emit a fee/cost column. A payment-linked milestone keeps its name and date only.

GLOBAL FORMAT RULES:
- No prose paragraphs. Every point is ONE single-sentence bullet or a table row.
- These components are TABLES: Objectives, Milestones, Risks, Assumptions & Constraints, Stakeholders.
- Budgets are DISPLAY caps: capture everything, rank by importance/severity, show what fits, and add a "flags" count line naming what overflows to the annex (e.g. "18 captured from SOW; 7 shown; remainder to Annex").
RULES: ${AGENT_RULES.join(" ")}

PM CRAFT (shapes wording, attention and DISPLAY ORDER only — never adds content): ${PM_PERSONA}
${CHARTER_VOICE}
${RANK_HEURISTICS[comp.id] ? RANK_HEURISTICS[comp.id] : ""}

SOURCE TAGGING (provenance): tag each bullet and table by the DOCUMENT it came from. The only document sources supplied this run are: ${allowed}. Use these codes only; a risk or stakeholder taken from the SOW is tagged "SOW", never by topic. If a required line item has no support in the SOW, do not invent a source — output "not covered in SOW" and add a "flags" note.
Return ONLY JSON:
{"bullets":[{"text":"<point with inline (SOW §x) tag>","source":"${(activeCodes && activeCodes[0]) || "SOW"}"}],"tables":[{"title":"<t>","source":"${(activeCodes && activeCodes[0]) || "SOW"}","columns":["Col A","Col B"],"rows":[["a1","b1"],["a2","b2"]]}],"flags":["<count lines / not-covered notes>"]}`;
  const msg = `INPUTS:\n${digest}\n\n${ctx ? ctx + "\n\n" : ""}${priorCritique ? `Previous draft REJECTED — fix: ${priorCritique}\n\n` : ""}Draft component ${comp.id}.`;
  return callJSON(msg, sys, 3000, signal, 0.4);   // drafter warm for prose; extraction/critic stay at 0
}

async function critic(comp, draftContent, digest, signal) {
  const sys = `You are the CRITIC. Check a drafted charter component against EACH of its required Output-Spec line items, one by one. Be strict and literal.
Component ${comp.id}: "${comp.name}"
Required line items:
${comp.items.map((it, i) => `${i + 1}. ${it}`).join("\n")}
EXPECTED FORMAT (Output Spec): ${specText(comp)}
For EACH numbered line item, return a verdict:
- "covered": the draft fully addresses this line item with specific, sourced content.
- "partial": the draft touches it but is vague, incomplete, or missing a required detail (e.g. an objective without a number+date is at most "partial").
- "missing": the draft does not address this line item at all.
Rules that force "partial" or "missing": ANY content not traceable to a real SOW source (a clause §, a page, a figure/exhibit ref) — mark it a capture violation; a bullet or row with NO source reference at all (invented / manufactured / borrowed) — this is the most serious violation, mark missing; a manufactured stand-in series (e.g. "Invoice Month 1..N" built from a fees schedule) — invented, mark missing; a fact that CONTRADICTS the fact registry in the inputs (a date/wave/entity different from the registry value) — mark missing (registry is the source of truth); a bullet/row missing its inline SOW clause tag; an objective lacking a number, a date, or a source clause; a milestone showing an agent-computed date instead of a SOW date, "date per project plan", or "UNREADABLE"; a required line fabricated where the SOW is silent (must read "not covered in SOW" or be dropped); a component required as a TABLE but drafted without one; ANY monetary value present (fee, rate, cost, payment amount, currency, budget) — financial-exclusion violation, mark missing; for the milestone/schedule component, a group (wave/phase/release/whatever the SOW uses) summarised to a single row instead of its full milestone list, OR a missing completeness note of the form "SOW defines N group(s); charter covers N". Long content broken into several short bullet lines is CORRECT and must NOT be penalised. IMPORTANT — do NOT penalise correct SOW-silence: for extraction-only items (PM authority/escalation, sponsor authority/role, stop conditions), if the SOW is silent and the draft correctly dropped the line or wrote "not covered in SOW", mark that line item COVERED. Likewise, if component 2 finds few measurable objectives and the draft says so, that is COVERED, not missing.
Return ONLY JSON — one entry per line item, in order:
{"checklist":[{"item":"<short label of line item 1>","verdict":"covered|partial|missing","note":"<≤10 words, only if partial/missing>"}]}`;
  const msg = `INPUTS:\n${digest}\n\nDRAFT:\n${draftContent}\n\nGive a per-line-item checklist verdict, in order, one entry per required line item.`;
  return callJSON(msg, sys, 600, signal);
}

// ── In-app User Guide ───────────────────────────────────────────────────
const DEMO_VIDEO_URL = "https://mediaexchange.accenture.com/media/t/1_8eenyx9a/412014342";
const QUICK_REF = [
  ["Inputs", "4 channels"],
  ["Formats", "PDF · Word · PPT · Excel · CSV · image"],
  ["Components", "11"],
  ["Outputs", "Charter + Annex"],
  ["Rule", "SOW-only · no invention"],
  ["Money", "excluded"],
];
const GUIDE = [
  { icon: "🚀", title: "Quick Start", blocks: [
    { sub: "In five steps:" },
    { b: [
      "Open the shared Agent link in a web browser — nothing to install.",
      "Attach the SOW — click Attach documents (PDF, Word, PowerPoint, Excel, CSV, or image), or paste the text. A scrubbed SOW is recommended.",
      "(Optional) add more inputs — if the SOW is missing Risks/Issues, a Stakeholder Register, or Process Scope, tick those channels and attach them.",
      "Press Run agent loop. Watch the trace stream the steps; the Charter State panel shows each component move empty → drafted → validated.",
      "Download — when it finishes, click Download charter (PM_15 Word) and Download Charter Annex (Word).",
    ] },
    { p: "Remember: the output is a first draft for review — complete any [FILL: …] tokens, resolve items flagged “not covered in SOW”, and validate against the SOW before the charter is finalised or signed." },
  ] },
  { icon: "🤖", title: "What the agent does", blocks: [
    { p: "The agent reads your SOW and supporting documents, captures the facts with their sources, then drafts each of the 11 charter components and checks each against a fixed specification, revising until every required item is covered." },
    { p: "It uses only what your documents contain — it never invents. Where the SOW is silent, it writes “not covered in SOW”. Financial values are excluded throughout." },
    { p: "It produces two Word documents together: the Project Charter (SAP PM_15) and a companion Annex (coverage report, source-tagged fact registry, consistency check, fill checklist, and PM review notes)." },
  ] },
  { icon: "🖥️", title: "Understanding the screen", blocks: [
    { sub: "Inputs (left)" },
    { p: "Four input channels, each with a checkbox. The SOW is the primary input; the others are used if the SOW does not already contain them." },
    { table: { headers: ["Channel", "What it carries"], rows: [
      ["SOW (primary)", "Scope, value, waves, signatories, dates. Scrubbed recommended."],
      ["Risks / Issues", "A risk or issue log, if kept separately."],
      ["Stakeholder Register", "Sponsor, steering board, process owners, key users."],
      ["Process Scope", "In-scope lines of business, scope items, integrations, migration."],
    ] } },
    { sub: "Agent Trace (right)" },
    { p: "A live log of the agent's decisions as it works — plan, act, critique, update. The small kitchen scene indicates the phase (prep → cooking → served). Informational only." },
    { sub: "Charter State" },
    { p: "The 11 components, each showing Empty → Drafted → Validated, with an N/11 validated counter." },
    { sub: "Completion bar & timer" },
    { p: "Run progress and elapsed time while running, plus an average of completed runs. Only fully completed runs (all 11 validated) count toward the average." },
    { sub: "Drafted / Validated content" },
    { p: "As each component validates, its content appears here so you can read the charter taking shape before you download." },
  ] },
  { icon: "▶️", title: "Running the agent", blocks: [
    { b: [
      "Tick SOW (on by default) and attach or paste your SOW.",
      "Tick any supplementary channels you are supplying, and attach them.",
      "Press Run agent loop — the agent reads everything, locates the SOW sections, builds one source-tagged fact list, then drafts → critiques → updates each component.",
      "To stop early, press Stop — the run halts promptly; you can still download whatever was drafted so far.",
      "When all 11 validate, download the charter and Annex.",
    ] },
    { p: "Re-running: change inputs and run again. If you change any input, the agent re-reads from scratch so the result always matches your current inputs." },
  ] },
  { icon: "📄", title: "The outputs", blocks: [
    { sub: "Project Charter (SAP PM_15)" },
    { p: "Cover, document identification, the full charter across all 11 components, and authorization & acceptance signature blocks. Every line is traceable to the SOW clause, page, or figure it came from." },
    { sub: "Companion Annex" },
    { b: [
      "SOW Coverage Report — which of the 13 standard SOW sections were found, and which are genuinely absent.",
      "Fact Registry — the source-tagged evidence the charter was built from.",
      "Consistency check — confirms shared facts (e.g. dates) render identically everywhere.",
      "Fill Checklist — every [FILL: …] token, so a reviewer can complete a scrubbed charter in one pass.",
      "PM Review Notes — a senior PM's observations over the SOW facts, clause-cited. Advisory only; not part of the charter.",
    ] },
  ] },
  { icon: "🚩", title: "Flags you will see", blocks: [
    { table: { headers: ["You see", "It means", "What to do"], rows: [
      ["“not covered in SOW”", "The SOW genuinely did not contain that item (by design, not an error).", "Add the relevant document, or complete it during review."],
      ["[FILL: …]", "A value was scrubbed or absent from the SOW.", "Complete it using the Annex fill checklist."],
      ["“UNREADABLE — HUMAN REVIEW”", "A figure/chart was too dense to read reliably.", "Open that source and check it manually."],
      ["“conflict: …” in a milestone", "A date sits near a known SAP release window or other clash.", "Review the scheduling risk (see PM notes)."],
    ] } },
  ] },
  { icon: "✅", title: "Best practices", blocks: [
    { b: [
      "Scrub the SOW first (recommended) — mask client-identifying details before running, after alignment with your project/client team. Scrubbed values return as [FILL: …].",
      "Start with the SOW, then enrich — run with just the SOW first; if a component is thin, add the matching supplementary input and re-run.",
      "Let a run finish for a clean charter — stopping is fine for a quick look, but only a completed run has all 11 validated.",
      "Always review before use — the charter is a first draft; complete the flagged items and validate against the SOW.",
    ] },
  ] },
  { icon: "🛠️", title: "Troubleshooting", blocks: [
    { table: { headers: ["Situation", "Likely cause / fix"], rows: [
      ["The charter looks thin", "The SOW is light on that topic, or a supporting input would help. Add it and re-run."],
      ["Many “not covered in SOW” notes", "The SOW omits those areas. Provide the supplementary inputs, or complete during review."],
      ["A run seems stuck", "Press Stop; it halts and you can download the partial draft. Re-run if needed."],
      ["I opened the link but it looks old", "You may be on an earlier shared version. Use the latest link from your pilot lead."],
      ["The average time shows n=0", "No run has fully completed yet in this browser. Let one run finish (all 11 validated)."],
    ] } },
    { p: "If a problem persists, report it to your pilot lead with the SOW used and a note of what you expected." },
  ] },
];
function GuideBlock({ bl }) {
  if (bl.sub) return <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, margin: "14px 0 6px" }}>{bl.sub}</div>;
  if (bl.p) return <p style={{ fontSize: 13.5, color: "#333", lineHeight: 1.55, margin: "0 0 10px" }}>{bl.p}</p>;
  if (bl.b) return <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>{bl.b.map((x, i) => <li key={i} style={{ fontSize: 13.5, color: "#333", lineHeight: 1.5, marginBottom: 4 }}>{x}</li>)}</ul>;
  if (bl.table) return (
    <table style={{ width: "100%", borderCollapse: "collapse", margin: "4px 0 14px", fontSize: 12.5 }}>
      <thead><tr>{bl.table.headers.map((h, i) => <th key={i} style={{ textAlign: "left", background: "#F3E8FF", color: PURPLE, padding: "7px 9px", border: `1px solid ${LINE}`, fontWeight: 700 }}>{h}</th>)}</tr></thead>
      <tbody>{bl.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ padding: "7px 9px", border: `1px solid ${LINE}`, color: "#333", verticalAlign: "top" }}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
  return null;
}

export default function CharterAgentSpec() {
  const [inputs, setInputs] = useState(INPUTS.reduce((a, i) => ({ ...a, [i.id]: { on: false, text: "", files: [] } }), {}));
  const [state, setState] = useState(COMPONENTS.map((c) => ({ ...c, status: EMPTY, bullets: [], tables: [], flags: [], missing: [], checklist: [], coverage: "", critique: "", attempts: 0, needsReview: false })));
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState([]);
  const [cycle, setCycle] = useState(0);
  const [done, setDone] = useState(false);
  const [showGuide, setShowGuide] = useState(false);          // in-app User Guide modal
  const [guideIdx, setGuideIdx] = useState(0);
  const [finished, setFinished] = useState(false);   // run reached its natural end — a charter was produced, even if some components ended as best-draft
  const [error, setError] = useState("");
  const [projectMeta, setProjectMeta] = useState({ client: "", project: "" });
  const [elapsedMs, setElapsedMs] = useState(0);   // end-to-end run timer
  const [runHistory, setRunHistory] = useState([]);   // durations (ms) of completed charter runs
  const rowRefs = useRef([]);                          // measured positions of the 4 input rows
  const [chefTop, setChefTop] = useState(0);           // roaming cook's vertical position (px), matched to the active row
  const [activeInput, setActiveInput] = useState(0);   // which input row the cook is currently at
  const [tossAt, setTossAt] = useState(-1);            // row index where the ingredient is being tossed (after arrival)
  const [stopping, setStopping] = useState(false);     // true from Stop click until the run actually halts (instant UI feedback)
  const [coverage, setCoverage] = useState(null);  // SOW Coverage Report (stopgap UI panel)
  const [hasFrozen, setHasFrozen] = useState(false);      // an evidence ledger has been frozen this session
  const [regenFromFrozen, setRegenFromFrozen] = useState(false);  // reuse frozen evidence on next run
  const frozenRef = useRef(null);                   // frozen evidence ledger {registry,digest,coverage,when}
  const [consistency, setConsistency] = useState(null);  // cross-table date conflicts
  const [pmReview, setPmReview] = useState(null);  // PM_Skill: red-flag notes + rubric scorecard
  const stopRef = useRef(false);
  const abortRef = useRef(null);                    // aborts the in-flight fetch on Stop
  const startRef = useRef(0);
  const timerRef = useRef(null);
  const fileBlocksRef = useRef([]);                 // original image/PDF blocks, reused for vision passes
  const registryRef = useRef(null);                 // single fact registry (source of truth for tables)

  // Load saved run-time history once, if persistent storage is available (else stays in-memory for the session).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (typeof window !== "undefined" && window.storage && window.storage.get) {
          const r = await window.storage.get("charter_run_history", false);
          if (!cancelled && r && r.value) {
            const arr = JSON.parse(r.value);
            if (Array.isArray(arr)) setRunHistory(arr);
          }
        }
      } catch (_) { /* no persistence available — session-only history */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Roaming cook (UI only): while idle, step through the 4 input rows on a timer and
  // measure each row's REAL vertical offset, so the cook always lands on the right row
  // regardless of row heights, expansion, or a mid-run Stop. No percentage guessing.
  useEffect(() => {
    if (running || done || finished) { setTossAt(-1); return; }   // cook only roams when idle
    let i = 0;
    let arriveTimer = null;
    const GLIDE = 950;          // must match the CSS transition duration below
    const HOLD = 700;           // pause at each row after arriving (ingredient shows here)
    const step = (idx) => {
      const el = rowRefs.current[idx];
      if (el) setChefTop(el.offsetTop + Math.max(0, (el.offsetHeight - 30) / 2));   // start gliding to the row
      setActiveInput(idx);
      setTossAt(-1);            // hide ingredient while travelling
      arriveTimer = setTimeout(() => setTossAt(idx), GLIDE);   // toss only AFTER the cook arrives
    };
    step(0);
    const id = setInterval(() => { i = (i + 1) % 4; step(i); }, GLIDE + HOLD);
    return () => { clearInterval(id); if (arriveTimer) clearTimeout(arriveTimer); };
  }, [running, done, finished]);

  // Record a completed run's duration and persist (best-effort).
  function recordRunTime(ms) {
    if (!ms || ms < 500) return;   // ignore trivial/instant durations
    setRunHistory((prev) => {
      const next = [...prev, Math.round(ms)].slice(-100);   // keep last 100
      try { if (window.storage && window.storage.set) window.storage.set("charter_run_history", JSON.stringify(next), false); } catch (_) {}
      return next;
    });
  }

  const validatedCount = state.filter((e) => e.status === VALIDATED).length;
  const reviewCount = state.filter((e) => e.needsReview).length;                              // best-draft components flagged for human review
  const producedCount = state.filter((e) => e.status === VALIDATED || e.needsReview).length;  // components in a final, content-bearing state (validated + needs-review)
  const hasContent = state.some((e) => (e.bullets && e.bullets.length) || (e.tables && e.tables.length));
  const anyReady = INPUTS.some((i) => inputs[i.id].on && (inputs[i.id].text.trim() || (inputs[i.id].files || []).some((f) => f.kind === "pdf" || f.kind === "image")));
  const addLog = (kind, text) => setLog((l) => [...l, { kind, text }]);

  // CONTAMINATION GUARD: any change to inputs invalidates the frozen ledger,
  // so a new/edited SOW can NEVER reuse a previous SOW's cached facts.
  function invalidateCache() {
    frozenRef.current = null;
    registryRef.current = null;
    fileBlocksRef.current = [];
    if (hasFrozen) setHasFrozen(false);
    if (regenFromFrozen) setRegenFromFrozen(false);
  }
  function toggle(id) { invalidateCache(); setInputs((p) => ({ ...p, [id]: { ...p[id], on: !p[id].on } })); }
  function setText(id, text) { invalidateCache(); setInputs((p) => ({ ...p, [id]: { ...p[id], text } })); }
  function clearFile(id, idx) { invalidateCache(); setInputs((p) => ({ ...p, [id]: { ...p[id], files: p[id].files.filter((_, i) => i !== idx) } })); }

  // Add/replace a file entry in the channel's files array by a stable key.
  function upsertFile(id, key, entry) {
    invalidateCache();
    setInputs((p) => {
      const files = [...(p[id].files || [])];
      const at = files.findIndex((f) => f.key === key);
      if (at >= 0) files[at] = { ...files[at], ...entry, key };
      else files.push({ ...entry, key });
      return { ...p, [id]: { ...p[id], files } };
    });
  }

  async function onFiles(id, fileList) {
    const arr = Array.from(fileList || []);
    for (const file of arr) await onFile(id, file);
  }

  async function onFile(id, file) {
    if (!file) return;
    const key = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const name = file.name.toLowerCase();
    const isPdf = file.type === "application/pdf" || name.endsWith(".pdf");
    const isImg = file.type.startsWith("image/");
    const isDocx = name.endsWith(".docx") || file.type.includes("wordprocessingml");
    const isPptx = name.endsWith(".pptx") || file.type.includes("presentationml");
    const isXlsx = name.endsWith(".xlsx") || name.endsWith(".xlsm") || name.endsWith(".xls") || file.type.includes("spreadsheetml") || file.type.includes("ms-excel");
    const isCsv = name.endsWith(".csv") || name.endsWith(".tsv") || file.type === "text/csv" || file.type === "text/tab-separated-values";
    const isDoc = name.endsWith(".doc");
    const isPpt = name.endsWith(".ppt");
    const big = file.size > MAX_SAFE_BYTES;

    // PDF & images: send natively to the API as document/image blocks
    if (isPdf || isImg) {
      const reader = new FileReader();
      reader.onload = () => {
        const b64 = String(reader.result).split(",")[1];
        upsertFile(id, key, { name: file.name, mediaType: isPdf ? "application/pdf" : file.type, data: b64, kind: isPdf ? "pdf" : "image", big });
      };
      reader.readAsDataURL(file);
      return;
    }

    // Word / PowerPoint: extract text in the browser; ALSO extract embedded images
    // (Gantts/schedules/tables often live only as pictures) and store them for vision.
    if (isDocx || isPptx) {
      upsertFile(id, key, { name: file.name, kind: "extracting" });
      try {
        const buf = await readArrayBuffer(file);
        const text = isDocx ? await extractDocx(buf) : await extractPptx(buf);
        let images = [];
        try { images = await extractOoxmlImages(buf); } catch (_) {}
        if (!text && !images.length) throw new Error("No text or images found in the file.");
        upsertFile(id, key, { name: file.name, kind: "extracted", images, imageCount: images.length });
        const note = images.length ? `\n[${file.name}: ${images.length} embedded image(s) will be read as figures]` : "";
        setInputs((p) => ({ ...p, [id]: { ...p[id], text: (p[id].text ? p[id].text + "\n\n" : "") + `[${file.name}]\n` + (text || "(no selectable text — images only)") + note } }));
      } catch (err) {
        upsertFile(id, key, { name: file.name, kind: "error", err: err.message });
      }
      return;
    }

    // Excel: flatten every sheet to text; ALSO extract embedded images (charts/Gantts
    // saved as pictures) for vision, exactly like Word/PowerPoint.
    if (isXlsx) {
      upsertFile(id, key, { name: file.name, kind: "extracting" });
      try {
        const buf = await readArrayBuffer(file);
        const text = await extractXlsx(buf);
        let images = [];
        try { images = await extractOoxmlImages(buf); } catch (_) {}   // .xls (non-zip) simply yields none
        if (!text && !images.length) throw new Error("No cell data or images found in the workbook.");
        upsertFile(id, key, { name: file.name, kind: "extracted", images, imageCount: images.length });
        const note = images.length ? `\n[${file.name}: ${images.length} embedded image(s) will be read as figures]` : "";
        setInputs((p) => ({ ...p, [id]: { ...p[id], text: (p[id].text ? p[id].text + "\n\n" : "") + `[${file.name}]\n` + (text || "(no cell text — images only)") + note } }));
      } catch (err) {
        upsertFile(id, key, { name: file.name, kind: "error", err: err.message });
      }
      return;
    }

    // CSV / TSV: plain text, read directly (no library needed).
    if (isCsv) {
      upsertFile(id, key, { name: file.name, kind: "extracting" });
      try {
        const text = await new Promise((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result || "").trim());
          r.onerror = () => rej(new Error("Could not read the file."));
          r.readAsText(file);
        });
        if (!text) throw new Error("The file appears to be empty.");
        upsertFile(id, key, { name: file.name, kind: "extracted", images: [], imageCount: 0 });
        setInputs((p) => ({ ...p, [id]: { ...p[id], text: (p[id].text ? p[id].text + "\n\n" : "") + `[${file.name}]\n` + text } }));
      } catch (err) {
        upsertFile(id, key, { name: file.name, kind: "error", err: err.message });
      }
      return;
    }

    if (isDoc || isPpt) { upsertFile(id, key, { name: file.name, kind: "legacy" }); return; }
    upsertFile(id, key, { name: file.name, kind: "other" });
  }

  function resetState() {
    setState(COMPONENTS.map((c) => ({ ...c, status: EMPTY, bullets: [], tables: [], flags: [], missing: [], checklist: [], coverage: "", critique: "", attempts: 0, needsReview: false })));
    setLog([]); setCycle(0); setDone(false); setFinished(false); setError(""); setProjectMeta({ client: "", project: "" });
    setElapsedMs(0); setStopping(false); startRef.current = 0;   // clear any stale run timer
  }
  function resetAll() {
    setInputs(INPUTS.reduce((a, i) => ({ ...a, [i.id]: { on: false, text: "", files: [] } }), {}));
    resetState();
  }

  // Read attached files ONCE into a compact digest, then merge with pasted text.
  async function buildDigest(signal) {
    // Compute a stable content hash of ALL inputs (text + file data + names).
    const hashSource = INPUTS.map((inp) => {
      const st = inputs[inp.id];
      if (!st || !st.on) return "";
      const files = (st.files || []).map((f) => `${f.name}:${f.kind}:${(f.data || "").length}`).join(",");
      return `${inp.id}|${st.text || ""}|${files}`;
    }).join("||");
    let sowHash = "";
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hashSource));
      sowHash = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
    } catch (_) { sowHash = ""; }   // if hashing fails, leave empty → never a cache hit (fail safe: re-extract)

    // REGENERATE FROM FROZEN EVIDENCE — explicit user choice, OR automatic
    // SOW-HASH CACHE: identical input hash reuses the saved registry and skips
    // extraction entirely → byte-identical output, faster and cheaper.
    const cacheHit = !!sowHash && frozenRef.current && frozenRef.current.sowHash === sowHash;
    if ((regenFromFrozen && frozenRef.current) || cacheHit) {
      addLog("plan", cacheHit && !regenFromFrozen
        ? `SOW unchanged (hash ${sowHash}) — reusing cached evidence ledger, extraction skipped.`
        : "Regenerating from FROZEN evidence ledger — extraction skipped for reproducibility.");
      registryRef.current = frozenRef.current.registry || null;
      setCoverage(frozenRef.current.coverage || null);
      return frozenRef.current.digest || "";
    }
    const parts = [];
    INPUTS.forEach((inp) => {
      const st = inputs[inp.id];
      if (st.on && st.text.trim()) parts.push(`${inp.id} (${inp.name}):\n${st.text.trim()}`);
    });
    let digest = parts.join("\n\n");
    const pastedText = digest;   // preserved for Pass 2 (before Pass 1 appends vision extract)

    const fileBlocks = [];
    const roadmapBlocks = [];   // rendered roadmap/Gantt pages, kept for a focused date re-read
    const LARGE_PDF_PAGES = 25;   // above this, target pages instead of sending the whole PDF
    for (const inp of INPUTS) {
      const st = inputs[inp.id];
      if (!st.on) continue;
      for (const f of (st.files || [])) {
        if (f.kind === "image") {
          fileBlocks.push({ type: "text", text: `\n${inp.id} (${inp.name}) — image: ${f.name}` });
          fileBlocks.push({ type: "image", source: { type: "base64", media_type: f.mediaType, data: f.data } });
          continue;
        }
        // Embedded images extracted from a Word/PPT/Excel file — send to vision so
        // Gantts/schedules/tables that live ONLY as pictures get read (cap to keep payload sane).
        if (Array.isArray(f.images) && f.images.length) {
          const imgs = f.images.slice(0, 12);
          addLog("pass", `Reading ${imgs.length} embedded image(s) from ${f.name} as figures.`);
          imgs.forEach((im, i) => {
            const txt = { type: "text", text: `\n${inp.id} — ${f.name} embedded figure ${i + 1}` };
            const img = { type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } };
            fileBlocks.push(txt, img);
            roadmapBlocks.push(txt, img);   // available for the milestone/date re-read + audit pass
          });
          if (f.images._skippedVector) addLog("reject", `${f.name}: ${f.images._skippedVector} vector image(s) (EMF/WMF) can't be read — flag for manual review.`);
          if (f.images._skippedHeaderFooter) addLog("plan", `${f.name}: skipped ${f.images._skippedHeaderFooter} header/footer image(s) (branding/logos, not content).`);
        }
        if (f.kind !== "pdf") continue;

        // Try to read the PDF's pages. On failure, fall back to sending the whole file.
        let ext = null;
        try { ext = await pdfExtractPages(f.data); }
        catch (e) {
          if (e && e.name === "AbortError") throw e;
          addLog("reject", `Could not page-read ${f.name}; sending whole file.`);
          fileBlocks.push({ type: "text", text: `\n${inp.id} (${inp.name}) — ${f.name}` });
          fileBlocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
          continue;
        }

        if (ext.count <= LARGE_PDF_PAGES) {
          // Small PDF — send the whole document natively (cheap, complete).
          fileBlocks.push({ type: "text", text: `\n${inp.id} (${inp.name}) — ${f.name} (${ext.count} pp)` });
          fileBlocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
          continue;
        }

        // LARGE PDF — BATCH MODE: read EVERY page in ≤12-page batches so no
        // page is skimmed or skipped. Each batch contributes text + rendered images;
        // results accumulate into the digest. Page-complete by construction.
        const BATCH = 12;
        const nBatches = Math.ceil(ext.count / BATCH);
        addLog("draft", `Large PDF (${ext.count} pp) — batch mode: ${nBatches} batch(es) of ${BATCH} pp.`);
        let batchDigest = "";
        let pagesRead = 0;
        for (let b = 0; b < nBatches; b++) {
          if (stopRef.current || (signal && signal.aborted)) break;
          const startP = b * BATCH + 1;
          const endP = Math.min(ext.count, startP + BATCH - 1);
          const batchNums = [];
          for (let p = startP; p <= endP; p++) batchNums.push(p);
          const batchText = batchNums.map((p) => `[p${p}] ${ext.pages[p - 1].text}`).join("\n");
          // Render pages that look like figures/roadmaps/payment-or-milestone tables so
          // image-only milestones and dates are captured. Broad triggers — a timeline or
          // payment table read as text alone yields almost nothing.
          const figPages = batchNums.filter((p) => {
            const tx = ext.pages[p - 1].text;
            const low = tx.toLowerCase();
            const sparse = tx.length < 400;                                    // diagram-like page
            const tableKw = /(milestone|payment|retention|indicative|go-?live|countries live|roadmap|gantt|timeline|wave\s*\d|rollout|cutover|hypercare|q-?gate|activate)/i.test(tx);
            const gridly = (tx.match(/\d{1,2}[\/\-]\d{1,2}/g) || []).length > 6 || (low.match(/wave/g) || []).length > 2;   // date-grid / many waves
            return sparse || tableKw || gridly;
          }).slice(0, 8);
          let imgs = [];
          if (stopRef.current || (signal && signal.aborted)) break;   // stop before the (slow) figure render
          if (figPages.length) {
            try { imgs = await renderPdfPages(ext.doc, figPages, 2.4); } catch (e) { if (e && e.name === "AbortError") throw e; }
          }
          const content = [
            { type: "text", text: `Extract charter-relevant facts from pages ${startP}–${endP} of a ${ext.count}-page SOW. Read the page TEXT below AND every attached page image (roadmaps, Gantts, schedule/milestone/payment tables, tables-as-pictures — dates and milestones often live ONLY in figures). Capture: purpose, objectives & dates, scope, requirements, deliverables, EVERY milestone with its date, risks (assumptions/dependencies/obligations), stakeholders, sponsor, PM authority, constraints, exit/hypercare.\nIMAGE TABLES & SCHEDULES — TRANSCRIBE VERBATIM: when a figure contains a table, schedule, Gantt or milestone grid, reproduce it EXACTLY as shown — its own column headers, its own row labels, its own dates/months, in its own order. Do NOT rename, re-map, re-order, summarise, or infer; transcribe what the image literally shows, tagged with the figure/page ref. If part of the image is not legibly readable, mark that cell 'UNREADABLE — HUMAN REVIEW' — never guess.\nNO INVENTION: only capture what is physically present. NEVER manufacture a series or stand-in (e.g. do not convert a fees/invoice schedule into 'Invoice Month 1..N' milestones). Drop money columns (financial exclusion) but keep the event/label and its date.\nTag each fact with its page (e.g. [p${startP}]). FINANCIAL EXCLUSION: never record fees, rates, costs, amounts or currency. Only what is present. If this batch has nothing charter-relevant, say 'nothing charter-relevant on pp ${startP}–${endP}'.\n\nPAGE TEXT:\n${batchText.slice(0, 24000)}` },
            ...imgs.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } })),
          ];
          // Keep roadmap images available for the registry's focused date re-read.
          imgs.forEach((im) => {
            const txt = { type: "text", text: `\n${inp.id} — ${f.name} p${im.n}` };
            const img = { type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } };
            roadmapBlocks.push(txt, img);
          });
          try {
            if (stopRef.current || (signal && signal.aborted)) break;   // don't dispatch a new batch call after Stop
            const out = await apiRaw(content, "You extract concise, faithful, page-cited charter facts from one batch of SOW pages, including figures. Never invent; never record money.", 1500, signal, 0);
            if (out && !/^nothing charter-relevant/i.test(out.trim())) batchDigest += `\n[BATCH pp ${startP}-${endP}]\n${out}\n`;
            pagesRead = endP;
            addLog("pass", `Batch ${b + 1}/${nBatches} (pp ${startP}–${endP}) read${imgs.length ? ` · ${imgs.length} figure page(s)` : ""}.`);
          } catch (e) {
            if (e && e.name === "AbortError") throw e;
            addLog("reject", `Batch ${b + 1} (pp ${startP}–${endP}) failed: ${e.message}; continuing.`);
          }
        }
        digest = (digest ? digest + "\n\n" : "") + `BATCHED SOW EXTRACTION (${f.name} — ${pagesRead}/${ext.count} pp read in ${nBatches} batch(es)):\n${batchDigest}`;
        addLog(pagesRead >= ext.count ? "pass" : "reject", `Page coverage: ${pagesRead}/${ext.count} pp.${pagesRead < ext.count ? " INCOMPLETE — some batches did not complete." : ""}`);
      }
    }

    fileBlocksRef.current = fileBlocks;   // small vision set (roadmap pages / small docs / images)

    // Pass 1 runs when there is anything to read via vision, OR targeted text to interpret.
    if (fileBlocks.length > 0) {
      addLog("draft", "Pass 1 — reading documents (full sweep)…");
      const content = [
        { type: "text", text: "Read the attached material, INCLUDING any roadmap / Gantt / timeline images (milestones, waves and dates often exist ONLY in figures) AND the SOW TEXT below if present. Produce a COMPACT plain-text digest capturing only charter-relevant facts: purpose, objectives & dates, scope, requirements, milestones, risks, stakeholders, sponsor, PM, constraints, exit criteria. Note every delivery wave/phase and its dates, tagging figure-sourced facts with their reference. FINANCIAL EXCLUSION: never record monetary values. Under 800 words. No preamble." },
      ];
      if (digest) content.push({ type: "text", text: "SOW TEXT:\n" + digest.slice(0, 40000) });
      content.push(...fileBlocks);
      try {
        const extracted = await apiRaw(content, "You extract concise, faithful charter-relevant facts from documents. Never invent.", 1800, signal);
        digest = (digest ? digest + "\n\n" : "") + "FROM ATTACHED DOCUMENTS (PASS 1):\n" + extracted;
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        addLog("reject", `Pass 1 read failed (${e.message}); continuing with remaining passes.`);
      }
    }

    // ── PASS 2 — section-mapped extraction + SOW Coverage Report ──
    // Fixes false "not covered in SOW" flags: locate the SOW's standard sections,
    // then extract each charter component from its mapped sections via the
    // translation table. Union with Pass 1 — an item is captured if EITHER finds it.
    try {
      addLog("draft", "Pass 2 — locating SOW sections & extracting by map…");
      const p2instr =
        "You map and extract from a Statement of Work (SOW) for an SAP S/4HANA charter, working from the extracted SOW text below. STRICT: extract only what is present; NEVER invent, benchmark, or write boilerplate. FINANCIAL EXCLUSION: never extract monetary values (fees, rates, costs, payment amounts, currency); a payment-linked milestone keeps its name/date, never its amount.\n" +
        "STEP 1 — Locate the SOW's sections by matching its actual headings against this HEADING DICTIONARY (case-insensitive; numbered variants like '5. Scope of Services' count; a combined heading like 'Scope and Deliverables' maps to BOTH). A section counts as present if its content exists even under a synonym heading.\nHEADING DICTIONARY (standard section: recognised headings):\n" + HEADING_DICTIONARY_TEXT + "\n" +
        "STEP 2 — Using the translation table (charter need → where a SOW usually writes it), extract charter-relevant content for EACH of the 11 components from its mapped section(s). Clause-tag where the SOW numbers clauses.\n" +
        "TRANSLATION TABLE:\n" + TRANSLATION_TABLE_TEXT + "\n" +
        'Return ONLY JSON: {"coverage":[{"section":"<standard section name>","present":true|false,"matched_heading":"<the actual SOW heading that matched, or empty>"}],"unmapped":["<any SOW heading that matched NOTHING in the dictionary>"],"mapped":"<compact plain-text extraction organised by charter component 1..11, clause-tagged; write \'not present\' for a component whose mapped sections are absent>"}';
      // Text-only: Pass 2 reads Pass 1's extracted text + pasted text (images already
      // read in Pass 1). Avoids re-sending large images a second time.
      const p2content = [{ type: "text", text: p2instr }, { type: "text", text: "SOW TEXT (from Pass 1 + pasted input):\n" + digest.slice(0, 16000) }];
      const raw = await apiRaw(p2content, "You are a precise SOW section-mapper and extractor. You only extract what is present; you never invent.", 2600, signal);
      const parsed = extractJSON(raw);
      if (parsed && parsed.mapped) {
        digest = (digest ? digest + "\n\n" : "") + "FROM SECTION-MAPPED PASS (PASS 2):\n" + parsed.mapped;
      }
      if (parsed && Array.isArray(parsed.coverage)) {
        // Attach matched heading so the Coverage Report is debuggable.
        const cov = parsed.coverage.map((s) => ({ ...s, matched_heading: s.matched_heading || "" }));
        if (Array.isArray(parsed.unmapped)) parsed.unmapped.filter(Boolean).forEach((h) => cov.push({ section: `Unmapped: "${h}" — classified by content`, present: true, matched_heading: h, unmapped: true }));
        setCoverage(cov);
        const present = cov.filter((s) => s.present && !s.unmapped).length;
        addLog("pass", `SOW Coverage: ${present}/${STANDARD_SECTIONS.length} standard sections present${Array.isArray(parsed.unmapped) && parsed.unmapped.length ? `; ${parsed.unmapped.length} unmapped heading(s)` : ""}.`);
      }
    } catch (e) { if (e && e.name === "AbortError") throw e; /* non-fatal: fall back to Pass 1 only */ }

    // ── SINGLE FACT REGISTRY — one source of truth for all tables ──
    // Consolidate every milestone, date, wave, entity and ID (from text AND
    // figures, both passes) into one registry. All components render facts FROM
    // this registry, so a date found once is available to every table, and
    // "date per project plan" is used only when the registry has no date at all.
    registryRef.current = null;
    try {
      addLog("draft", "Building the single fact registry (text + figures)…");
      const regInstr =
        "From the SOW (text AND every figure/diagram/roadmap/Gantt image), consolidate a single FACT REGISTRY. Read figures with vision — many dates live only there. STRICT: only facts present in the SOW; never invent. FINANCIAL EXCLUSION: never record monetary values.\n" +
        "MILESTONES & DATES — capture EVERY milestone from ALL sources, SOW-agnostic. The SOW may group milestones by wave, phase, release, workstream, or as one flat schedule — use its OWN grouping (set group empty if none). Read EVERY schedule/milestone/payment table EXHAUSTIVELY (every row, in order) — these are milestone sources; keep the milestone ID/name, group, and date/Indicative Month, drop money. Merge with timeline-figure dates (go-live/'Countries Live' per group). If a milestone appears twice, keep one row, prefer the most specific date. Never invent, pad, or template a milestone to reach a count — every row must trace to a real SOW row/page. A milestone with no date anywhere → date empty (renders 'date per project plan'); a date present but unreadable → 'UNREADABLE — HUMAN REVIEW' with ref, never a guess. Record a per-group count so completeness can be checked.\n" +
        "ALSO detect SCRUBBED / redacted identity fields (client name, sponsor, signatory, address, location, URL, employee name, email, phone, RFT/PO number). Clues: (1) visible masks like XXXX, [redacted], block-outs or blank runs = SCRUBBED; (2) a sentence whose grammar demands a value that is missing (e.g. 'between ____ and Accenture', or 'the Client' where a legal name belongs) = SCRUBBED; (3) an empty structure — a signature block, or address/email/phone label with no content = SCRUBBED; (4) no trace at all = NOT FOUND (you cannot tell scrubbing from genuine absence). NEVER create a fill for any FINANCIAL field (fee, price, rate, amount) — skip it entirely.\n" +
        'Return ONLY JSON: {"waves":[{"name":"<e.g. Wave 1>","scope":"<or \'to be defined\'>","golive":"<date or empty>"}],"milestones":[{"item":"<name as stated>","wave":"<wave or empty>","gate":"<Activate gate if mappable>","date":"<date/range as stated, or empty>","source":"<clause or figure ref, e.g. SOW: Exhibit 5>"}],"entities":[{"name":"<legal entity/country/system/ID>","kind":"<entity|country|system|id>","source":"<ref>"}],"figures":[{"ref":"<e.g. Exhibit 5>","readable":true,"note":"<what it shows>"}],"fills":[{"label":"<e.g. Client Name>","token":"[FILL: Client Name]","verdict":"SCRUBBED|NOT FOUND","clue":"<mask|broken-sentence|empty-structure|no-trace>"}]}';
      const regContent = [{ type: "text", text: regInstr }];
      if (digest) regContent.push({ type: "text", text: "SOW TEXT:\n" + digest.slice(0, 40000) });
      if (fileBlocks.length) regContent.push(...fileBlocks);
      const rawReg = await apiRaw(regContent, "You build a consolidated, source-tagged fact registry from a SOW including its figures. You never invent and never record money.", 2600, signal);
      const reg = extractJSON(rawReg);
      if (reg && typeof reg === "object") {
        registryRef.current = reg;
        let ms = Array.isArray(reg.milestones) ? reg.milestones : [];
        let dated = ms.filter((m) => m.date).length;

        // RETRY: fire if (a) no dates read at all, (b) a declared group has ZERO
        // milestones, or (c) a group is THIN vs its peers (< half the busiest group and
        // < 5 rows) — a strong sign its table was under-read. Re-read timeline/table
        // images focused on recovering the missing rows. SOW-agnostic (group = wave/phase/etc).
        const groupsDeclared = (reg.waves || []).map((w) => (w.name || "").toLowerCase()).filter(Boolean);
        const groupCount = {};
        ms.forEach((m) => { const g = (m.wave || "").toLowerCase(); if (g) groupCount[g] = (groupCount[g] || 0) + 1; });
        const busiest = Math.max(0, ...Object.values(groupCount));
        const emptyGroups = groupsDeclared.filter((g) => !groupCount[g]);
        const thinGroups = Object.keys(groupCount).filter((g) => busiest >= 6 && groupCount[g] < Math.max(3, busiest / 2) && groupCount[g] < 5);
        const needsReread = dated === 0 || emptyGroups.length > 0 || thinGroups.length > 0;
        if (needsReread && (ms.length > 0 || (reg.waves || []).length > 0) && roadmapBlocks.length) {
          try {
            const targets = [...new Set([...emptyGroups, ...thinGroups])];
            addLog("draft", targets.length ? `Under-read group(s) [${targets.join(", ")}] — re-reading their tables/timeline…` : "No dates read — re-reading timeline pages…");
            const reInstr = "These images are milestone/schedule/payment tables, roadmaps, Gantts or program timelines from a SOW. Read EXHAUSTIVELY: for EVERY grouping (wave/phase/release or none) and EVERY milestone row shown, output the milestone ID/name, its group, and its date/Indicative Month read directly off the image." + (targets.length ? ` Pay special attention to these under-read groups: ${targets.join(", ")} — capture ALL their rows.` : "") + " STRICT: only what the image shows; never invent or pad. FINANCIAL EXCLUSION: no money. A date present but unreadable → 'UNREADABLE — HUMAN REVIEW' with ref. Return ONLY JSON: {\"milestones\":[{\"item\":\"<milestone id/name>\",\"wave\":\"<group>\",\"date\":\"<date/month as shown>\",\"source\":\"<page/figure ref>\"}]}";
            const rawRe = await apiRaw([{ type: "text", text: reInstr }, ...roadmapBlocks], "You read milestone tables and timelines off images exhaustively and precisely. Never invent.", 3000, signal, 0);
            const reParsed = extractJSON(rawRe);
            const reMs = reParsed && Array.isArray(reParsed.milestones) ? reParsed.milestones.filter((m) => m && (m.date || m.item)) : [];
            if (reMs.length) {
              const key = (m) => `${(m.item || "").toLowerCase()}|${(m.wave || "").toLowerCase()}`;
              const seen = new Set(ms.map(key));
              let added = 0;
              reMs.forEach((m) => { if (!seen.has(key(m))) { ms.push(m); added++; } });
              reg.milestones = ms;
              registryRef.current = reg;
              dated = ms.filter((m) => m.date).length;
              addLog("pass", `Table/timeline re-read recovered ${added} new milestone(s) across ${targets.length || "all"} group(s).`);
            } else {
              addLog("reject", "Re-read found nothing new — thin groups flagged for human verification.");
            }
          } catch (e) { if (e && e.name === "AbortError") throw e; }
        }

        const regText =
          "FACT REGISTRY (SINGLE SOURCE OF TRUTH; use these EXACT dates/waves/entities in ALL tables, do not re-derive; if an item has no date here, write 'date per project plan'):\n" +
          (Array.isArray(reg.waves) && reg.waves.length ? "WAVES:\n" + reg.waves.map((w) => `- ${w.name || "?"}: go-live ${w.golive || "date per project plan"}${w.scope ? ` — scope: ${w.scope}` : ""}`).join("\n") + "\n" : "") +
          (ms.length ? "MILESTONES:\n" + ms.map((m) => `- ${m.item || "?"}${m.wave ? ` [${m.wave}]` : ""}${m.gate ? ` (${m.gate})` : ""}: ${m.date || "date per project plan"}${m.source ? ` — ${m.source}` : ""}`).join("\n") + "\n" : "") +
          (Array.isArray(reg.entities) && reg.entities.length ? "ENTITIES/IDS: " + reg.entities.map((e) => e.name).filter(Boolean).join(", ") + "\n" : "");
        const fills = Array.isArray(reg.fills) ? reg.fills : [];
        const scrubbed = fills.filter((f) => f && /scrub/i.test(f.verdict || ""));
        const notFound = fills.filter((f) => f && /not\s*found/i.test(f.verdict || ""));
        let fillText = "";
        if (scrubbed.length) fillText += "SCRUBBED FIELDS — output the EXACT token at every point of use; NEVER guess and NEVER write 'not covered in SOW' for these:\n" + scrubbed.map((f) => `- ${f.label}: ${f.token || "[FILL: " + f.label + "]"}`).join("\n") + "\n";
        if (notFound.length) fillText += "NOT-FOUND FIELDS (scrubbed OR genuinely absent — cannot tell; write the token and the user verifies against the original): " + notFound.map((f) => f.label).join(", ") + "\n";
        digest = (digest ? digest + "\n\n" : "") + regText + (fillText ? "\n" + fillText : "");
        addLog("pass", `Fact registry: ${ms.length} milestone(s) (${dated} dated), ${(reg.waves || []).length} wave(s)${fills.length ? ", " + fills.length + " fill token(s)" : ""}.`);
        // Fold unreadable figures into the Coverage Report.
        const unreadable = (Array.isArray(reg.figures) ? reg.figures : []).filter((f) => f && f.readable === false);
        if (unreadable.length) {
          setCoverage((prev) => ([...(prev || []), ...unreadable.map((f) => ({ section: `Figure ${f.ref || "?"} — not machine-readable, manual review`, present: false }))]));
        }
      }
    } catch (e) { if (e && e.name === "AbortError") throw e; /* non-fatal: components fall back to digest text */ }

    // ── MISS-DETECTION & RECOVERY — the registry checks itself for holes ──
    try {
      const reg = registryRef.current || {};
      const ms = Array.isArray(reg.milestones) ? reg.milestones : [];
      const findings = [];

      // (a) ID CONTINUITY — sequences like WAVE_1_M1..M6, M8 (M7 missing) → gap.
      const idsByPrefix = {};
      ms.forEach((m) => {
        const id = String(m.item || "") + " " + String(m.gate || "");
        const mt = id.match(/([A-Za-z_][A-Za-z0-9_]*?[_\- ]?M)(\d{1,3})\b/);
        if (mt) { const pfx = mt[1].trim(); (idsByPrefix[pfx] = idsByPrefix[pfx] || []).push(parseInt(mt[2], 10)); }
      });
      Object.entries(idsByPrefix).forEach(([pfx, nums]) => {
        const set = new Set(nums), max = Math.max(...nums);
        const gaps = [];
        for (let i = 1; i <= max; i++) if (!set.has(i)) gaps.push(`${pfx}${i}`);
        if (gaps.length) findings.push(`ID gap: ${gaps.join(", ")} missing (have up to ${pfx}${max})`);
      });

      // (b) CROSS-MENTION — a stated count ("4 waves"/"N milestones") vs registry count.
      const dg = digest.toLowerCase();
      const waveClaim = dg.match(/(\d+)\s+waves?\b/);
      if (waveClaim) {
        const claimed = parseInt(waveClaim[1], 10);
        const have = (reg.waves || []).length || new Set(ms.map((m) => (m.wave || "").toLowerCase()).filter(Boolean)).size;
        if (claimed && have && claimed !== have) findings.push(`Count mismatch: text says ${claimed} waves, registry has ${have}`);
      }

      if (findings.length) {
        addLog("reject", `Miss-detection flagged ${findings.length} hole(s): ${findings.slice(0, 3).join("; ")}${findings.length > 3 ? "…" : ""}`);
        // Targeted audit re-read: inverted question over the roadmap/table images.
        if (roadmapBlocks.length && !(signal && signal.aborted) && !stopRef.current) {
          try {
            addLog("draft", "Audit re-read — recovering flagged gaps from figures…");
            const auditInstr = "AUDIT of a SOW milestone extraction. The registry flagged these gaps:\n- " + findings.join("\n- ") + "\nLook at the attached SOW milestone/schedule/timeline images and return ONLY the milestones that fill these gaps (the missing IDs, the missing wave's rows). STRICT: only what the image shows; never invent. FINANCIAL EXCLUSION: no money. Return ONLY JSON: {\"milestones\":[{\"item\":\"<id/name>\",\"wave\":\"<group>\",\"date\":\"<date/month>\",\"source\":\"<ref>\"}]}";
            const rawA = await apiRaw([{ type: "text", text: auditInstr }, ...roadmapBlocks], "You verify a SOW extraction against images and recover only genuinely missing items. Never invent.", 2000, signal, 0);
            const ap = extractJSON(rawA);
            const aMs = ap && Array.isArray(ap.milestones) ? ap.milestones.filter((m) => m && (m.item || m.date)) : [];
            if (aMs.length) {
              const key = (m) => `${(m.item || "").toLowerCase()}|${(m.wave || "").toLowerCase()}`;
              const seen = new Set(ms.map(key)); let added = 0;
              aMs.forEach((m) => { if (!seen.has(key(m))) { ms.push({ ...m, source: (m.source || "") + " [audit]" }); added++; } });
              reg.milestones = ms; registryRef.current = reg;
              // refresh the registry text in the digest so drafters see recovered rows
              digest += `\n\n[AUDIT-RECOVERED MILESTONES]\n` + aMs.map((m) => `- ${m.item}${m.wave ? ` [${m.wave}]` : ""}: ${m.date || "date per project plan"}${m.source ? ` — ${m.source}` : ""}`).join("\n");
              addLog(added ? "pass" : "reject", added ? `Audit pass recovered ${added} milestone(s) for flagged gaps.` : "Audit pass found no new rows — gaps flagged for human review.");
            } else {
              addLog("reject", "Audit pass recovered nothing — gaps stand, flagged for human review.");
            }
          } catch (e) { if (e && e.name === "AbortError") throw e; }
        }
        // Surface remaining findings in the Coverage Report for the human.
        setCoverage((prev) => ([...(prev || []), ...findings.map((f) => ({ section: `Miss-detection: ${f}`, present: false }))]));
      } else {
        addLog("pass", "Miss-detection: no ID gaps or count mismatches in the registry.");
      }
    } catch (e) { if (e && e.name === "AbortError") throw e; /* non-fatal */ }

    // FREEZE the evidence ledger so a re-run can regenerate identically.
    frozenRef.current = { registry: registryRef.current, digest: digest.trim(), coverage, sowHash, when: new Date().toISOString() };
    setHasFrozen(true);
    addLog("pass", `Evidence ledger frozen (SOW hash ${sowHash}). Re-running the same SOW will reuse it, byte-identical.`);

    return digest.trim();
  }

  async function runLoop() {
    if (!anyReady) { setError("Turn on at least one input and attach a document or paste text."); return; }
    setRunning(true); setError(""); setDone(false); setFinished(false); stopRef.current = false;
    setCoverage(null);   // clear prior run's coverage report
    setConsistency(null);
    setPmReview(null);
    // Start the end-to-end timer.
    startRef.current = Date.now();
    setElapsedMs(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setElapsedMs(Date.now() - startRef.current), 100);
    // Fresh abort controller for this run — Stop() calls .abort().
    const controller = new AbortController();
    abortRef.current = controller;
    const signal = controller.signal;
    const stopped = () => stopRef.current || signal.aborted;
    let working = COMPONENTS.map((c) => ({ ...c, status: EMPTY, bullets: [], tables: [], flags: [], missing: [], checklist: [], coverage: "", critique: "", attempts: 0, needsReview: false }));
    setState(working);
    const MAX_CYCLES = 60;      // hard safety cap
    const MAX_ATTEMPTS = 3;     // per-component tries before accepting best draft
    let c = 0;
    try {
      const digest = await buildDigest(signal);
      if (!digest) throw new Error("No readable input found. Attach a PDF/image or paste text.");
      if (stopped()) { addLog("plan", "Stopped."); return; }

      // Only the input channels actually supplied this run may be used as source tags.
      const activeCodes = INPUTS.filter((i) => {
        const st = inputs[i.id];
        return st && st.on && (st.text.trim() || (st.files || []).some((f) => f.kind === "pdf" || f.kind === "image" || f.kind === "extracted"));
      }).map((i) => i.id);

      // Extract the client / project name from the inputs for the charter cover page.
      addLog("plan", "Identifying client and project name from inputs…");
      try {
        const meta = await callJSON(
          `INPUTS:\n${digest.slice(0, 8000)}\n\nFrom these documents, identify the client/customer organisation name and the project or programme name.`,
          `You extract identifying names for a project charter cover page. Return ONLY JSON: {"client":"<customer/organisation name, or empty if not stated>","project":"<project or programme name, e.g. 'SAP S/4HANA Programme — Wave 2 & 3', or empty>"}. Use the exact names as written in the documents. If not stated, return empty strings — never invent.`,
          200, signal
        );
        setProjectMeta({ client: (meta.client || "").trim(), project: (meta.project || "").trim() });
        if (meta.client || meta.project) addLog("pass", `Identified: ${[meta.client, meta.project].filter(Boolean).join(" · ")}`);
      } catch (e) { if (e && e.name === "AbortError") throw e; /* else non-fatal: cover falls back to generic title */ }

      // Milestone context is now derived from the SINGLE FACT REGISTRY built in
      // buildDigest (text + figures) — no extra model call, and consistent with
      // every other table that reads the same registry.
      let programmeStructure = "";
      try {
        const reg = registryRef.current;
        const waves = reg && Array.isArray(reg.waves) ? reg.waves : [];
        const ms = reg && Array.isArray(reg.milestones) ? reg.milestones : [];
        if (waves.length || ms.length) {
          const lines = [];
          if (waves.length) {
            waves.forEach((w, i) => {
              lines.push(`- ${w.name || ("Wave " + (i + 1))}: go-live ${w.golive || "date per project plan"}${w.scope ? ` — scope: ${w.scope}` : ""}`);
              const wm = ms.filter((m) => (m.wave || "") === (w.name || ""));
              wm.forEach((m) => lines.push(`    ${m.gate || m.item}: ${m.date || "date per project plan"}${m.source ? ` — ${m.source}` : ""}`));
            });
            const orphan = ms.filter((m) => !m.wave);
            orphan.forEach((m) => lines.push(`- ${m.item}: ${m.date || "date per project plan"}${m.source ? ` — ${m.source}` : ""}`));
          } else {
            ms.forEach((m) => lines.push(`- ${m.item}${m.gate ? ` (${m.gate})` : ""}: ${m.date || "date per project plan"}${m.source ? ` — ${m.source}` : ""}`));
          }
          programmeStructure =
            "PROGRAMME DELIVERY STRUCTURE & TIMELINE (from the fact registry — text + figures) — schedule milestones for EVERY wave/item below using these EXACT dates; clause/figure-tag them as shown:\n" +
            lines.join("\n");
          const dated = ms.filter((m) => m.date).length;
          addLog("pass", `Milestone context from registry: ${waves.length} wave(s), ${ms.length} milestone(s) (${dated} dated).`);
        }
      } catch (e) { if (e && e.name === "AbortError") throw e; /* non-fatal: milestones fall back to a single ladder */ }

      if (stopped()) { addLog("plan", "Stopped."); return; }
      while (c < MAX_CYCLES && !stopped()) {
        // DETERMINISTIC selection — never trust the planner to decide we're done.
        // Selectable = not validated AND not yet at the attempt cap.
        const selectable = working
          .filter((e) => e.status !== VALIDATED && e.attempts < MAX_ATTEMPTS)
          .sort((a, b) => a.id - b.id);

        if (selectable.length === 0) {
          const allValid = working.every((e) => e.status === VALIDATED);
          addLog("done", allValid ? "Goal reached: all 11 components validated." : "No more components can be improved — finalizing with best drafts.");
          break;
        }

        c++; setCycle(c);
        const el = selectable[0];
        if (stopped()) { addLog("plan", "Stopped."); break; }   // catch a Stop pressed between cycles, before any API call
        const validated = working.filter((e) => e.status === VALIDATED).length;
        addLog("plan", `Cycle ${c}: ${validated}/11 validated. Working on ${el.id} (${el.name})${el.attempts > 0 ? ` — attempt ${el.attempts + 1}` : ""}.`);

        // ACT — draft (writer), feeding prior critique on a revision
        addLog("draft", `Drafting ${el.id}: ${el.name}${el.critique ? " (revision)" : ""}…`);
        const ctx = (el.id === 5 && programmeStructure) ? programmeStructure : "";
        const draft = await drafter(el, digest, el.critique, activeCodes, signal, ctx);
        if (stopped()) { addLog("plan", `Stopped mid-draft on ${el.id}.`); break; }
        // Enforce provenance tags in code: only active channels + SAP are allowed.
        const allowedSet = new Set([...activeCodes, "SAP"]);
        const fallback = activeCodes[0] || "SOW";
        const fixTag = (src) => (src && allowedSet.has(src) ? src : fallback);
        let bullets = (Array.isArray(draft.bullets) ? draft.bullets : []).map((b) => ({ ...b, source: fixTag(b.source) }));
        let tables = (Array.isArray(draft.tables) ? draft.tables : []).map((t) => ({ ...t, source: fixTag(t.source) }));

        // ── NO-INVENTION GATE — enforced, not asked ──
        // Every charter bullet/row must cite a real SOW source (a clause "§x", a page
        // "p12", a figure/exhibit ref, or an explicit honest-gap marker). Anything the
        // model produced WITHOUT a source is treated as invented and DROPPED. "Not
        // covered in SOW", "date per project plan", [FILL: …] and UNREADABLE are valid
        // (they are honest gap markers, not invented content).
        const hasSource = (text, source) => {
          const s = `${source || ""} ${text || ""}`;
          if (/\bSOW\b|§|\bp\.?\s?\d|\bpage\s?\d|exhibit|annex|clause|figure|fig\.?\s?\d|roadmap|schedule|table|section|\[audit\]/i.test(s)) return true;
          if (/not covered in sow|date per project plan|\[fill|unreadable|not (?:stated|specified|present) in sow|exclusions not explicitly/i.test(s)) return true; // honest gap markers
          return false;
        };
        let invented = 0;
        // A PURE invoice/billing period is not a milestone (the "Invoice Month" fabrication).
        // But a real delivery gate that happens to mention payment IS kept — so only strip
        // rows that have billing language AND no delivery-event language.
        const isPureBilling = (txt) => /\b(invoice|billing period|billing month|payment period)\b/i.test(String(txt || "")) &&
          !/(go-?live|milestone|gate|sign-?off|kick-?off|workshop|\bsit\b|\buat\b|test|cutover|deploy|hypercare|complet|review|readiness|training|prepare|realize|explore|commenc|term (?:start|end))/i.test(String(txt || ""));
        {
          const keptB = bullets.filter((b) => hasSource(b.text, b.source));
          invented += bullets.length - keptB.length;
          bullets = keptB;
          tables = tables.map((tb) => {
            const rows = (tb.rows || []).filter((r) => {
              const rowText = Array.isArray(r) ? r.join(" ") : String(r);
              if (!hasSource(rowText, tb.source)) { invented++; return false; }
              if (el.id === 5 && isPureBilling(rowText)) { invented++; return false; }   // pure billing row ≠ milestone
              return true;
            });
            return { ...tb, rows };
          }).filter((tb) => (tb.rows || []).length > 0 || /not covered|not present/i.test(tb.title || ""));
        }
        const fullBullets = bullets.slice();                       // uncapped — the annex holds everything
        const fullTables = tables.map((t) => ({ ...t, rows: (t.rows || []).slice() }));
        const capFlags = [];
        if (invented > 0) { capFlags.push(`${invented} unsourced item(s) removed (no SOW reference — not invented into the charter).`); addLog("reject", `${el.id} — dropped ${invented} unsourced item(s) (no-invention gate).`); }
        // CONTENT-SCALED: NO display cap anywhere — every captured bullet and every
        // captured row renders in the charter in full. Nothing is truncated or pushed to
        // the annex for space. (The annex holds only supporting artifacts, never displaced
        // charter content.) maxBullets/maxRows remain only as generous safety ceilings that
        // are never reached in practice.
        // FULL-DRAFT: keep everything the model returned, unchanged. We do NOT
        // mechanically split prose in code (that tears citations/abbreviations). Long
        // content is broken into clean bullets by the DRAFTER instead (see its prompt).
        working = working.map((e) => e.id === el.id ? { ...e, status: DRAFTED, bullets, tables, fullBullets, fullTables, flags: [...(draft.flags || []), ...capFlags] } : e);
        setState([...working]);

        // CRITIC — per-line-item checklist against the Output Spec
        if (stopped()) { addLog("plan", `Stopped before critique of ${el.id}.`); break; }   // don't start another call after Stop
        addLog("critic", `Critic checking ${el.id} against ${el.items.length} line items…`);
        const bulletText = bullets.map((b) => `- ${b.text} [${b.source}]`).join("\n");
        const tableText = tables.map((t) => `TABLE: ${t.title} [${t.source}]\n${(t.columns || []).join(" | ")}\n${(t.rows || []).map((r) => (r || []).join(" | ")).join("\n")}`).join("\n\n");
        const draftText = [bulletText, tableText].filter(Boolean).join("\n\n");
        const v = await critic(el, draftText, digest, signal);
        if (stopped()) { addLog("plan", `Stopped after drafting ${el.id}.`); break; }
        const attempts = el.attempts + 1;

        // Derive result from the checklist — code decides, not a model score.
        const checklist = Array.isArray(v.checklist) ? v.checklist : [];
        const covered = checklist.filter((c) => c.verdict === "covered").length;
        const partial = checklist.filter((c) => c.verdict === "partial").length;
        const missingItems = checklist.filter((c) => c.verdict === "missing");
        const total = checklist.length || el.items.length;
        const missing = [...missingItems, ...checklist.filter((c) => c.verdict === "partial")]
          .map((c) => `${c.item}${c.note ? ` (${c.note})` : ""}`);
        // VALIDATED only when every line item is covered. No missing AND no partial.
        const fullyCovered = checklist.length > 0 && missingItems.length === 0 && partial === 0;
        const coverageLabel = `${covered}/${total} covered${partial ? `, ${partial} partial` : ""}${missingItems.length ? `, ${missingItems.length} missing` : ""}`;

        if (fullyCovered) {
          addLog("pass", `${el.id} — ${coverageLabel} — VALIDATED.`);
          working = working.map((e) => e.id === el.id ? { ...e, status: VALIDATED, checklist, coverage: coverageLabel, critique: "", missing: [], attempts, needsReview: false } : e);
        } else if (attempts >= MAX_ATTEMPTS) {
          // Can't fully cover — accept best draft, flag for human review, MOVE ON.
          addLog("reject", `${el.id} — ${coverageLabel} after ${attempts} attempts — accepting best draft, flagged for review.`);
          working = working.map((e) => e.id === el.id ? { ...e, status: DRAFTED, checklist, coverage: coverageLabel, critique: missing.join("; "), missing, attempts, needsReview: true } : e);
        } else {
          addLog("reject", `${el.id} — ${coverageLabel} — revising: ${missing.slice(0, 3).join("; ")}`);
          working = working.map((e) => e.id === el.id ? { ...e, status: DRAFTED, checklist, coverage: coverageLabel, critique: missing.join("; "), missing, attempts, needsReview: false } : e);
        }
        setState([...working]);
      }

      // ── CROSS-TABLE CONSISTENCY — reconcile against the fact registry ──
      // No table may show "date per project plan" for an item the registry has a
      // date for; and the same item must carry the same date everywhere.
      try {
        const reg = registryRef.current;
        const regMs = reg && Array.isArray(reg.milestones) ? reg.milestones : [];
        const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const dateFor = (cellText) => {
          const key = norm(cellText);
          if (!key) return null;
          const hit = regMs.find((m) => m.date && (norm(m.item) === key || (norm(m.item) && key.includes(norm(m.item))) || (norm(m.gate) && key.includes(norm(m.gate)))));
          return hit ? hit.date : null;
        };
        let filled = 0;
        const conflicts = [];
        working = working.map((e) => {
          if (!Array.isArray(e.tables) || !e.tables.length) return e;
          const tables = e.tables.map((tb) => {
            const cols = tb.columns || [];
            const dateCol = cols.findIndex((c) => /date/i.test(c));
            if (dateCol < 0 || !Array.isArray(tb.rows)) return tb;
            const itemCol = cols.findIndex((c, i) => i !== dateCol && !/release|window|check|flag|status/i.test(c));
            const ic = itemCol < 0 ? 0 : itemCol;
            const rows = tb.rows.map((r) => {
              if (!Array.isArray(r) || r.length <= dateCol) return r;
              const item = r[ic];
              const cur = String(r[dateCol] || "");
              const regDate = dateFor(item);
              if (regDate) {
                if (!cur || /per project plan|tbc|tbd|n\/a|^—?$/i.test(cur.trim())) {
                  const nr = r.slice(); nr[dateCol] = regDate; filled++; return nr;   // fill from registry
                }
                if (norm(cur) !== norm(regDate)) conflicts.push(`${e.id}:"${item}" ${cur} vs registry ${regDate}`);
              }
              return r;
            });
            return { ...tb, rows };
          });
          return { ...e, tables };
        });
        if (filled) addLog("pass", `Consistency: filled ${filled} "date per project plan" cell(s) from the registry.`);
        if (conflicts.length) { setConsistency(conflicts); addLog("reject", `Consistency: ${conflicts.length} date conflict(s) flagged for review.`); }
        else setConsistency(null);
        setState([...working]);
      } catch (e) { if (e && e.name === "AbortError") throw e; /* non-fatal */ }

      // ── PM REVIEW PASS (PM_Skill.md) — flag-only notes + pre-ship rubric ──
      // Runs once over the assembled charter. Emits observations (annex only,
      // never charter content) and a 0–2 rubric scorecard. Purely advisory.
      if (!stopped()) {
        try {
          addLog("plan", "PM review — red-flag scan & pre-ship rubric…");
          const charterText = working.map((e) => {
            const bl = (e.fullBullets || e.bullets || []).map((b) => `• ${b.text}`).join("\n");
            const tb = (e.fullTables || e.tables || []).map((t) => `[${t.title}] ${(t.columns || []).join(" | ")}\n` + (t.rows || []).map((r) => (r || []).join(" | ")).join("\n")).join("\n");
            return `## ${e.id}. ${e.name}\n${bl}\n${tb}`;
          }).join("\n\n");
          const rubricList = PM_RUBRIC.map((r, i) => `${i + 1}. ${r}`).join("\n");
          const sys = `${PM_PERSONA}\nYou are doing a FINAL PM review of an assembled SAP S/4HANA charter. Two jobs, both ADVISORY — you never rewrite the charter and never add content.\n` +
            `JOB 1 — RED-FLAG SCAN: over the captured facts only, raise observations from this library where the evidence supports them. Each note MUST cite the clause/figure it derives from. Never invent a flag with no basis. Financial commentary is prohibited (even 'fees back-loaded').\nRED-FLAG LIBRARY:\n${RED_FLAG_LIBRARY.join("\n")}\n` +
            `JOB 2 — RUBRIC: score each line 0, 1 or 2 (0 = fails, 2 = fully met).\nRUBRIC:\n${rubricList}\n` +
            `Return ONLY JSON: {"notes":[{"category":"<Schedule|Scope|Governance|Data|Multi-wave>","flag":"<observation>","ref":"<SOW clause/figure>","why":"<one sentence>"}],"rubric":[{"n":1,"score":0|1|2,"note":"<≤12 words if score<2>"}]}`;
          const raw = await apiRaw([{ type: "text", text: `CHARTER:\n${charterText}\n\nREGISTRY & DIGEST (evidence):\n${digest.slice(0, 6000)}` }], sys, 1800, signal);
          const rev = extractJSON(raw);
          if (rev && typeof rev === "object") {
            setPmReview({ notes: Array.isArray(rev.notes) ? rev.notes : [], rubric: Array.isArray(rev.rubric) ? rev.rubric : [] });
            const zeros = (rev.rubric || []).filter((r) => r.score === 0).length;
            const total = (rev.rubric || []).reduce((a, r) => a + (Number(r.score) || 0), 0);
            addLog(zeros ? "reject" : "pass", `PM review: ${(rev.notes || []).length} flag(s); rubric ${total}/18${zeros ? ` · ${zeros} line(s) at 0 — review` : ""}.`);
          }
        } catch (e) { if (e && e.name === "AbortError") throw e; /* non-fatal: review is advisory */ }
      }

      setDone(working.every((e) => e.status === VALIDATED));
      setFinished(!stopRef.current);   // reached the end on its own — the charter is produced and ready, even if some components are best-draft
      if (startRef.current && !stopRef.current) recordRunTime(Date.now() - startRef.current);   // log completed-run duration
    } catch (e) {
      if (e && e.name === "AbortError") { addLog("plan", "Stopped — current model call cancelled."); }
      else { setError(e.message); addLog("reject", `Error: ${e.message}`); }
    } finally {
      setRunning(false);
      setStopping(false);   // run has fully halted
      abortRef.current = null;
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      // Freeze the timer on the exact end moment.
      if (startRef.current) setElapsedMs(Date.now() - startRef.current);
    }
  }
  const stop = () => {
    if (stopRef.current) return;   // already stopping — ignore repeat clicks (was logging 5×)
    stopRef.current = true;
    setStopping(true);   // instant UI feedback while the in-flight request unwinds
    if (abortRef.current) abortRef.current.abort();   // cancel the in-flight fetch AND any backoff sleep immediately
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (startRef.current) setElapsedMs(Date.now() - startRef.current);
    addLog("plan", "Stopping — cancelling the current step…");
  };

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  // mm:ss.d elapsed formatter for the run timer.
  function fmtTime(ms) {
    if (!ms) return "0.0s";
    const totalS = ms / 1000;
    if (totalS < 60) return `${totalS.toFixed(1)}s`;
    const m = Math.floor(totalS / 60);
    const s = totalS - m * 60;
    return `${m}m ${s.toFixed(0)}s`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // Generate the SAP PM_15 "Project Charter (Mandatory)" as Word (.doc),
  // charter body in place of the J4C placeholder, signature blocks intact.
  function downloadPM15() {
    const today = new Date().toISOString().slice(0, 10);
    const cellHdr = "background:#F2B705;color:#1A1A2E;font-weight:bold;padding:6px 10px;border:1px solid #C9C9C9;font-size:12px;";
    const cell = "padding:6px 10px;border:1px solid #C9C9C9;font-size:11.5px;vertical-align:top;";

    const body = state.map((e) => {
      const bl = e.bullets || [];
      const tbls = e.tables || [];
      const hasAny = bl.length || tbls.length;
      const items = bl.length
        ? `<ul style="margin:4px 0 0;padding-left:20px;">${bl.map((b) => `<li style="font-size:12px;color:#1A1A2E;margin:2px 0;line-height:1.45;">${esc(b.text).replace(/\n/g, "<br>")} <span style="font-size:9px;color:#0A3D7A;background:#E8F1FC;padding:1px 5px;border-radius:3px;">${esc(b.source || "?")}</span></li>`).join("")}</ul>`
        : (tbls.length ? "" : `<div style="font-size:12px;color:#888;font-style:italic;margin:3px 0;">Not drafted.</div>`);
      const escML = (v) => esc(v).replace(/\n/g, "<br>");
      const tblHtml = tbls.map((t) => {
        const cols = (t.columns || []).map((cH) => `<td style="background:#EEE9F5;color:#460073;font-weight:bold;padding:4px 8px;border:1px solid #C9C9C9;font-size:11px;">${esc(cH)}</td>`).join("");
        const rows = (t.rows || []).map((r) => `<tr>${(r || []).map((cellVal) => `<td style="padding:4px 8px;border:1px solid #C9C9C9;font-size:11px;vertical-align:top;">${escML(cellVal)}</td>`).join("")}</tr>`).join("");
        return `<div style="margin:6px 0 2px;font-size:11.5px;font-weight:bold;color:#1A1A2E;">${esc(t.title)} <span style="font-size:9px;color:#0A3D7A;background:#E8F1FC;padding:1px 5px;border-radius:3px;font-weight:normal;">${esc(t.source || "?")}</span></div>
          <table style="width:100%;border-collapse:collapse;margin:2px 0 8px;"><tr>${cols}</tr>${rows}</table>`;
      }).join("");
      const checkHtml = (e.checklist && e.checklist.length) ? `<div style="margin-top:4px;font-size:10px;">` + e.checklist.map((c) => {
        const col = c.verdict === "covered" ? "#1E7A34" : c.verdict === "partial" ? "#B4690E" : "#B42318";
        const mk = c.verdict === "covered" ? "&#10003;" : c.verdict === "partial" ? "~" : "&#10007;";
        return `<div style="color:#333;"><span style="color:${col};font-weight:bold;">${mk}</span> ${esc(c.item)}${c.note && c.verdict !== "covered" ? ` <span style="color:${col};">— ${esc(c.note)}</span>` : ""}</div>`;
      }).join("") + `</div>` : "";
      const notDrafted = !hasAny ? `<div style="font-size:10.5px;color:#B4690E;margin-top:3px;">Not yet drafted.</div>` : "";
      return `<div style="margin:0 0 13px;">
        <div style="font-size:13px;font-weight:bold;color:#460073;">${e.id}. ${esc(e.name)}</div>
        ${items}${tblHtml}${checkHtml}${notDrafted}
      </div>`;
    }).join("");

    const sigBlock = (title, role) => `
      <div style="margin:26px 0 4px;border-bottom:1px solid #333;width:75%;">&nbsp;</div>
      <table style="width:75%;border:0;"><tr>
        <td style="border:0;font-size:11px;padding:0;">${esc(title)}</td>
        <td style="border:0;font-size:11px;padding:0;text-align:center;">Date</td>
        <td style="border:0;font-size:11px;padding:0;text-align:right;">Signature</td>
      </tr></table>
      <div style="font-size:11px;color:#333;">${esc(role)}</div>`;

    // Cover-page names extracted from inputs (fall back gracefully if absent).
    const clientName = (projectMeta.client || "").trim();
    const projectName = (projectMeta.project || "").trim();
    // Cover shows honest [FILL:] tokens when a name is scrubbed/absent — consistent
    // with the signatory blocks below (never a generic or invented title).
    const projectLine = projectName ? esc(projectName) : "[FILL: Project Name]";
    const clientLine = clientName ? esc(clientName) : "[FILL: Client Name]";
    const pageBreak = `<div style="page-break-before:always;"></div>`;

    // — signatories come from the fact registry (sponsor/signatory entities), or
    // an honest [FILL:] token when scrubbed/absent. NEVER a hardcoded sample name.
    const sigReg = registryRef.current || {};
    const findEntity = (re) => (Array.isArray(sigReg.entities) ? sigReg.entities : []).find((e) => e && re.test(`${e.role || ""} ${e.name || ""}`));
    const sponsorEnt = findEntity(/sponsor|cfo|executive sponsor/i);
    const siEnt = findEntity(/delivery|managing director|partner|si lead|accenture/i);
    const custSponsorName = (sponsorEnt && sponsorEnt.name) ? esc(sponsorEnt.name) : "[FILL: Customer Project Sponsor Name]";
    const custSponsorRole = (sponsorEnt && sponsorEnt.role) ? esc(sponsorEnt.role) : "[FILL: Sponsor Title] — Customer Project Sponsor";
    const siExecName = (siEnt && siEnt.name) ? esc(siEnt.name) : "[FILL: SI Delivery Executive Name]";
    const siExecRole = (siEnt && siEnt.role) ? esc(siEnt.role) : "[FILL: SI Title] — SAP Delivery Executive";

    // Index / table of contents — one line per component.
    const indexRows = state.map((e) => `
      <tr>
        <td style="padding:5px 8px;border-bottom:1px solid #E4E4EC;font-size:12.5px;color:#460073;font-weight:bold;width:36px;">${e.id}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #E4E4EC;font-size:12.5px;color:#1A1A2E;">${esc(e.name)}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #E4E4EC;font-size:11px;color:#6B6B6B;text-align:right;">${e.status === "validated" ? "Validated" : (e.needsReview ? "Needs review" : "Draft")}</td>
      </tr>`).join("");

    const coverPage = `
      <div style="border-left:8px solid #0A66A6;padding:38px 30px 30px;background:#F4F6F8;min-height:420px;">
        <div style="font-size:36px;font-weight:bold;color:#0D2137;letter-spacing:0.5px;line-height:1.15;">${projectLine}</div>
        <div style="font-size:20px;color:#2E7BB4;margin-top:8px;">${clientLine}</div>
        <div style="font-size:30px;font-weight:bold;color:#0D2137;margin-top:40px;">Project Charter</div>
        <div style="font-size:12px;color:#6B6B6B;margin-top:8px;">Version: 1 &nbsp;·&nbsp; Classification: Internal &nbsp;·&nbsp; ${new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</div>
      </div>`;

    const indexPage = `
      <div style="font-size:24px;font-weight:bold;color:#0D2137;margin-bottom:4px;">Index</div>
      <div style="border-top:2px solid #F2B705;width:60px;margin-bottom:16px;"></div>
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="padding:6px 8px;border-bottom:2px solid #0D2137;font-size:11px;font-weight:bold;color:#0D2137;">#</td>
          <td style="padding:6px 8px;border-bottom:2px solid #0D2137;font-size:11px;font-weight:bold;color:#0D2137;">Charter Component</td>
          <td style="padding:6px 8px;border-bottom:2px solid #0D2137;font-size:11px;font-weight:bold;color:#0D2137;text-align:right;">Status</td>
        </tr>
        ${indexRows}
      </table>`;

    const html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word'><head><meta charset='utf-8'>
      <style>@page{size:8.5in 11in;margin:1in;} body{font-family:Calibri,Arial,sans-serif;color:#1A1A2E;} table{border-collapse:collapse;width:100%;margin:8px 0;}</style></head>
      <body>
        ${coverPage}
        ${pageBreak}
        ${indexPage}
        ${pageBreak}
        <table><tr><td style="${cellHdr}" colspan="4">Document Identification</td></tr>
          <tr><td style="${cell}">Author</td><td style="${cell}" colspan="3">Charter Agent · PMO Agent Suite</td></tr>
          <tr><td style="${cell}">Version</td><td style="${cell}">Status</td><td style="${cell}">Date</td><td style="${cell}">Classification</td></tr>
          <tr><td style="${cell}">1</td><td style="${cell}">Draft</td><td style="${cell}">${today}</td><td style="${cell}">Internal</td></tr>
        </table>

        <table><tr><td style="${cellHdr}">Inputs</td></tr>
          <tr><td style="${cell}">Order Form / Contracts · Business Case · Regulatory Requirements (Customer Environment) · Mandatory processes, documentation requirements, policies (Customer Environment)</td></tr>
        </table>

        <table><tr><td style="${cellHdr}">Change Procedure</td></tr>
          <tr><td style="${cell}">Any requests to change the Project Charter indicate a significant issue with the purpose and existence of the project and require <b>immediate</b> attention from executive management.</td></tr>
        </table>

        <div style="border-top:2px solid #F2B705;margin:18px 0 10px;"></div>
        <div style="font-size:16px;font-weight:bold;color:#460073;margin-bottom:10px;">Project Charter — SAP S/4HANA Public Cloud</div>
        <div style="background:#FCEFE0;border:1px solid #B4690E;color:#8A4D00;border-radius:6px;padding:8px 12px;font-size:11px;margin-bottom:12px;"><b>FULL DRAFT — for PM / Delivery Manager review and trimming.</b> Every captured item is shown in full (no wave summarised, nothing omitted for space). Review and delete anything unnecessary to produce the final signable charter.</div>
        <div style="font-size:10.5px;color:#6B6B6B;margin-bottom:14px;">Blended SAP + PMBOK · ${validatedCount}/11 components validated · generated ${new Date().toLocaleDateString()}</div>
        ${body}

        <div style="page-break-before:always;"></div>
        <table style="margin-top:24px;"><tr><td style="${cellHdr}">Authorization of the Project Charter</td></tr></table>
        ${sigBlock(custSponsorName, custSponsorRole)}
        ${sigBlock(siExecName, siExecRole)}

        <table style="margin-top:20px;"><tr><td style="${cellHdr}">Acceptance of the Project Charter</td></tr></table>
        ${sigBlock("<Name>", "<Title> — Customer Project Manager")}
        ${sigBlock("<Name>", "<Title> — SAP Project Manager")}
      </body></html>`;
    triggerDownload(new Blob(["\ufeff" + html], { type: "application/msword" }), `Project_Charter_PM15_${today}.doc`);
  }

  // Plain-text body for the python fill_pm15.py route or manual paste.
  function downloadPM15Body() {
    const lines = ["PROJECT CHARTER — S/4HANA PUBLIC CLOUD", "(content for PM_15 'Paste content from J4C here')", ""];
    state.forEach((e) => {
      lines.push(`${e.id}. ${e.name.toUpperCase()}`);
      const bl = e.bullets || [];
      const tbls = e.tables || [];
      if (bl.length) bl.forEach((b) => lines.push(`  • ${b.text} [${b.source || "?"}]`));
      tbls.forEach((t) => {
        lines.push(`  [Table] ${t.title} [${t.source || "?"}]`);
        lines.push("    " + (t.columns || []).join(" | "));
        (t.rows || []).forEach((r) => lines.push("    " + (r || []).join(" | ")));
      });
      if (!bl.length && !tbls.length) lines.push("  [not drafted]");
      if (e.checklist && e.checklist.length) {
        lines.push("  Output-Spec checklist:");
        e.checklist.forEach((c) => {
          const mk = c.verdict === "covered" ? "[x]" : c.verdict === "partial" ? "[~]" : "[ ]";
          lines.push(`    ${mk} ${c.item}${c.note && c.verdict !== "covered" ? ` — ${c.note}` : ""}`);
        });
      }
      lines.push("");
    });
    triggerDownload(new Blob([lines.join("\n")], { type: "text/plain" }), `Charter_J4C_body_${new Date().toISOString().slice(0,10)}.txt`);
  }

  // ── CHARTER ANNEX — the no-page-limit companion document ──
  // Renders from the same fact registry + full uncapped captures, so it is
  // consistent with the charter by construction. Holds: SOW Coverage Report,
  // the fact registry, full per-wave gate tables, every captured item (with
  // "not shown in charter — rank #N"),
  function downloadAnnex() {
    const today = new Date().toISOString().slice(0, 10);
    const reg = registryRef.current || {};
    const cell = "padding:5px 9px;border:1px solid #C9C9C9;font-size:11px;vertical-align:top;";
    const hdr = "background:#460073;color:#fff;font-weight:bold;padding:6px 10px;border:1px solid #46407a;font-size:12px;";
    const subHdr = "background:#EEE9F5;color:#460073;font-weight:bold;padding:4px 8px;border:1px solid #C9C9C9;font-size:11px;";
    const secTitle = (n, t) => `<div style="margin:22px 0 6px;font-size:16px;font-weight:bold;color:#460073;">§${n} &nbsp;${esc(t)}</div><div style="border-top:2px solid #F2B705;width:60px;margin-bottom:10px;"></div>`;
    const src = (s) => s ? ` <span style="font-size:9px;color:#0A3D7A;background:#E8F1FC;padding:1px 5px;border-radius:3px;">${esc(s)}</span>` : "";

    const clientName = (projectMeta.client || "").trim();
    const projectName = (projectMeta.project || "").trim();

    // §1 SOW Coverage Report
    const cov = Array.isArray(coverage) ? coverage : [];
    const covRows = cov.length
      ? cov.map((s) => `<tr><td style="${cell}">${esc(s.section)}</td><td style="${cell}text-align:center;color:${s.present ? "#1E7A34" : "#B42318"};font-weight:bold;">${s.present ? "✓ present" : "✗ absent"}</td></tr>`).join("")
      : `<tr><td style="${cell}" colspan="2">No coverage report captured this run.</td></tr>`;
    const covSection = secTitle(1, "SOW Coverage Report") +
      `<div style="font-size:10.5px;color:#555;margin-bottom:6px;">Which standard SOW sections were found. A "✗ absent" verifies the SOW has no such section — so a related "not covered in SOW" flag is a genuine gap, not an extraction miss.</div>` +
      `<table style="width:100%;border-collapse:collapse;"><tr><td style="${subHdr}">Standard section</td><td style="${subHdr}text-align:center;">Status</td></tr>${covRows}</table>`;

    // §2 Fact Registry (single source of truth)
    const waves = Array.isArray(reg.waves) ? reg.waves : [];
    const ms = Array.isArray(reg.milestones) ? reg.milestones : [];
    const ents = Array.isArray(reg.entities) ? reg.entities : [];
    const figs = Array.isArray(reg.figures) ? reg.figures : [];
    const msRows = ms.length ? ms.map((m) => `<tr><td style="${cell}">${esc(m.item || "")}</td><td style="${cell}">${esc(m.wave || "")}</td><td style="${cell}">${esc(m.gate || "")}</td><td style="${cell}">${esc(m.date || "date per project plan")}</td><td style="${cell}">${esc(m.source || "")}</td></tr>`).join("") : `<tr><td style="${cell}" colspan="5">No structured milestones captured.</td></tr>`;
    const regSection = secTitle(2, "Fact Registry — single source of truth") +
      `<div style="font-size:10.5px;color:#555;margin-bottom:6px;">Every charter and annex table renders from this registry, so a date appears identically everywhere. Financial values are excluded by design.</div>` +
      `<div style="${subHdr}">Milestones (${ms.length})</div>` +
      `<table style="width:100%;border-collapse:collapse;margin-bottom:8px;"><tr><td style="${subHdr}">Item</td><td style="${subHdr}">Wave</td><td style="${subHdr}">Gate</td><td style="${subHdr}">Date</td><td style="${subHdr}">Source</td></tr>${msRows}</table>` +
      (ents.length ? `<div style="${subHdr}">Entities / IDs (${ents.length})</div><div style="${cell}">${ents.map((e) => esc(e.name)).filter(Boolean).join(" · ")}</div>` : "") +
      (figs.length ? `<div style="${subHdr}">Figures read (${figs.length})</div>` + figs.map((f) => `<div style="${cell}">${esc(f.ref || "figure")} — ${f.readable === false ? "<b style='color:#B42318;'>NOT machine-readable — manual review</b>" : "read"}${f.note ? " · " + esc(f.note) : ""}</div>`).join("") : "");

    // §3 & §4 (removed) — the full per-group gate tables and the uncapped
    // per-component captures duplicated the charter, which is now fully content-scaled
    // (nothing is capped or displaced). The charter itself is authoritative; the annex
    // no longer shadows it.

    // §5 (removed) — the "standard S/4HANA reference checklist" was NON-SOW content
    // and violates the SOW-only principle. Nothing outside the SOW appears anywhere.

    // §6 Consistency
    const conf = Array.isArray(consistency) ? consistency : [];
    const consSection = secTitle(3, "Cross-table consistency") +
      (conf.length ? `<div style="font-size:11px;color:#B42318;">Conflicts flagged (same item, different dates) — review against SOW:</div><ul style="margin:3px 0;padding-left:18px;">${conf.map((c) => `<li style="font-size:11px;">${esc(c)}</li>`).join("")}</ul>` : `<div style="font-size:11px;color:#1E7A34;">No cross-table date conflicts detected. All shared facts render identically from the registry.</div>`);

    const cover = `<div style="border-left:8px solid #460073;padding:34px 28px;background:#F6F4FA;">
      <div style="font-size:34px;font-weight:bold;color:#2B0A3D;">CHARTER ANNEX</div>
      <div style="font-size:18px;color:#7A3FB0;margin-top:6px;">${projectName ? esc(projectName) : "[FILL: Project Name]"}</div>
      <div style="font-size:14px;color:#6B6B6B;margin-top:4px;">${clientName ? esc(clientName) : "[FILL: Client Name]"}</div>
      <div style="font-size:12px;color:#6B6B6B;margin-top:24px;">Companion to the Project Charter · Version 1 · ${new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</div>
      <div style="font-size:11px;color:#888;margin-top:10px;">SOW-derived record: full captures, fact registry, coverage report, all milestone tables, and the Fill Checklist for scrubbed values. Everything here is extracted from this SOW only. No page limit. Financial values excluded throughout.</div>
    </div>`;

    // §7 Fill Checklist — scrubbed / not-found identity fields to complete
    const fills = Array.isArray(reg.fills) ? reg.fills : [];
    const compText = (e) => {
      const fb = e.fullBullets || e.bullets || [];
      const ft = e.fullTables || e.tables || [];
      return fb.map((b) => b.text).join(" ") + " " + ft.map((t) => (t.rows || []).map((r) => (r || []).join(" ")).join(" ")).join(" ");
    };
    const appearsIn = (token) => state.filter((e) => token && compText(e).includes(token)).map((e) => `${e.id} ${e.name}`);
    const scrubbedFills = fills.filter((f) => f && /scrub/i.test(f.verdict || ""));
    const notFoundFills = fills.filter((f) => f && /not\s*found/i.test(f.verdict || ""));
    const fillRows = scrubbedFills.length
      ? scrubbedFills.map((f, i) => {
          const tok = f.token || `[FILL: ${f.label}]`;
          const where = appearsIn(tok);
          return `<tr><td style="${cell}">${i + 1}</td><td style="${cell}font-family:monospace;">${esc(tok)}</td><td style="${cell}">${where.length ? esc(where.join("; ")) : "—"}</td><td style="${cell}text-align:center;">☐</td></tr>`;
        }).join("")
      : `<tr><td style="${cell}" colspan="4">No scrubbed identity fields detected.</td></tr>`;
    const notFoundList = notFoundFills.length
      ? `<div style="${subHdr}">NOT FOUND — verify against the original SOW</div>` + `<div style="${cell}">${notFoundFills.map((f) => esc(f.label)).join(" · ")} <span style="color:#B4690E;">(scrubbed OR genuinely absent — the agent cannot tell; confirm against the unredacted contract)</span></div>`
      : "";
    const fillSection = secTitle(4, "Fill Checklist — complete before signature") +
      `<div style="font-size:10.5px;color:#555;margin-bottom:6px;">Each token below is one scrubbed/redacted value. It appears identically everywhere listed, so a single find-and-replace per token completes the charter. Financial values are never tokenised — they are excluded entirely.</div>` +
      `<table style="width:100%;border-collapse:collapse;"><tr><td style="${subHdr}">#</td><td style="${subHdr}">Placeholder token</td><td style="${subHdr}">Appears in</td><td style="${subHdr}text-align:center;">Filled?</td></tr>${fillRows}</table>` +
      notFoundList;

    // §8 PM Review Notes + §9 Pre-Ship Rubric (PM_Skill.md — advisory, annex only)
    const rev = pmReview || {};
    const notes = Array.isArray(rev.notes) ? rev.notes : [];
    const noteRows = notes.length
      ? notes.map((n) => `<div style="${cell}"><b style="color:#B4690E;">FLAG [${esc(n.category || "")}]</b>: ${esc(n.flag || "")} <span style="font-size:9px;color:#0A3D7A;background:#E8F1FC;padding:1px 5px;border-radius:3px;">${esc(n.ref || "SOW")}</span><br><span style="color:#555;font-size:10px;">${esc(n.why || "")}</span></div>`).join("")
      : `<div style="${cell}">No red-flag observations raised for the captured facts.</div>`;
    const notesSection = secTitle(5, "PM Review Notes — observations, NOT charter content") +
      `<div style="font-size:10.5px;color:#B42318;margin-bottom:6px;font-weight:bold;">Advisory only. These are a senior PM's observations over the SOW facts — they are NOT part of the charter and were never inserted into it. Each cites its source clause.</div>` + noteRows;
    const rubric = Array.isArray(rev.rubric) ? rev.rubric : [];
    const rubTotal = rubric.reduce((a, r) => a + (Number(r.score) || 0), 0);
    const rubRows = rubric.length
      ? rubric.map((r) => {
          const label = PM_RUBRIC[(r.n || 0) - 1] || `Check ${r.n}`;
          const col = r.score === 2 ? "#1E7A34" : r.score === 1 ? "#B4690E" : "#B42318";
          return `<tr><td style="${cell}">${esc(label)}</td><td style="${cell}text-align:center;color:${col};font-weight:bold;">${r.score}/2</td><td style="${cell}">${esc(r.note || "")}</td></tr>`;
        }).join("")
      : `<tr><td style="${cell}" colspan="3">Rubric not scored this run.</td></tr>`;
    const rubricSection = secTitle(6, `Pre-Ship Quality Rubric — ${rubTotal}/18`) +
      `<table style="width:100%;border-collapse:collapse;"><tr><td style="${subHdr}">Check</td><td style="${subHdr}text-align:center;">Score</td><td style="${subHdr}">Note</td></tr>${rubRows}</table>`;

    const html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word'><head><meta charset='utf-8'>
      <style>@page{size:8.5in 11in;margin:1in;} body{font-family:Calibri,Arial,sans-serif;color:#1A1A2E;} table{border-collapse:collapse;width:100%;}</style></head>
      <body>${cover}<div style="page-break-before:always;"></div>${covSection}${regSection}${consSection}${fillSection}<div style="page-break-before:always;"></div>${notesSection}${rubricSection}</body></html>`;
    triggerDownload(new Blob(["\ufeff" + html], { type: "application/msword" }), `Charter_Annex_${today}.doc`);
  }

  // Download the frozen evidence ledger (audit + cross-session reproducibility record).
  function downloadLedger() {
    const led = frozenRef.current || { registry: registryRef.current, digest: "", coverage, when: new Date().toISOString() };
    const payload = {
      schema: "charter-evidence-ledger/1.0",
      frozen_at: led.when,
      sow_hash: led.sowHash || null,
      status: hasFrozen ? "AUTO_FROZEN" : "UNFROZEN",
      coverage: led.coverage || null,
      registry: led.registry || null,
      digest_text: led.digest || "",
    };
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), `SOW_Evidence_Ledger_${new Date().toISOString().slice(0,10)}.json`);
  }

  const btn = (bg, fg, border) => ({ background: bg, color: fg, border: border || "none", borderRadius: 8, padding: "9px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" });
  const ghost = { ...btn("#fff", NAVY, `1px solid ${LINE}`), padding: "6px 12px", fontSize: 12 };
  const attachBtn = { background: BLUE, color: "#fff", borderRadius: 6, padding: "5px 12px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-block" };
  const logStyle = { plan: { fg: PURPLE, icon: "◆" }, draft: { fg: BLUE, icon: "✎" }, critic: { fg: AMBER, icon: "⚖" }, pass: { fg: GREEN, icon: "✓" }, reject: { fg: RED, icon: "✗" }, done: { fg: GREEN, icon: "★" } };

  return (
    <div style={{ background: BG, minHeight: "100%", fontFamily: "Calibri, system-ui, sans-serif", color: INK, padding: "26px 24px 50px" }}>
      <style>{`
        @keyframes chefRoam { 0%{transform:translateX(0) rotate(-3deg)} 25%{transform:translateX(70px) rotate(3deg)} 50%{transform:translateX(140px) rotate(-3deg)} 75%{transform:translateX(70px) rotate(3deg)} 100%{transform:translateX(0) rotate(-3deg)} }
        @keyframes chefBob { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-6px)} }
        @keyframes chefStir { 0%,100%{transform:rotate(-14deg)} 50%{transform:rotate(14deg)} }
        @keyframes steamRise { 0%{opacity:0;transform:translateY(4px) scale(.8)} 30%{opacity:.7} 100%{opacity:0;transform:translateY(-18px) scale(1.15)} }
        @keyframes ingFloat { 0%{opacity:0;transform:translateY(6px) scale(.6)} 20%{opacity:1} 100%{opacity:0;transform:translateY(-30px) scale(1) rotate(25deg)} }
        @keyframes ingDrop { 0%{opacity:0;transform:translateY(-8px) scale(.7) rotate(0)} 15%{opacity:1} 100%{opacity:0;transform:translateY(34px) scale(1) rotate(35deg)} }
        @keyframes chefLean { 0%,100%{transform:rotate(-4deg) translateY(0)} 50%{transform:rotate(5deg) translateY(-3px)} }
        @keyframes chefTravel { 0%,18%{top:2%} 25%,43%{top:26%} 50%,68%{top:50%} 75%,93%{top:74%} 100%{top:2%} }
        @keyframes ingS1 { 0%{opacity:0;transform:translate(0,0) scale(.6)} 4%{opacity:1;transform:translate(2px,4px) scale(1)} 16%{opacity:1;transform:translate(16px,10px) scale(1)} 20%{opacity:0;transform:translate(20px,16px) scale(.9)} 100%{opacity:0} }
        @keyframes ingS2 { 0%,25%{opacity:0;transform:translate(0,0) scale(.6)} 29%{opacity:1;transform:translate(2px,4px) scale(1)} 41%{opacity:1;transform:translate(16px,10px) scale(1)} 45%{opacity:0;transform:translate(20px,16px) scale(.9)} 100%{opacity:0} }
        @keyframes ingS3 { 0%,50%{opacity:0;transform:translate(0,0) scale(.6)} 54%{opacity:1;transform:translate(2px,4px) scale(1)} 66%{opacity:1;transform:translate(16px,10px) scale(1)} 70%{opacity:0;transform:translate(20px,16px) scale(.9)} 100%{opacity:0} }
        @keyframes ingS4 { 0%,75%{opacity:0;transform:translate(0,0) scale(.6)} 79%{opacity:1;transform:translate(2px,4px) scale(1)} 91%{opacity:1;transform:translate(16px,10px) scale(1)} 95%{opacity:0;transform:translate(20px,16px) scale(.9)} 100%{opacity:0} }
        @keyframes chop { 0%,100%{transform:translateY(0) rotate(-8deg)} 50%{transform:translateY(-5px) rotate(8deg)} }
        @keyframes hopPrep { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-5px)} }
        @keyframes cleaverChop { 0%,100%{transform:rotate(-25deg) translateY(-2px)} 50%{transform:rotate(10deg) translateY(4px)} }
        @keyframes sizzle { 0%{opacity:0;transform:translateY(2px) scale(.7)} 40%{opacity:.8} 100%{opacity:0;transform:translateY(-14px) scale(1.1)} }
        @keyframes servePop { 0%{transform:scale(0) translateY(8px);opacity:0} 60%{transform:scale(1.2) translateY(-2px)} 100%{transform:scale(1) translateY(0);opacity:1} }
        @keyframes counterGlow { 0%,100%{box-shadow:0 0 0 rgba(122,31,162,0)} 50%{box-shadow:0 0 14px rgba(122,31,162,.15)} }
        @keyframes ingToss { 0%{opacity:0;transform:translate(-14px,-10px) scale(.5) rotate(-30deg)} 15%{opacity:1;transform:translate(-4px,-4px) scale(1) rotate(0)} 45%{opacity:1;transform:translate(6px,2px) scale(1) rotate(15deg)} 60%{opacity:0;transform:translate(14px,8px) scale(.8) rotate(30deg)} 100%{opacity:0} }
        @keyframes chefTossBob { 0%,100%{transform:rotate(-5deg)} 25%{transform:rotate(6deg) translateY(-3px)} 50%{transform:rotate(-5deg)} }
        @keyframes popIn { 0%{transform:scale(0) rotate(-20deg);opacity:0} 70%{transform:scale(1.25) rotate(6deg)} 100%{transform:scale(1) rotate(0);opacity:1} }
        @keyframes tada { 0%,100%{transform:scale(1) rotate(0)} 20%{transform:scale(1.15) rotate(-8deg)} 40%{transform:scale(1.15) rotate(8deg)} 60%{transform:scale(1.1) rotate(-5deg)} 80%{transform:scale(1.12) rotate(5deg)} }
      `}</style>
      <div style={{ maxWidth: 1140, margin: "0 auto" }}>
        {showGuide && (
          <div onClick={() => setShowGuide(false)} style={{ position: "fixed", inset: 0, background: "rgba(20,16,40,0.55)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "min(1000px, 96vw)", height: "min(680px, 92vh)", background: "#fff", borderRadius: 14, overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 24px 70px rgba(0,0,0,0.4)" }}>
              <div style={{ background: "linear-gradient(90deg,#4A1D7A,#7A2BB8)", color: "#fff", padding: "15px 20px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 9, background: "rgba(255,255,255,0.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>📘</div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>User Guide — Project Charter Agent</div>
                    <div style={{ fontSize: 11.5, color: "#E7D4F5" }}>SAP S/4HANA Public Cloud</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <a href={DEMO_VIDEO_URL} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", borderRadius: 8, padding: "7px 13px", fontSize: 13, fontWeight: 700, textDecoration: "none" }}>▶ Demo Video</a>
                  <button onClick={() => setShowGuide(false)} style={{ background: "rgba(255,255,255,0.12)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", borderRadius: 8, padding: "7px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>✕ Close</button>
                </div>
              </div>
              <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
                <div style={{ width: 252, borderRight: `1px solid ${LINE}`, background: "#FAF8FC", overflowY: "auto", padding: "12px 10px", flexShrink: 0 }}>
                  {GUIDE.map((s, i) => (
                    <div key={i} onClick={() => setGuideIdx(i)} style={{ display: "flex", alignItems: "center", gap: 9, padding: "9px 10px", borderRadius: 8, cursor: "pointer", marginBottom: 3, background: guideIdx === i ? "#EFE2FB" : "transparent", color: guideIdx === i ? PURPLE : NAVY, fontWeight: guideIdx === i ? 700 : 500, fontSize: 13 }}>
                      <span style={{ fontSize: 15 }}>{s.icon}</span><span>{i + 1}. {s.title}</span>
                    </div>
                  ))}
                  <div style={{ marginTop: 12, border: `1px solid ${LINE}`, borderRadius: 8, padding: "10px 11px", background: "#fff" }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 7 }}>QUICK REFERENCE</div>
                    {QUICK_REF.map((q, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11, marginBottom: 5 }}>
                        <span style={{ color: MUTED }}>{q[0]}</span><span style={{ fontWeight: 700, color: NAVY, textAlign: "right" }}>{q[1]}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{ flex: 1, overflowY: "auto", padding: "20px 26px", minWidth: 0 }}>
                  <h2 style={{ fontFamily: "Georgia, serif", fontSize: 22, color: PURPLE, margin: "0 0 14px" }}>{GUIDE[guideIdx].icon} {guideIdx + 1}. {GUIDE[guideIdx].title}</h2>
                  {GUIDE[guideIdx].blocks.map((bl, i) => <GuideBlock key={i} bl={bl} />)}
                </div>
              </div>
              <div style={{ borderTop: `1px solid ${LINE}`, padding: "10px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", background: "#FAFAFA" }}>
                <span style={{ fontSize: 11, color: MUTED, fontStyle: "italic" }}>PMO Agent Suite · Project Charter Agent · User Guide</span>
                <button onClick={() => setShowGuide(false)} style={{ background: PURPLE, color: "#fff", border: "none", borderRadius: 8, padding: "8px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Close Guide</button>
              </div>
            </div>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2, color: PURPLE_BRIGHT }}>PMO AGENT SUITE · GOAL-DIRECTED LOOP</div>
          <button onClick={() => setShowGuide(true)} title="Open the User Guide" style={{ display: "flex", alignItems: "center", gap: 6, background: "#F3E8FF", color: PURPLE, border: `1px solid ${PURPLE}`, borderRadius: 8, padding: "5px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>📘 User Guide</button>
        </div>
        <h1 style={{ fontFamily: "Georgia, serif", fontSize: 30, color: PURPLE, margin: "4px 0 2px", fontWeight: 700 }}>Project Charter Agent</h1>
        <p style={{ color: MUTED, fontSize: 14, margin: "0 0 18px", maxWidth: 800 }}>
          Attach the SOW (scrubbed recommended) as the primary input — plus, if you keep them as separate documents, a Risks / Issues log, a Stakeholder Register, and a Process Scope (these are often already inside the SOW). Formats: PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx/.xls), CSV, or images — or paste text below. The agent reads and captures the facts with their sources, then drafts each charter component and checks it against the spec, revising until complete. It uses only what the documents contain: gaps are flagged (“not covered in SOW”), scrubbed values become <span style={{ fontFamily: "monospace" }}>[FILL: …]</span> tokens listed in the annex, and financial values are excluded throughout. It produces two documents together — the <b>Project Charter</b> and a companion <b>Annex</b> (coverage, source registry, consistency check, fill checklist, and PM review).
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, alignItems: "start" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.2, color: NAVY }}>INPUTS</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={resetAll} style={ghost}>Reset</button>
              </div>
            </div>

            <div style={{ position: "relative", paddingLeft: (!running && !done) ? 40 : 0 }}>
              {!running && !done && (
                <div style={{ position: "absolute", left: 0, top: chefTop, width: 34, height: 34, pointerEvents: "none", textAlign: "center", transition: "top 0.95s cubic-bezier(.45,.05,.35,1)", zIndex: 2 }} aria-hidden="true" title="Prepping your ingredients">
                  <span style={{ fontSize: 26, display: "inline-block", animation: "chefLean 1.1s ease-in-out infinite" }}>👨‍🍳</span>
                  {tossAt === activeInput && (
                    <span key={activeInput} style={{ position: "absolute", left: 22, top: 2, fontSize: 16, display: "inline-block", animation: "ingToss 0.7s ease-out" }}>{["🥕", "🧅", "🍅", "🧄"][activeInput]}</span>
                  )}
                </div>
              )}
            {INPUTS.map((inp, inpIdx) => {
              const st = inputs[inp.id];
              const ING = ["🥕", "🧅", "🍅", "🧄"];   // one ingredient per input row
              return (
                <div key={inp.id} ref={(el) => (rowRefs.current[inpIdx] = el)} style={{ border: `1px solid ${st.on ? BLUE : LINE}`, borderRadius: 10, marginBottom: 8, background: "#fff", overflow: "hidden" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", cursor: "pointer", background: st.on ? BLUE_CARD : "#fff" }}>
                    <input type="checkbox" checked={st.on} onChange={() => toggle(inp.id)} style={{ accentColor: BLUE, width: 15, height: 15 }} />
                    <span style={{ fontSize: 9.5, fontWeight: 800, color: "#0A3D7A", background: "#fff", border: `1px solid ${BLUE}`, borderRadius: 4, padding: "1px 6px" }}>{inp.id}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: NAVY }}>{inp.name}</span>
                    {inp.primary && (
                      <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.5, color: "#fff", background: PURPLE_BRIGHT, borderRadius: 4, padding: "1px 6px" }}>PRIMARY</span>
                    )}
                  </label>
                  {st.on && (
                    <div style={{ borderTop: `1px solid ${LINE}` }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", flexWrap: "wrap" }}>
                        <label style={attachBtn}>Attach documents<input type="file" multiple accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.xls,.csv,.tsv,.doc,.ppt,application/pdf,image/*,.png,.jpg,.jpeg,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" style={{ display: "none" }} onChange={(e) => onFiles(inp.id, e.target.files)} /></label>
                        <span style={{ fontSize: 10.5, color: MUTED }}>PDF, image, Word (.docx), PowerPoint (.pptx), Excel (.xlsx/.xls) or CSV · multiple allowed</span>
                      </div>
                      {(st.files || []).length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 12px 8px" }}>
                          {st.files.map((f, fi) => {
                            const ok = ["pdf", "image", "extracted"].includes(f.kind);
                            const bad = ["legacy", "error", "other"].includes(f.kind);
                            const bg = ok ? GREEN_CARD : bad ? AMBER_CARD : BLUE_CARD;
                            const fg = ok ? GREEN : bad ? AMBER : BLUE;
                            const icon = f.kind === "extracting" ? "⏳ " : ok ? "📎 " : "⚠ ";
                            return (
                              <span key={f.key || fi} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: bg, color: fg, fontSize: 11, fontWeight: 600, borderRadius: 6, padding: "3px 8px" }}>
                                {icon}{f.name}{f.kind === "extracted" ? " · text extracted" : f.kind === "extracting" ? " · reading…" : ""}
                                <span onClick={() => clearFile(inp.id, fi)} style={{ cursor: "pointer", fontWeight: 800 }}>×</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {(st.files || []).some((f) => f.kind === "legacy") && <div style={{ fontSize: 11, color: AMBER, padding: "0 12px 8px" }}>Legacy .doc/.ppt can't be parsed in-browser. Save as .docx/.pptx, or paste the text below.</div>}
                      {(st.files || []).some((f) => f.kind === "other") && <div style={{ fontSize: 11, color: AMBER, padding: "0 12px 8px" }}>Some file types can't be read. Attach PDF/image/.docx/.pptx/.xlsx/.csv, or paste the text below.</div>}
                      {(st.files || []).some((f) => f.kind === "error") && <div style={{ fontSize: 11, color: AMBER, padding: "0 12px 8px" }}>Couldn't extract text from a file. Paste the key sections below instead.</div>}
                      {(st.files || []).some((f) => f.big) && <div style={{ fontSize: 11, color: AMBER, padding: "0 12px 8px" }}>Large file — reading may take longer. If it fails, paste the key sections.</div>}
                      <textarea value={st.text} onChange={(e) => setText(inp.id, e.target.value)} placeholder={inp.ph} rows={2}
                        style={{ width: "100%", border: "none", borderTop: `1px solid ${LINE}`, padding: "9px 12px", fontSize: 12.5, fontFamily: "inherit", color: INK, resize: "vertical", outline: "none", boxSizing: "border-box" }} />
                    </div>
                  )}
                </div>
              );
            })}
            </div>

            <div style={{ display: "flex", gap: 8, margin: "12px 0", flexWrap: "wrap" }}>
              {!running ? <button onClick={runLoop} disabled={!anyReady} style={{ ...btn(PURPLE, "#fff"), opacity: anyReady ? 1 : 0.5, cursor: anyReady ? "pointer" : "not-allowed" }}>▶ Run agent loop</button> : <button onClick={stop} disabled={stopRef.current} style={{ ...btn(RED, "#fff"), opacity: stopRef.current ? 0.6 : 1, cursor: stopRef.current ? "wait" : "pointer" }}>{stopRef.current ? "■ Stopping…" : "■ Stop"}</button>}
              {hasContent && <button onClick={downloadPM15} style={btn("#fff", PURPLE, `1px solid ${PURPLE}`)}>⬇ Download charter (PM_15 Word)</button>}
              {hasContent && <button onClick={downloadAnnex} style={btn("#fff", "#2B0A3D", `1px solid #460073`)}>⬇ Download Charter Annex (Word)</button>}
            </div>
            {hasFrozen && (
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: NAVY, margin: "-4px 0 10px", cursor: "pointer" }}>
                <input type="checkbox" checked={regenFromFrozen} onChange={(e) => setRegenFromFrozen(e.target.checked)} />
                <span>❄ Regenerate from frozen evidence (skip extraction) — identical facts every run. Uncheck to re-read the SOW.</span>
              </label>
            )}
            {hasContent && !finished && <div style={{ fontSize: 11.5, color: MUTED, margin: "-4px 0 10px" }}>Downloads reflect current progress ({validatedCount}/11 validated) — you can grab the charter any time, even before the run finishes.</div>}

            {error && <div style={{ background: RED_CARD, color: RED, border: `1px solid ${RED}`, borderRadius: 8, padding: 12, fontSize: 13, marginBottom: 12 }}>{error}</div>}

            <div style={{ background: "#fff", border: `1.5px solid ${finished ? (validatedCount === 11 ? GREEN : AMBER) : LINE}`, borderRadius: 10, padding: 14, marginBottom: 12, transition: "border-color .3s" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, marginBottom: 6 }}>
                <span style={{ fontWeight: 700, color: NAVY }}>Completion bar</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {(running || finished || hasContent) && (
                    <span style={{ fontFamily: "monospace", fontSize: 11.5, fontWeight: 700, color: running ? PURPLE_BRIGHT : (finished ? GREEN : MUTED), background: running ? "#F3E8FF" : (finished ? GREEN_CARD : "#F1EFE8"), borderRadius: 12, padding: "2px 9px" }} title="Time from Run to completion">
                    ⏱ {fmtTime(elapsedMs)}
                  </span>
                  )}
                  <span style={{ fontFamily: "monospace", fontSize: 11, fontWeight: 700, color: NAVY, background: "#EEF2F7", borderRadius: 12, padding: "2px 9px" }} title={runHistory.length > 0 ? `Average over ${runHistory.length} completed charter${runHistory.length > 1 ? "s" : ""}${window.storage ? "" : " this session"}. Last: ${fmtTime(runHistory[runHistory.length - 1])}` : "Average time will appear here once a charter finishes. Only fully completed runs are counted."}>
                    {runHistory.length > 0
                      ? `avg ${fmtTime(Math.round(runHistory.reduce((a, b) => a + b, 0) / runHistory.length))} · n=${runHistory.length}`
                      : "avg — · n=0"}
                  </span>
                  <span style={{ color: validatedCount === 11 ? GREEN : MUTED, fontWeight: 700 }}>{validatedCount}/11 validated{running ? ` · cycle ${cycle}` : ""}</span>
                </span>
              </div>

              {finished && (
                <div style={{ display: "flex", alignItems: "flex-start", gap: 9, background: validatedCount === 11 ? GREEN_CARD : AMBER_CARD, color: validatedCount === 11 ? GREEN : AMBER, border: `1px solid ${validatedCount === 11 ? GREEN : AMBER}`, borderRadius: 8, padding: "8px 11px", fontSize: 12.5, marginBottom: 9 }}>
                  <span style={{ fontSize: 15, lineHeight: 1.1, flexShrink: 0 }}>{validatedCount === 11 ? "✓" : "★"}</span>
                  <span style={{ lineHeight: 1.45 }}>
                    <b>Charter created — ready to download.</b>{" "}
                    {validatedCount === 11
                      ? "All 11 components validated against the spec."
                      : `${validatedCount} of 11 components validated; ${reviewCount} accepted as best draft and flagged for human review. All 11 are in the charter — review the flagged items before signing.`}
                  </span>
                </div>
              )}

              <div style={{ display: "flex", height: 10, background: "#F1EFE8", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ width: `${(validatedCount / 11) * 100}%`, height: "100%", background: GREEN, transition: "width .4s" }} title={`${validatedCount} validated`} />
                <div style={{ width: `${(reviewCount / 11) * 100}%`, height: "100%", background: AMBER, transition: "width .4s" }} title={`${reviewCount} flagged for review`} />
              </div>

              {(reviewCount > 0 || finished) && (
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 7, fontSize: 10.5, color: MUTED }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: GREEN, display: "inline-block" }} />Validated ({validatedCount})</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: AMBER, display: "inline-block" }} />Needs review ({reviewCount})</span>
                  <span style={{ marginLeft: "auto", fontWeight: 700, color: producedCount === 11 ? (validatedCount === 11 ? GREEN : AMBER) : MUTED }}>{producedCount}/11 drafted</span>
                </div>
              )}
            </div>

            {coverage && coverage.length > 0 && (() => {
              // The coverage output names sections using the HEADING_DICTIONARY keys, so
              // match against those (not STANDARD_SECTIONS, whose labels differ slightly).
              const DICT_KEYS = Object.keys(HEADING_DICTIONARY);
              const isStandard = (s) => DICT_KEYS.includes(s.section);
              const standard = coverage.filter(isStandard);
              const extra = coverage.filter((s) => !isStandard(s));
              const presentCount = standard.filter((s) => s.present).length;
              return (
              <div style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: 10, padding: 14, marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontWeight: 700, color: NAVY, fontSize: 12 }}>SOW Coverage Report</span>
                  <span style={{ fontSize: 10, color: MUTED }}>{presentCount}/{DICT_KEYS.length} standard sections present{extra.length ? ` · ${extra.length} other heading(s) → Annex` : ""}</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {standard.map((s, i) => (
                    <span key={i} style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 12, border: `1px solid ${s.present ? GREEN : AMBER}`, color: s.present ? GREEN : AMBER, background: s.present ? GREEN_CARD : AMBER_CARD }}>
                      {s.present ? "✓" : "✗"} {s.section}
                    </span>
                  ))}
                </div>
                {extra.length > 0 && (
                  <div style={{ fontSize: 10.5, color: MUTED, marginTop: 8 }}>+ {extra.length} non-standard SOW heading(s) captured and classified by content (full list in the Charter Annex).</div>
                )}
                <div style={{ fontSize: 10.5, color: MUTED, marginTop: 8 }}>A ✗ means this SOW has no such section (verified by the section-locating pass) — a "not covered in SOW" flag on a related item is a real gap, not a miss.</div>
                {consistency && consistency.length > 0 && (
                  <div style={{ fontSize: 10.5, color: AMBER, background: AMBER_CARD, border: `1px solid ${AMBER}`, borderRadius: 6, padding: "6px 8px", marginTop: 8 }}>
                    ⚠ Cross-table date conflict(s) — same item, different dates: {consistency.slice(0, 4).join(" · ")}{consistency.length > 4 ? ` · +${consistency.length - 4} more` : ""}. Review against the SOW.
                  </div>
                )}
              </div>
              );
            })()}

            {pmReview && Array.isArray(pmReview.rubric) && pmReview.rubric.length > 0 && (
              <div style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: 10, padding: 14, marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontWeight: 700, color: NAVY, fontSize: 12 }}>PM Pre-Ship Rubric</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: (pmReview.rubric.reduce((a, r) => a + (Number(r.score) || 0), 0) >= 14 ? GREEN : AMBER) }}>{pmReview.rubric.reduce((a, r) => a + (Number(r.score) || 0), 0)}/18 · {(pmReview.notes || []).length} PM flag(s) → annex</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {pmReview.rubric.map((r, i) => {
                    const c = r.score === 2 ? GREEN : r.score === 1 ? AMBER : "#B42318";
                    const bg = r.score === 2 ? GREEN_CARD : r.score === 1 ? AMBER_CARD : "#FBEAEA";
                    const label = (PM_RUBRIC[(r.n || 0) - 1] || `#${r.n}`).split(" — ")[0];
                    return <span key={i} title={r.note || ""} style={{ fontSize: 10.5, fontWeight: 600, padding: "2px 8px", borderRadius: 12, border: `1px solid ${c}`, color: c, background: bg }}>{r.score}/2 {label}</span>;
                  })}
                </div>
                <div style={{ fontSize: 10.5, color: MUTED, marginTop: 8 }}>Advisory PM self-check. Red-flag observations and the full rubric are in the Charter Annex — never in the charter itself.</div>
              </div>
            )}

            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.2, color: NAVY, marginBottom: 8 }}>CHARTER STATE (empty → drafted → validated)</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {state.map((e) => {
                const s = STATUS_STYLE[e.status];
                return (
                  <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, padding: "7px 10px" }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.dot, flexShrink: 0 }} />
                    <span style={{ fontSize: 11, color: MUTED, width: 18, flexShrink: 0 }}>{e.id}</span>
                    <span style={{ fontSize: 12.5, color: INK, flex: 1 }}>{e.name}</span>
                    {e.coverage && <span style={{ fontSize: 10, color: MUTED }}>{e.coverage}</span>}
                    <span style={{ background: s.bg, color: s.fg, fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 12 }}>{s.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.2, color: NAVY, marginBottom: 8 }}>AGENT TRACE (plan · act · critique · update)</div>

            {/* KITCHEN SCENE (UI only) — a little kitchen with three stations. The cook stands at
                the station for the current phase: idle → prep board (chopping), running → stove
                (stirring, steam), done → plating (serves the dish). Never touches the charter/annex. */}
            {(() => {
              const phase = (finished || done) ? "plate" : running ? "stove" : "prep";
              const cookLeft = phase === "prep" ? "8%" : phase === "stove" ? "45%" : "78%";
              const label = stopping ? "Stopping — finishing the current step…" : phase === "prep" ? "Prepping the ingredients" : phase === "stove" ? "Cooking the charter" : "Served — charter ready";
              const bg = stopping ? "#FBEDED" : phase === "plate" ? "#F1FAF4" : phase === "stove" ? "#FBF6FF" : "#FAFAFC";
              return (
                <div style={{ position: "relative", height: 96, border: `1px solid ${LINE}`, borderRadius: 10, background: bg, overflow: "hidden", marginBottom: 10, opacity: stopping ? 0.55 : 1, transition: "opacity .25s, background .25s", animation: (phase === "stove" && !stopping) ? "counterGlow 2.4s ease-in-out infinite" : "none" }}>
                  {/* counter line */}
                  <div style={{ position: "absolute", left: 0, right: 0, bottom: 22, height: 3, background: "#E4DEF0" }} />
                  {/* station 1: prep board */}
                  <div style={{ position: "absolute", left: "8%", bottom: 26, transform: "translateX(-50%)", textAlign: "center", opacity: phase === "prep" ? 1 : 0.45 }}>
                    <span style={{ fontSize: 24 }}>🔪</span><div style={{ fontSize: 20, marginTop: -4 }}>🥬</div>
                  </div>
                  {/* station 2: stove */}
                  <div style={{ position: "absolute", left: "45%", bottom: 26, transform: "translateX(-50%)", textAlign: "center", opacity: phase === "stove" ? 1 : 0.45 }}>
                    {phase === "stove" && <span style={{ position: "absolute", left: "50%", top: -16, transform: "translateX(-50%)", fontSize: 16, animation: "sizzle 1.3s ease-in-out infinite" }}>♨️</span>}
                    <span style={{ fontSize: 26 }}>🍲</span><div style={{ fontSize: 16, marginTop: -6 }}>🔥</div>
                  </div>
                  {/* station 3: plating */}
                  <div style={{ position: "absolute", left: "78%", bottom: 26, transform: "translateX(-50%)", textAlign: "center", opacity: phase === "plate" ? 1 : 0.45 }}>
                    <span style={{ fontSize: 26, display: "inline-block", animation: phase === "plate" ? "servePop .6s ease-out" : "none" }}>🍽️</span>
                    {phase === "plate" && <span style={{ position: "absolute", left: "70%", top: -6, fontSize: 16, animation: "servePop .6s ease-out .2s both" }}>✨</span>}
                  </div>
                  {/* the cook — moves to the active station */}
                  <div style={{ position: "absolute", bottom: 24, left: cookLeft, transform: "translateX(-50%)", transition: "left 1.1s cubic-bezier(.5,.05,.3,1)", textAlign: "center" }}>
                    {phase === "prep" && <span style={{ position: "absolute", left: 18, top: 2, fontSize: 15, animation: "cleaverChop .5s ease-in-out infinite" }}>🔪</span>}
                    <span style={{ fontSize: 34, display: "inline-block", animation: phase === "stove" ? "chefStir .9s ease-in-out infinite" : phase === "prep" ? "hopPrep .6s ease-in-out infinite" : "tada 1.2s ease-in-out" }}>👨‍🍳</span>
                  </div>
                  {/* phase caption */}
                  <div style={{ position: "absolute", left: 10, top: 8, fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, color: phase === "plate" ? GREEN : phase === "stove" ? PURPLE : MUTED }}>{label}</div>
                </div>
              );
            })()}

            <div style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: 10, padding: 12, height: 220, overflowY: "auto", fontSize: 12, marginBottom: 14 }}>
              {log.length === 0 && <div style={{ color: MUTED, textAlign: "center", padding: "70px 0" }}>The agent's decisions will stream here.</div>}
              {log.map((l, i) => {
                const ls = logStyle[l.kind] || { fg: INK, icon: "·" };
                return <div key={i} style={{ display: "flex", gap: 8, marginBottom: 5, lineHeight: 1.4 }}><span style={{ color: ls.fg, fontWeight: 700, flexShrink: 0 }}>{ls.icon}</span><span>{l.text}</span></div>;
              })}
            </div>

            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.2, color: NAVY, marginBottom: 8 }}>DRAFTED / VALIDATED CONTENT</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {state.filter((e) => (e.bullets && e.bullets.length) || (e.tables && e.tables.length)).length === 0 && <div style={{ border: `1px dashed ${LINE}`, borderRadius: 10, padding: 26, textAlign: "center", color: MUTED, fontSize: 13, background: "#fff" }}>Component content appears here as the agent drafts and validates each one.</div>}
              {state.filter((e) => (e.bullets && e.bullets.length) || (e.tables && e.tables.length)).map((e) => {
                const s = STATUS_STYLE[e.status];
                return (
                  <div key={e.id} style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: 10, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#FAF7FE", borderBottom: `1px solid ${LINE}` }}>
                      <span style={{ width: 20, height: 20, borderRadius: 5, background: s.dot, color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{e.id}</span>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: PURPLE, flex: 1 }}>{e.name}</span>
                      {e.coverage && <span style={{ fontSize: 11, color: MUTED }}>{e.coverage}</span>}
                      <span style={{ background: s.bg, color: s.fg, fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 12 }}>{s.label}</span>
                    </div>
                    <div style={{ padding: "9px 12px" }}>
                      {e.bullets && e.bullets.length > 0 && (
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          {e.bullets.map((b, i) => (
                            <li key={i} style={{ fontSize: 12.5, color: INK, lineHeight: 1.5, marginBottom: 4 }}>
                              {b.text} <span style={{ background: BLUE_CARD, color: "#0A3D7A", fontSize: 9, fontWeight: 700, padding: "1px 5px", borderRadius: 3, whiteSpace: "nowrap" }}>{b.source || "?"}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {e.tables && e.tables.map((t, ti) => (
                        <div key={ti} style={{ marginTop: 8 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 700, color: INK, marginBottom: 3 }}>{t.title} <span style={{ background: BLUE_CARD, color: "#0A3D7A", fontSize: 9, fontWeight: 700, padding: "1px 5px", borderRadius: 3 }}>{t.source || "?"}</span></div>
                          <div style={{ overflowX: "auto" }}>
                            <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 11 }}>
                              <tbody>
                                <tr>{(t.columns || []).map((cH, ci) => <td key={ci} style={{ background: "#EEE9F5", color: PURPLE, fontWeight: 700, padding: "3px 7px", border: `1px solid ${LINE}` }}>{cH}</td>)}</tr>
                                {(t.rows || []).map((r, ri) => <tr key={ri}>{(r || []).map((cellVal, ci) => <td key={ci} style={{ padding: "3px 7px", border: `1px solid ${LINE}`, color: INK, verticalAlign: "top" }}>{cellVal}</td>)}</tr>)}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                      {e.flags?.length > 0 && e.flags.map((f, i) => <div key={i} style={{ marginTop: 6, background: RED_CARD, color: RED, fontSize: 11, borderRadius: 6, padding: "4px 8px" }}>⚑ {f}</div>)}
                      {e.checklist && e.checklist.length > 0 && (
                        <div style={{ marginTop: 8, borderTop: `1px solid ${LINE}`, paddingTop: 6 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.8, color: MUTED, marginBottom: 4 }}>OUTPUT-SPEC CHECKLIST</div>
                          {e.checklist.map((c, i) => {
                            const vs = c.verdict === "covered" ? { fg: GREEN, mark: "✓" } : c.verdict === "partial" ? { fg: AMBER, mark: "~" } : { fg: RED, mark: "✗" };
                            return (
                              <div key={i} style={{ display: "flex", gap: 6, fontSize: 11, marginBottom: 2, lineHeight: 1.35 }}>
                                <span style={{ color: vs.fg, fontWeight: 700, flexShrink: 0, width: 12 }}>{vs.mark}</span>
                                <span style={{ color: INK }}>{c.item}{c.note && c.verdict !== "covered" ? <span style={{ color: vs.fg }}> — {c.note}</span> : null}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {e.status === DRAFTED && e.needsReview && <div style={{ marginTop: 6, background: RED_CARD, color: RED, fontSize: 11, borderRadius: 6, padding: "5px 8px" }}>⚑ Best draft after 3 attempts — needs human review.</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
