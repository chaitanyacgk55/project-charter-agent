# Deploy the Project Charter Agent to BTP Kyma + Work Zone

This turns the Project Charter Agent into a tile in SAP Build Work Zone, backed by a
Node.js app on Kyma that calls SAP AI Core (Generative AI Hub), scans uploads with the
SAP Malware Scanning Service, and audit-logs each run into the shared
`growActive-tools-hdi` HANA Cloud container. It mirrors the SAP Code Reviewer /
Test Case Generator deployment pattern.

Run every command from the project root. The whole cluster side is **one command**
(`kubectl apply -k .`); the only manual pieces are the in-cluster image builds and the
BTP Cockpit clicks.

## How the charter is generated (reflection pipeline)

The server does not make one blind call. It runs a bounded **draft → self-critique → revise**
loop ([scripts/charter-pipeline.js](scripts/charter-pipeline.js)) — the agentic quality pattern
the original artifact used, ported server-side:

1. **Draft** — one AI Core call drafts all 11 components + the Annex from the SOW.
2. **Revise** — the model is handed its own draft plus the SOW and asked to audit it against
   every rule (financial exclusion, no invention, clause tags, SOW-silence, measurability,
   completeness counts, scrub/FILL handling) and return the **complete corrected charter**.
   Repeated up to `CHARTER_REFINE_PASSES` times; it stops early once every component validates.

`CHARTER_REFINE_PASSES` (env, default **1**; also per-request via the `/api/generate`
`refinePasses` field) tunes the cost/quality trade-off: `0` = single draft (fastest, same shape
as the SAP Code Reviewer), `1` = one refine pass (recommended), `2` = highest quality. The loop
degrades gracefully — a failed or regressive revise keeps the best draft. The response and the
`AGENT_AUDIT_LOG` message record how many passes ran.

## Architecture

```
Work Zone tile (external URL, new window)
      |  https://project-charter.a0967b4.kyma.ondemand.com
      v
Kyma Istio Gateway   (APIRule v2, noAuth, 900s timeout)
      |  http://project-charter-approuter:5000
      v
SAP Approuter        (XSUAA OAuth2 login + "Author" scope check)
      |  http://project-charter:5858  (internal ClusterIP)
      v
project-charter app  (Node.js UI + SOW→charter via AI Core + malware scan + HANA audit)
```

The gateway is `noAuth` on purpose: a browser opening the tile carries no bearer token
and the APIRule `jwt` handler cannot perform an interactive login. The **Approuter** does
the XSUAA auth-code flow and enforces the `Author` scope, then forwards to the internal app.

## Resolved values (this deployment)

| Item | Value |
|---|---|
| Namespace | `s4pc` (shared commons) |
| App URL | `https://project-charter.a0967b4.kyma.ondemand.com` |
| Role collection | `Z_project_charter` |
| XSUAA app / scope | `project-charter` / `$XSAPPNAME.Author` |
| AI Core deployment | `deccb24b09f3721c` |
| AI Core resource group | `growactivaite` |
| Shared HDI container | `growActive-tools-hdi` (binding Secret `growactive-tools-hdi-binding`) |
| Audit tables | `CHARTER_AUDIT`, shared `AGENT_AUDIT_LOG` |
| App image | `localhost:32137/project-charter:v1` |
| Approuter image | `localhost:32137/project-charter-approuter:v1` |
| DB deployer image | `localhost:32137/project-charter-db:v1` |
| Registry (push, in-cluster) | `dockerregistry.docker-registry.svc.cluster.local:5000` |
| Registry (pull, node port) | `localhost:32137` (cluster-specific — confirm on your cluster) |

---

## 0. One-time prerequisites

| # | What | Where / Notes |
|---|------|---------------|
| 0.1 | Kyma runtime entitled + provisioned, `kubectl` + `kubelogin` on PATH, Kyma context active | `kubectl get ns` triggers the browser OIDC login. |
| 0.2 | cluster-admin for your user | A ClusterRoleBinding bound to your email. |
| 0.3 | Kyma **Docker Registry** community module enabled | Images build in-cluster via Kaniko (no local Docker, no GitHub Actions). |
| 0.4 | Public GitHub repo with this code | Update the `--context=git://github.com/<you>/project-charter-agent.git#refs/heads/btp-charter-agent` in `k8s/build/kaniko-*.yaml` to your fork/branch. |
| 0.5 | `.env` present locally (gitignored) | AI Core + malware creds. Copy `.env.example` → `.env` and fill in. |
| 0.6 | SAP Build Work Zone subscribed, `Launchpad_Admin` assigned | To build the tile (§5). |
| 0.7 | Shared `growActive-tools-hdi` HDI container exists in `s4pc` | Usually already provisioned by an earlier growActive tool; else apply `k8s/hana.yaml` (§3c). |

---

## 1. Build the images in-cluster (Kaniko → internal registry)

Images are built *inside* Kyma by Kaniko Jobs (no Docker daemon) from the **public**
GitHub repo and pushed to Kyma's internal Docker Registry.

```powershell
kubectl apply -f k8s/build/kaniko-app.yaml
kubectl apply -f k8s/build/kaniko-approuter.yaml
kubectl -n s4pc wait --for=condition=complete job/kaniko-build-charter-app --timeout=15m
kubectl -n s4pc wait --for=condition=complete job/kaniko-build-charter-approuter --timeout=15m
```

Read the pull node port and confirm it matches the `image:` fields in
`k8s/deployment.yaml` / `k8s/approuter.yaml`:

```powershell
kubectl get dockerregistry default -n docker-registry -o jsonpath='{.status.internalAccess}'
```

> If the pull address differs from `localhost:32137`, update the `image:` fields.

---

## 2. Deploy the whole stack with Kustomize

```powershell
kubectl apply -k .
```

That single command, driven by `kustomization.yaml`, creates **everything**:

- `xsuaa.yaml` — XSUAA `ServiceInstance` + `ServiceBinding` (the BTP operator drops the
  credentials into the `project-charter-xsuaa-binding` Secret)
- `networkpolicy.yaml` — allow-policies (s4pc has a namespace-wide default-deny-ingress)
- `pvc.yaml`, `deployment.yaml`, `service.yaml` — the app
- `approuter.yaml` — the Approuter Deployment + Service
- `apirule.yaml` — the v2 APIRule (gateway → approuter)
- generated **`approuter-xsapp` ConfigMap** — from `approuter/xs-app.json`
- generated **`project-charter-secrets` Secret** — from the local gitignored `.env`

### Watch it come up

```powershell
kubectl get pods -n s4pc -w     # project-charter and project-charter-approuter -> Running
kubectl get apirule project-charter -n s4pc -o jsonpath='{.status.state}'   # Ready
kubectl logs -n s4pc deploy/project-charter -c server --tail=50
# expect:
#   Project Charter Agent UI running on http://localhost:5858/
#   [health] AI Core configured: deployment=deccb24b09f3721c, group=growactivaite
```

The app is now live at `https://project-charter.a0967b4.kyma.ondemand.com` (opening it
directly 401/redirects to login — expected; the tile handles SSO).

---

## 3. Secrets & optional services

### 3a. App Secret (AI Core + malware) — handled for you

`kubectl apply -k .` generates `project-charter-secrets` from `.env`. The app reads ONLY
the keys in `.env.example` — it has no XSUAA library and never reads `VCAP_SERVICES`
(auth is at the gateway/Approuter). To create it by hand instead:

```powershell
kubectl create secret generic project-charter-secrets -n s4pc --from-env-file=.env
```

### 3b. Malware scanning on upload

Every uploaded SOW file is scanned by the **SAP BTP Malware Scanning Service**
(`malware-scanner` / `clamav`) **before** it is written to disk
(`scripts/malware-client.js` + `receiveScanAndStore()` in `scripts/server.js`).

- **Malware found** → HTTP **422**, upload rejected, nothing written.
- **Scanner unreachable / errors** → **fail-closed** by default (HTTP **503**). Set
  `MALWARE_SCAN_REQUIRED=false` to fail-open (store with a warning).
- **Not configured** (no creds) → uploads stored, scanning skipped.

Credentials come from a **Cloud Foundry service key** on the `malware-scanner` instance
(BTP Cockpit → Cloud Foundry → Space → Instances → malware-scanner → Service Keys), added
to `.env` (`MALWARE_SCAN_URL` / `MALWARE_USERNAME` / `MALWARE_PASSWORD`). Then:

```powershell
kubectl apply -k .                                   # regenerates the Secret from .env
kubectl -n s4pc rollout restart deploy/project-charter
kubectl -n s4pc exec deploy/project-charter -c server -- node -e "fetch('http://localhost:5858/api/health').then(r=>r.json()).then(j=>console.log(JSON.stringify(j.malware)))"
# expect: {"configured":true,"failClosed":true}
```

Test with the harmless **EICAR** string (every scanner flags it) — a `PUT` to
`/api/upload/<project>/eicar.txt` should return **422** and leave nothing on disk.

### 3c. Charter-audit logging to the shared HDI container

Each charter run is logged (project, SOW reference, component counts, FILL-token count,
author identity) into **`CHARTER_AUDIT`**, and one row per run into the shared
**`AGENT_AUDIT_LOG`**, in the common **`growActive-tools-hdi`** HANA Cloud container.

> The instance + binding usually already exist in `s4pc` from an earlier growActive tool.
> Apply `k8s/hana.yaml` only if they are missing. It is NOT part of `kubectl apply -k .`.

```powershell
# (only if the shared instance/binding is missing)
kubectl apply -f k8s/hana.yaml
kubectl get serviceinstance growactive-tools-hdi -n s4pc -w        # READY true
kubectl get servicebinding  growactive-tools-hdi-binding -n s4pc   # READY true

# Build the deployer image, then deploy THIS tool's tables (CHARTER_AUDIT + AGENT_AUDIT_LOG)
kubectl apply -f k8s/build/kaniko-db.yaml
kubectl -n s4pc wait --for=condition=complete job/kaniko-build-charter-db --timeout=10m
kubectl -n s4pc delete job project-charter-hdi-deploy --ignore-not-found
kubectl apply -f k8s/hdi-deploy-job.yaml
kubectl -n s4pc wait --for=condition=complete job/project-charter-hdi-deploy --timeout=10m
kubectl -n s4pc logs job/project-charter-hdi-deploy
```

> **Shared-container safety:** the deploy Job passes `--no-auto-undeploy`, so it NEVER
> removes tables owned by OTHER growActive tools (e.g. the Code Reviewer's `REVIEW_AUDIT`).

The app reads `HANA_CREDENTIALS` from the binding Secret with `optional: true` — **if the
Secret is absent the app runs normally and skips audit logging** (`scripts/hana-logger.js`
is best-effort, never blocks a run). Verify:

```powershell
kubectl -n s4pc exec deploy/project-charter -c server -- node -e "fetch('http://localhost:5858/api/health').then(r=>r.json()).then(j=>console.log(JSON.stringify(j.hana)))"
# expect: {"configured":true}
```

### 3d. Governance-brain grounding (optional)

The charter can be grounded in the organization's **S/4HANA Public Cloud clean-core
governance brain** — the same MCP server the SAP Code Reviewer uses, reached in-cluster at
`http://brain.s4pc.svc.cluster.local:3002/mcp`. Before drafting, if the brain is configured,
the app ([scripts/brain-enrich.js](scripts/brain-enrich.js)) fetches clean-core governance
context for the SOW's scope and verifies released OData APIs (`API_*`) named in the SOW, then
injects those **verified facts** into the draft/revise prompts.

**Strictly-SOW-only is preserved:** brain facts are grounding/verification only — they go into
the **Annex** (`annex.governanceChecks`, tagged `[brain]`) and never add to or change any of the
11 charter components.

**Credentials** come from a `brain-access` Secret in `s4pc` (created by the brain team) with keys
`BRAIN_MCP_URL` and `BRAIN_API_KEY`. [deployment.yaml](k8s/deployment.yaml) wires them with
`optional: true` — **if the Secret is absent, the app runs normally and skips the brain**
([scripts/brain-client.js](scripts/brain-client.js)). It is a pure enhancement, never a hard dependency.

> **Auth header gotcha (same as the reviewer):** in-cluster the brain is called with the API key
> in the **`x-api-key`** header, NOT `Authorization: Bearer` — the `s4pc` Istio mesh reserves
> `Authorization` for JWT validation. The client defaults to `x-api-key`
> (overridable via `BRAIN_AUTH_HEADER` / `BRAIN_AUTH_PREFIX`).

Verify the live connection from the pod:

```powershell
kubectl -n s4pc exec deploy/project-charter -c server -- node -e "fetch('http://localhost:5858/api/health?brain=1').then(r=>r.json()).then(j=>console.log(JSON.stringify(j.brain)))"
# expect: {"configured":true,"ok":true,"sessionId":"..."}
```

At generation time the pod logs `[generate][brain] facts injected — …`, the charter JSON carries
`_brainUsed: true`, and brain-verified items appear in the Annex's governance checks.

---

## 4. Assign the Role Collection

`Z_project_charter` is created with the XSUAA instance (`xs-security.json` / `xsuaa.yaml`).
**Every author — including you for testing — must have it**, or the Approuter's scope check
returns **403 after a successful login**.

- BTP Cockpit → **Security → Users** → pick the user → **Role Collections** →
  **Assign Role Collection** → `Z_project_charter`.

After assigning, open the app in a **fresh/incognito window** so a new token carries the scope.

---

## 5. Create the Work Zone tile

The app is hosted in Kyma and reached by URL, so it does **not** appear under BTP
"HTML5 Applications." Work Zone links to it as an **external-URL tile** (a `Local` URL
tile: Content Manager → Create → App → URL), built by hand.

| Object | Value |
|---|---|
| **App (tile)** | `Project Charter Agent` — URL `https://project-charter.a0967b4.kyma.ondemand.com`, **open in New Window**; Semantic Object `ProjectCharter`, Action `create`; icon `sap-icon://document-text` |
| **Group** | `PMO Agent Suite` |
| **Page** | `AI Tools` (a section on the page contains the group/app) |
| **Role** | `Everyone` (for the first test) — must list the App, the Group, and the Space |
| **Site** | published and set as default |

Steps in Work Zone **Site Manager**: Create → App (title, icon, Navigation, external URL,
open in new window); Create → Group and add the app; create/extend a Page with a section
holding the group; open the `Everyone` Role → add the App, Group and Space; publish the site.

---

## 6. End-to-end verification

1. Open the Work Zone site; the **Project Charter Agent** tile appears.
2. Click it → new window → XSUAA login (silent SSO if already logged in) → the UI loads.
3. Upload a small test SOW (`.docx` or `.txt`) → **Generate charter**. Watch the pod:

   ```powershell
   kubectl logs -n s4pc deploy/project-charter -c server -f
   # expect:
   #   [generate] calling AI Core for project=...
   #   [generate] wrote charter path=.../reports/...-charter.json
   #   [generate][audit] row written
   ```
4. The 11 components render; download the charter (.doc) and Annex (.doc).

---

## Common issues (same fixes as the reference pattern)

| Symptom | Fix |
|---|---|
| `ImagePullBackOff` on `localhost:32137/...` | Run the Kaniko jobs; confirm the docker-registry module is `Ready`, `dockerregistry-config` exists in `s4pc`, and the `image:` node port matches `.status.internalAccess.pullAddress`. |
| **503 "no healthy upstream"** at the gateway | The `networkpolicy.yaml` allow-policies are required (s4pc default-deny-ingress). Confirm both are applied. |
| Tile → **"RBAC: access denied"** | Gateway is `noAuth`; the Approuter does interactive login. Confirm the APIRule `noAuth: true`. |
| Approuter — **"No UAA service found"** | Binding Secret mounted + `SERVICE_BINDING_ROOT=/bindings` (already set). |
| **403 after a successful login** | User lacks `Z_project_charter`. Assign it (§4); re-login in a fresh window. |
| `POST /api/generate` → **504** | APIRule `timeout: 900` + Approuter destination `"timeout":900000` (already set). |
| Model did not return JSON | See `reports/<project>-charter.log.txt` for the raw response; large SOWs can exceed context — split or scrub. |

---

## Upgrades

```powershell
# 1. Change code, push to GitHub (code only)
git push origin btp-charter-agent
# 2. Rebuild in-cluster (Jobs are immutable: delete + re-apply)
kubectl -n s4pc delete job kaniko-build-charter-app --ignore-not-found
kubectl apply -f k8s/build/kaniko-app.yaml
kubectl -n s4pc wait --for=condition=complete job/kaniko-build-charter-app --timeout=15m
# 3. Roll the Deployment (imagePullPolicy: Always re-pulls the rebuilt :v1)
kubectl rollout restart -n s4pc deploy/project-charter
```

## Teardown

```powershell
kubectl delete -k .
```

Then in BTP Cockpit delete the Work Zone tile and the role-collection assignments. The
shared `growActive-tools-hdi` container is left intact (other tools use it); the
`CHARTER_AUDIT` table is harmless to leave in place.
