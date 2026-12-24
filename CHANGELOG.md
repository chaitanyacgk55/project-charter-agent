# Changelog

All notable changes to the Project Charter Agent are recorded here.
Releases are dated; this build is de-versioned by design.

## August 2026 release (current)

**Added**
- In-app **User Guide** (📘 button) with quick start, screen overview, running, outputs, flags, best practices, and troubleshooting — including a link to the demo video.
- **Completion bar** enhancements: separate counts for *validated* and *needs-review* components, a two-segment progress bar, a legend, and a "Charter created — ready to download" status card.

**Fixed**
- Agent Trace kitchen scene now lands on the **"served / final dish"** state once a charter is produced (previously it could fall back to "prepping" when a run finished with best-draft components), and stays there until Reset.

**Changed**
- Version labels removed throughout for a clean, simple presentation.

## Unreleased (planned for a later release)

- Read every input format in batches (long Word/PPT/Excel text and all embedded images), matching the way large PDFs are read.
- Prompt-injection screening of SOW text (treat document text as untrusted).
- Self-hosted transport option (route model calls through a small backend) with streaming and clearer error handling, for running independently of the Claude artifact environment.
