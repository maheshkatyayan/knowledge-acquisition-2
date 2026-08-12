---
description: Close out a manually delegated source with explicit provenance
argument-hint: <one-url> --documents=<concept.md[,other.md...]>
allowed-tools: Bash(node scripts/pipeline.js *)
---

Close the manually delegated source using an explicit source-to-document mapping:

!`node scripts/pipeline.js publish $ARGUMENTS`

Never omit `--documents`. The close-out command deliberately refuses to attribute
an entire knowledge bundle to a source because provenance must remain source-specific.
