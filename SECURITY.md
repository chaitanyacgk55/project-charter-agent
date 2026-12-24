# Security & Data Handling

## How this agent runs
This artifact runs on **Claude.ai** using each user's own Claude account. There is **no API key or secret in this source file**, and end users do not provide one.

## Data handling
- The SOW and any supporting documents you attach are processed **in your Claude session** to generate the charter and Annex.
- A **scrubbed SOW is recommended** — mask client-identifying details before running, after alignment with your project/client team. Scrubbed values are returned as `[FILL: …]` tokens for a reviewer to complete.
- Financial values are **excluded** throughout by design.
- Treat generated charters and the fact registry as **confidential** client material.

> A separate self-hosted variant (frontend + backend) can persist runs on a server; that variant has its own data-protection posture and is **not** covered by this repository.

## Reporting a concern
Report any security or data-handling concern to your **pilot lead** (or the PMO Agent Suite owner), including the SOW used and what you observed. Do not attach unscrubbed client documents when reporting.
