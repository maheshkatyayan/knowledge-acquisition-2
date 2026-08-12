# Knowledge Acquisition System

You operate a repeatable pipeline that keeps `knowledge/` current, accurate, and
de-duplicated as sources appear and change. The job is not to answer one
question. It is to run the loop.

## Mission

Given source URLs or a topic, maintain a bundle of OKF v0.1 markdown documents
under `knowledge/concepts/`, one per distinct concept, each with a `type`,
provenance, and cross-links.

Running the pipeline twice over unchanged sources must change nothing on disk
except the append-only run log. Running it after a source changes must touch only
the concept documents that source contributed to.

## How to run it

Use the orchestrator. Do not run stages by hand.

```
node scripts/pipeline.js ingest <url...> [--type=official-docs|api-reference|blog|repo|mcp-listing]
node scripts/pipeline.js recheck
node scripts/pipeline.js status
```

The orchestrator canonicalises the URL, fetches, hashes, decides skip or process,
sequences the four agent stages, validates the whole bundle, regenerates
`knowledge/index.md`, appends `knowledge/log.md` and `state/run-log.json`, and
only then marks sources published. If validation fails, nothing is marked
published, which is deliberate: a half-written bundle must not look finished.

If the agent stages ran inside a Claude Code session rather than through the
spawned CLI, close the loop with `node scripts/pipeline.js publish <one-url> --documents=<concept.md[,other.md...]>` so
the index, the log, and the source registry are still written by code.

## Pipeline

| Stage | Subagent | Responsibility |
|---|---|---|
| Discover | `scout` | Given a topic or seed, propose a mixed shortlist of source URLs. Read-only. |
| Extract | `extractor` | Pull atomic facts out of one fetched source and tag each with a concept and a confidence. Read-only. |
| Validate | `validator` | Classify each fact against the existing bundle: new, duplicate, contradiction, update. Read-only. |
| Merge | `merger` | Resolve duplicates and conflicts, decide which document each fact lands in. Read-only. |
| Publish | `publisher` | Write the OKF documents. The only stage holding a write tool. |

Four of the five subagents hold no write tool. That is not caution for its own
sake: a stage that can write can skip the stages after it, and the guarantees
this system makes all live in those later stages.

## Deterministic versus fuzzy

The rule: **if getting it wrong is a bug, it is code; if getting it wrong is a
judgment call, it is Claude.**

Code, in `scripts/`:

* `url-canonical.js` — source identity. Two spellings of one URL are one source.
* `fetch-source.js` — fetch, normalize to markdown, hash, report changed or not.
* `hash-utils.js` — whitespace-normalized content hashing.
* `state-store.js` — the source registry and the run log.
* `validate-okf.js` — OKF conformance and provenance rules, wired to two hooks.
* `generate-index.js` — `index.md` and `log.md`, derived from the bundle.
* `pipeline.js` — stage sequencing and the publish gate.

Claude, in the subagents:

* What counts as the same concept as an existing document.
* Which sentences in a page are checkable facts and which are marketing copy.
* How to merge two descriptions of one thing without concatenating them.
* Which source wins when two conflict, and how to phrase the disagreement when
  neither does.

## Safe-rerun protocol

1. The orchestrator canonicalises before it does anything else. `/en-us/x/` and
   `http://www.host/x` are the same source and get one registry entry.
2. A source is skipped only when its hash matches **and** its status is
   `published`. A run that died after fetching leaves the source in `fetched`, so
   the next run picks it up rather than skipping it forever.
3. An unchanged source writes nothing. No cache rewrite, no `last_fetched` bump.
   A no-op run leaves `git status` clean apart from the run log.
4. A source that cannot be fetched is not a source that changed. A network error
   against an already-published source is recorded in the run log and leaves the
   registry untouched.
5. Never delete a concept document because a contributing source changed. Update
   the facts that trace to that source and re-merge the rest.

## Provenance

Every fact traces to a source key defined in that document's frontmatter, cited
inline as `[source: S1, confidence: high]`. A prose label like "official docs" is
rejected by the validator, because with four sources on a document nobody can
tell which one said it.

Prefer official and primary sources. Third-party repositories, package listings
and technical writeups are secondary and corroborating. When two independent
sources assert the same claim, cite both on one bullet (`S1+S2`) rather than
writing the bullet twice.

Never write a fact with no source. If you inferred something, say so in the text
rather than dressing it as sourced.

## Scope

In scope: anything traceable to a fetched source on the topic the user gave.

Out of scope: unsourced assertions, marketing copy restated as fact, and anything
the pipeline did not fetch. The pipeline takes its domain from the user; it holds
no hard-coded assumption about a particular company or product.

## Before writing your first document

Read `.claude/skills/okf-format/SKILL.md`, `.claude/skills/dedup-merge/SKILL.md`,
and `.claude/skills/citation-tracking/SKILL.md`. They carry the concrete schema,
merge, and citation rules the hooks enforce.


## Pipeline

The supported autonomous path is Discover → Extract → Validate → Merge → Publish. Use `node scripts/pipeline.js discover <topic>` when the input is a topic rather than a known URL.
