---
name: citation-tracking
description: Use whenever recording where a fact came from, judging source reliability, or deciding a confidence level. Applies to the extractor, validator, merger and publisher agents.
---

# Provenance & citation rules

## Every fact needs a source
No fact is written into `knowledge/concepts/*.md` without at least one entry
in that doc's `sources` frontmatter list and an inline `[source: <key>,
confidence: <level>]` tag whose key resolves to one of those entries in the body. If you generalized, summarized, or
inferred something beyond what a source literally states, say so — e.g.
"(inferred from general Ads API rate-limit patterns, not explicitly stated)"
— rather than presenting an inference as a directly sourced fact.

## Source tiers (used for `is_official` and conflict resolution)
- **official-docs**: advertising.amazon.com, developer-facing Amazon Ads API
  docs, Amazon's own GitHub orgs/repos, Amazon Ads help center.
- **api-reference**: Amazon Ads API reference and developer docs.
- **blog**: agency blogs, Amazon Ads partner blog posts, Medium/Substack
  posts about Amazon Ads.
- **repo**: third-party GitHub repos (tooling, wrappers, examples) — treat
  code comments/READMEs as unofficial unless the repo is Amazon-owned.
- **mcp-listing**: MCP server directory entries/descriptions.

Only `official-docs` (and Amazon-owned repos) get `is_official: true`.

## Confidence levels
- `high`: explicitly and unambiguously stated by an official source, or
  corroborated by 3+ independent sources.
- `medium`: explicitly stated by a single non-official source, or stated
  by an official source but with some ambiguity/context-dependence.
- `low`: inferred, implied, or found in only one low-reliability source.
  Docs that are mostly `low` confidence should be marked
  `status: needs-review` in frontmatter.

## Recording last_checked
Every time a source is re-fetched (even if unchanged), update that source's
`last_checked` date in the doc's frontmatter — this is what lets a human
tell "this was verified last week" from "this hasn't been checked in months"
at a glance, independent of whether the content itself changed.

## Never do this
- Never write a fact with no source.
- Never upgrade confidence to `high` just because a fact "sounds right."
- Never cite a source you didn't actually fetch/read in this pipeline run.

## Source keys, not labels

Body citations reference a frontmatter `key` (`S1`, `S2`), never a prose label.
A bullet tagged `[source: official docs, confidence: high]` is unfollowable: with
four sources on a document, nobody can tell which one said it. The validator
rejects any key that does not resolve to a `sources` entry.

When two independent sources assert the same claim, write one bullet citing both
(`[source: S1+S2, confidence: high]`). Two bullets saying the same thing is a
merge failure, not thoroughness.
