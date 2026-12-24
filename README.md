# Project Charter Agent

**PMO Agent Suite · SAP S/4HANA Public Cloud**

An AI agent that turns a **Statement of Work (SOW)** into a review-ready first-draft **SAP PM_15 Project Charter** — plus a companion **Annex** — using only what the SOW contains.

---

## What it does

The agent reads your SOW and supporting documents, captures each fact with its source, then drafts each of the **11 charter components** and checks every one against a fixed specification, revising until complete. It uses only what the documents contain — it never invents. Where the SOW is silent it writes *"not covered in SOW"*, and financial values are excluded throughout.

It produces two Word documents together:

- **Project Charter (SAP PM_15)** — cover, document identification, the full 11-component body, and authorization & acceptance signature blocks.
- **Companion Annex** — SOW coverage report, source-tagged fact registry, cross-table consistency check, fill checklist, and PM review notes.

---

## Two ways to run it

1. **Deployed on SAP BTP (Kyma) as a Work Zone tile** — the production path, mirroring the
   SAP Code Reviewer / Test Case Generator deployment. A Node.js app runs behind an XSUAA
   approuter, calls **SAP AI Core (Generative AI Hub)** server-side, scans every upload with
   the **SAP Malware Scanning Service**, and audit-logs each run into the shared
   `growActive-tools-hdi` HANA Cloud container. Users reach it from a Work Zone tile with SSO —
   no API key, no Claude.ai account. **See [DEPLOY.md](DEPLOY.md).**
2. **As a Claude.ai artifact** — the original single-file React agent, for quick/standalone use.

### Deployment at a glance (BTP path)

| Setting | Value |
|---|---|
| Kyma namespace | `s4pc` |
| Role collection | `Z_project_charter` |
| AI Core deployment | `deccb24b09f3721c` · resource group `growactivaite` |
| Shared HDI container | `growActive-tools-hdi` (schema-based audit logging) |
| Audit tables | `CHARTER_AUDIT`, shared `AGENT_AUDIT_LOG` |
| Malware scanning | SAP Malware Scanning Service (ClamAV), same as the reference tools |

Build the images in-cluster (Kaniko), then `kubectl apply -k .` brings up the whole stack.
Full steps, verification, and troubleshooting are in **[DEPLOY.md](DEPLOY.md)**.

## How to run it as an artifact

This is a single-file React agent that runs as a **Claude.ai artifact** — no install, no API key, and no local setup for end users.

1. Sign in to **Claude.ai** in the organization where you want it available.
2. Start a new chat, paste the contents of `Project_Charter_Agent.jsx`, and let Claude render it as an artifact.
3. **Publish** the artifact and share that link with your users.
4. Users open the link, sign in with their Claude account, attach a SOW, and press **Run agent loop**.

> **Multi-org note:** artifacts live inside the organization that created them. If your users span more than one organization, publish a copy in **each** org so everyone opens the link for their own organization. Creating artifacts requires the org's **"Code execution and file creation"** capability to be enabled (Organization settings → Capabilities).

An in-app **User Guide** (📘 button, top-right) covers quick start, the screen, running, outputs, flags, best practices, and troubleshooting — with a link to the demo video.

---

## Inputs

| Channel | What it carries |
|---|---|
| **SOW** (primary) | Scope, value, waves/phases, signatories, dates, milestones. A scrubbed SOW is recommended. |
| Risks / Issues | A risk or issue log, if kept separately. |
| Stakeholder Register | Sponsor, steering board, process owners, key users. |
| Process Scope | In-scope lines of business, scope items, integrations, migration. |

**Accepted formats:** PDF, Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`/`.xls`), CSV, and images — or paste text directly.

---

## The 11 charter components

1. Project Purpose
2. Objectives & Success Criteria
3. High-Level Requirements
4. Boundaries & Deliverables
5. Summary Milestone Schedule
6. Overall Project Risk
7. Assigned PM & Authority
8. Sponsor Name & Authority
9. Assumptions & Constraints
10. Key Stakeholders
11. Project Exit Criteria

A component is marked **validated** only when every required line item is covered.

---

## Governing rules

- **Strictly SOW-derived** — never invents, benchmarks, or borrows; gaps read *"not covered in SOW."*
- **No financial values** anywhere — a payment-linked milestone keeps its name and date, never its amount.
- **Content-scaled** — every objective, requirement, deliverable, milestone, risk, assumption, and stakeholder is rendered in full.
- **Traceable** — every bullet and table row is tagged to the SOW clause, page, or figure it came from.
- **Review-ready draft** — output is a first draft for human review; scrubbed values appear as `[FILL: …]` tokens for a reviewer to complete.

---

## Repository contents

| Path | Description |
|---|---|
| `Project_Charter_Agent.jsx` | The agent (single-file React). Paste into Claude.ai to run as an artifact. |
| `DEPLOY.md` | **BTP Kyma + Work Zone deployment guide** (the production path). |
| `Dockerfile`, `kustomization.yaml`, `xs-security.json`, `.env.example` | App image, one-command deploy, XSUAA config, secret template. |
| `scripts/` | The Node.js server (`server.js`) and clients: AI Core, HANA audit logger, malware scanner. |
| `.claude/agents/project-charter-agent.md` | The charter agent's system prompt (11 components + Annex spec), used server-side. |
| `public/charter.html` | The web UI (SOW upload, generate, render, Word export). |
| `approuter/` | The XSUAA login proxy (SAP Approuter) in front of the app. |
| `db/` | HDI container content — `CHARTER_AUDIT` + shared `AGENT_AUDIT_LOG` tables. |
| `k8s/` | Kyma manifests (deployment, approuter, APIRule, XSUAA, HANA, network policies, Kaniko build jobs). |
| `samples/example-charter.json` | The output JSON shape the agent follows. |
| `README.md`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE`, `.gitignore` | Docs & housekeeping. |

---

*PMO Agent Suite · Project Charter Agent*
