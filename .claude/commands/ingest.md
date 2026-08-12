---
description: Run the full pipeline for one or more source URLs
argument-hint: <url> [url...] [--type=official-docs|api-reference|blog|repo|mcp-listing]
allowed-tools: Bash(node scripts/pipeline.js *)
---

Run the knowledge acquisition pipeline for: $ARGUMENTS

Use the orchestrator so all five stages are sequenced and recorded, rather than
running stages by hand:

!`node scripts/pipeline.js ingest $ARGUMENTS`

Then report what changed: sources skipped as unchanged, sources processed,
concept documents created or updated, and any disagreement the Merger recorded.
