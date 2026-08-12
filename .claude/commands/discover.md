---
description: Discover 3-8 candidate sources for a topic and ingest them end to end
argument-hint: <topic>
allowed-tools: Bash(node scripts/pipeline.js *)
---

Run the autonomous discovery pipeline for: $ARGUMENTS

!`node scripts/pipeline.js discover $ARGUMENTS`

The orchestrator asks Scout for a mixed shortlist, parses only the strict shortlist format, then sends each candidate through Fetch → Extract → Validate → Merge → Publish.
