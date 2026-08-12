---
name: dedup-merge
description: Use whenever deciding if two pieces of content refer to the same concept, whether a fact is already covered by an existing doc, or how to resolve conflicting facts from different sources. Used by the validator and merger agents.
---

# Deduplication & merge rules

## What counts as "the same concept"
Two things are the same concept if a domain expert would file them under one
heading, even if worded differently. Signals it's the same concept:
- Same product/feature name, different casing/abbreviation ("SP" vs.
  "Sponsored Products").
- One is a subset described at different granularity ("CPC bidding" as a
  subsection of "Sponsored Products bidding", not its own doc) — prefer
  folding narrow topics into the parent concept unless the narrow topic has
  enough independent facts (5+) to justify its own doc.
- Listed as an alias in an existing doc's `aliases` frontmatter field.

Signals it's a *different* concept (don't merge):
- Different product line entirely (Sponsored Products vs. Sponsored Display
  are related but distinct — cross-link, don't merge).
- Different API vs. product concept (e.g. "Ads API Authentication" is
  distinct from "Sponsored Products" even though the API is used to manage
  SP campaigns).

When genuinely unsure, prefer the existing doc over creating a new one, and
add the new name as an `alias` — over-merging is easier to fix later than
duplicate docs drifting apart.

## What counts as a duplicate fact (skip, don't re-add)
A new fact is a duplicate if it asserts the same claim as an existing bullet,
regardless of exact wording ("min budget $1/day" vs "minimum daily budget of
one dollar"). Don't add a second bullet — if the new source corroborates it,
add the source to that bullet's citation list instead of writing a new line.

## Conflict resolution order
1. **Official beats unofficial.** `is_official: true` sources always win over
   third-party blogs/repos when they directly conflict.
2. **Newer beats older**, when both sources are the same tier (both official
   or both unofficial) and one is clearly dated later — treat the newer one
   as current and note the older figure as historical if it seems like a
   real change over time.
3. **If genuinely unresolvable** (both official, both current, still
   conflicting): keep both facts, cite both sources, and add a line under
   **Disagreements** in the doc. Never silently pick one and hide the
   conflict — that's exactly the "AI-made-up content becoming fact" failure
   mode this system exists to avoid.

## Multi-source corroboration
If 3+ independent sources state the same fact, that's a signal to raise
`confidence` on that fact/doc to `high` even if any single source alone
would only support `medium`.
