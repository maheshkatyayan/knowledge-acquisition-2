---
description: Re-fetch every known source and process only what changed
allowed-tools: Bash(node scripts/pipeline.js *)
---

Re-check every source in `state/sources.json`:

!`node scripts/pipeline.js recheck`

This is the safe-to-re-run proof. If nothing upstream changed, every source
should report SKIP, zero documents should change, and `git status` should be
clean. Report the summary counts and flag anything that changed unexpectedly.
