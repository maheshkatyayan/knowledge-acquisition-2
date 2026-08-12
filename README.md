# Knowledge Acquisition System

An autonomous, safe-to-rerun pipeline that discovers, extracts, validates,
merges, and publishes domain knowledge as an **OKF v0.1** bundle, using the
OKF v0.1 rules supplied with this assignment. The validator keeps the one hard
conformance rule explicit (`type`) and documents this project's provenance
extension separately.

Built as a Claude Code project. Node.js owns the deterministic spine (source
identity, fetching, hashing, validation, index generation, stage sequencing).
Five Claude Code subagents own the judgment (what counts as a concept, which
sentences are facts, how to merge conflicting sources).

The pipeline is domain-agnostic. This repository ships a worked Amazon Ads bundle
because the assignment asked for one, but nothing in `scripts/` hard-codes a
company or a product.

- `ARCHITECTURE.md` — components, data flow diagram, tool grants, tech choices
- `DESIGN.md` — tradeoffs, what changed and why, what I would improve
- `RUN.md` — an unedited end-to-end terminal session, including the re-run proof

## Requirements

- Node.js 18 or later (developed on v22)
- [Claude Code](https://docs.claude.com/en/docs/claude-code) signed in, for the
  four agent stages. The deterministic layer and the full test suite run without it.

## Setup

```bash
git clone https://github.com/maheshkatyayan/knowledge-acquisition-2
npm install
npm test          # run the current test suite, no network required
# The current v5 source tree contains 50 deterministic tests.
```

If your plan lacks native web fetch, add an MCP so the Scout can reach pages:

```bash
claude mcp add playwright npx @playwright/mcp@latest
```

## Running the pipeline

Everything goes through the orchestrator. Running stages by hand skips the
validation gate and the run log.

```bash
# Ingest one or more sources end to end
node scripts/pipeline.js ingest https://example.com/docs --type=official-docs

# Re-check every known source; only changed ones re-enter the stages
node scripts/pipeline.js recheck

# Show the source registry
node scripts/pipeline.js status

# Discover a topic, let Scout return 3–8 typed URLs, then ingest them end to end
node scripts/pipeline.js discover "Amazon Ads" --runner=claude

# Validate the whole bundle against OKF v0.1 plus the provenance rules
node scripts/validate-okf.js --bundle
```

Slash commands `/ingest` and `/recheck` wrap the same commands inside Claude Code.

Source types: `official-docs`, `api-reference`, `blog`, `repo`, `mcp-listing`.

When the agent stages were intentionally delegated inside an interactive Claude Code
session, close the loop so the index, log, and registry are still written by code.
The document list is mandatory: publication never infers that a source contributed
to every document in the bundle:

```bash
node scripts/pipeline.js publish <one-url> --documents=<concept.md[,other.md...]>
```

## Proving the live Claude path

The checked-in run log is the evidence, not a prose claim. Run a real discovery session
with Claude Code, then verify that the run was actually executed by the spawned agent path:

```bash
node scripts/pipeline.js discover "Amazon Ads" --runner=claude
npm run verify:live
```

`verify:live` fails closed unless `state/run-log.json` contains a `discover` run with
`runner=claude`, non-empty Scout candidates, and at least one processed source. Commit
the resulting `state/run-log.json` and `state/stage-transcripts/` so the reviewer can inspect
the raw Scout/Extractor/Validator/Merger/Publisher prompts and outputs. A manual runner is
explicitly not accepted as live proof.

## Proving it is safe to re-run

```bash
md5sum state/sources.json knowledge/index.md
node scripts/pipeline.js recheck
md5sum state/sources.json knowledge/index.md   # identical
git status --short                             # only state/run-log.json
```

Unchanged sources write nothing at all: no cache rewrite, no `last_fetched` bump.
`RUN.md` section 4 shows this, and section 5 shows the opposite case, where one
source whose content differs re-enters the stages while the rest still skip.

## Layout

```
amazon-ads-kb/
├── CLAUDE.md                        scope, pipeline, safe-rerun protocol
├── ARCHITECTURE.md                  design, data flow, component responsibilities
├── DESIGN.md                        tradeoffs and what I would improve
├── RUN.md                           real end-to-end session output
├── .claude/
│   ├── settings.json                PreToolUse + PostToolUse hooks, permissions
│   ├── agents/                      scout, extractor, validator, merger, publisher
│   ├── commands/                    /discover, /ingest, /recheck, /publish
│   └── skills/                      okf-format, dedup-merge, citation-tracking
├── scripts/
│   ├── pipeline.js                  the orchestrator: Discover + sequences all five stages
     │   ├── discovery-utils.js          strict Scout output parser
│   ├── url-canonical.js             source identity
│   ├── fetch-source.js              fetch, normalize, hash, change detection
│   ├── hash-utils.js
│   ├── state-store.js               source registry + run log
│   ├── validate-okf.js              OKF conformance + provenance extension
│   ├── generate-index.js            derives index.md and log.md from the bundle
│   ├── adopt-cache.js               register a source already in raw-cache
│   ├── hook-validate-before-write.js
│   ├── hook-postwrite-validate.js
│   └── run-tests.js
├── knowledge/                       the OKF bundle
│   ├── index.md                     generated; carries okf_version per spec §11
│   ├── log.md                       appended by the pipeline, ISO date headings
│   ├── raw-cache/                   normalized markdown per fetched source
│   └── concepts/                    17 concept documents
└── state/
    ├── sources.json                 knowledge state: url -> hash, type, status
    ├── run-log.json                 activity record, append-only
    ├── .lock                        transient mutex directory (not committed)
    └── stage-transcripts/           prompt + raw output of every agent stage call
```

## OKF conformance

The validator has two layers and reports which one a message comes from.

**Layer 1, the spec.** OKF v0.1 §9 requires exactly one frontmatter field on a
concept document: a non-empty `type`. `index.md` and `log.md` are reserved
filenames with defined formats (§6, §7), and `okf_version` belongs in the
bundle-root `index.md` only (§11). Missing optional fields are warnings, never
failures, because §9 requires consumers to tolerate them.

**Layer 2, this project's extension.** `id`, `confidence`, `sources`, `aliases`
and the inline `[source: S1, confidence: high]` tags are producer-defined keys,
which §4.1 explicitly permits. They exist because a knowledge base an agent will
act on needs provenance the spec does not mandate.

Every fact cites a source key that resolves to a frontmatter entry. A prose label
is rejected: with four sources on one document, "official docs" traces nowhere.

## Known limitations

- Fetching handles HTML, JSON, and plain markdown. Pages requiring a browser must
  be routed through the Playwright MCP by hand. (This is also why one live source
  in this bundle, `advertising.amazon.com/API/docs/en-us/`, a JS-rendered SPA
  shell, was not attempted: `fetch-source.js` would only capture the empty shell,
  not the docs.)
- Change detection is per source. When a page changes, `fetch-source.js` computes a
  small changed-line window and the agent stages receive that delta first, rather
  than the whole unchanged page. The cached full source remains available for
  local context and provenance.
- Same-concept matching is the Validator's judgment with no embedding pre-filter.
  At a few hundred concepts that will need one. See `DESIGN.md` §6.
- The bundle draws on ten sources across four types (official-docs, repo,
  mcp-listing, blog), three of them official: `advertising.amazon.com` and two
  repos under Amazon's own `amzn` GitHub org. The authentication merge keeps the
  third-party disagreement explicit, then resolves the authoritative question
  at the integration-model level: Amazon's official material supports OAuth for
  direct API access, while the brokered bearer-token claim remains scoped to the
  third-party service that makes it. The document does not turn that distinction
  into a false contradiction. See `knowledge/concepts/api-authentication.md`.
- Some `advertising.amazon.com` pages return HTTP 403 to datacenter IP ranges.
  When that happens, `scripts/adopt-cache.js` can register an already captured
  cache with a hash recomputed from the file; it never invents a hash or source
  body. A live run should report the 403 rather than pretending the page was
  fetched successfully.
- One live blog source was ingested and discarded: the Extractor read it and
  correctly found zero checkable facts (marketing copy for a paid course, not
  claims about how Amazon Ads works), so nothing was merged or published from
  it. See `RUN.md` §8.2. This is the extractor rule working as designed, not a
  gap, but it means "ten sources ingested" is not the same as "ten sources
  contributing facts" — two sources (this blog and one `amzn` SDK README)
  contributed no documents, which `state/sources.json` records honestly via an
  empty `contributed_documents` list rather than hiding it.


### Provenance hardening
Each processed source records only the concept documents whose bytes changed during that source's own before/after snapshot. The run log also records `documents_by_source`, making the source-to-document relationship auditable instead of attributing one global diff to every source in a batch.
