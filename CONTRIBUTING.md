# Contributing

Thanks for helping improve the Project Charter Agent.

## Principles to preserve
Any change must keep the agent's core guarantees:
- **SOW-only** — never invent, benchmark, or borrow content; unknowns read "not covered in SOW".
- **No financial values** anywhere in the charter.
- **Traceability** — every line tagged to its SOW source.
- **Review-ready draft** — output remains a first draft for human review.

## How to propose a change
1. Open an issue describing the change and why.
2. Make the change in `Project_Charter_Agent.jsx`.
3. Test against a representative set of SOWs (include a scrubbed one and a milestone/Gantt-heavy one) and confirm all 11 components still validate and no financial values appear.
4. Note the change in `CHANGELOG.md`.
5. Submit a pull request for review.

## Style
Keep the agent a single self-contained file so it can run as a Claude artifact without a build step.
