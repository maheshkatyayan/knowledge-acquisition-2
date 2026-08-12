# System and Agent Architecture

## 1. What the system is

A Claude Code project that maintains a knowledge bundle. Node.js owns the
deterministic spine; five Claude Code subagents own the judgment. The deliverable
is `knowledge/`, an OKF v0.1 bundle, plus the state that makes re-running it safe.

There is no server, no database, and no framework. The bundle is files, the state
is two JSON files, and the orchestration is one Node script that calls subagents.

## 2. Data flow

```
                    node scripts/pipeline.js ingest <url>
                                  |
                                  v
                    +---------------------------+
                    |  canonicalizeUrl()        |   code
                    |  /en-us/x/ -> /x          |
                    +---------------------------+
                                  |
                                  v
                    +---------------------------+
                    |  fetchSource()            |   code
                    |  fetch -> markdown -> hash|
                    +---------------------------+
                                  |
                 hash matches AND status=published?
                        |                     |
                       yes                    no
                        |                     |
                        v                     v
                 +------------+     +--------------------+
                 | SKIP       |     | knowledge/raw-cache|
                 | no writes  |     | + state: fetched   |
                 +------------+     +--------------------+
                        |                     |
                        |                     v
                        |          +----------------------+
                        |          | extractor  (Read)    |  facts + concept + confidence
                        |          +----------------------+
                        |                     |
                        |                     v
                        |          +----------------------+
                        |          | validator  (Read)    |  new | duplicate | contradiction | update
                        |          +----------------------+
                        |                     |
                        |                     v
                        |          +----------------------+
                        |          | merger     (Read)    |  conflict resolution, one doc per concept
                        |          +----------------------+
                        |                     |
                        |                     v
                        |          +----------------------+
                        |          | publisher  (Write)   |
                        |          +----------------------+
                        |                     |
                        |          PreToolUse hook: reject malformed Write
                        |          PostToolUse hook: re-read, reject and revert bad Edit
                        |                     |
                        |                     v
                        |          knowledge/concepts/*.md
                        |                     |
                        +----------+----------+
                                   |
                                   v
                    +---------------------------+
                    | validate whole bundle     |   code, publish gate
                    +---------------------------+
                          fail |        | pass
                               v        v
                   nothing published   generate index.md
                                       append log.md
                                       append state/run-log.json
                                       mark sources published
```

Discover is the first orchestrated stage: Scout returns candidates, the deterministic parser validates their shape, and each candidate enters the same Fetch/Extract/Validate/Merge/Publish path. `scout` runs only when the user supplies a topic
instead of URLs, and its output is a shortlist fed back into `ingest`.

## 3. Components

### Deterministic layer (`scripts/`)

| Module | Responsibility | Why code |
|---|---|---|
| `url-canonical.js` | Source identity | Two spellings of one URL is a data bug, not a judgment call |
| `hash-utils.js` | Change detection | A pure function; provable stability beats a model behaving the same way twice |
| `fetch-source.js` | Retrieval and normalization | HTML, JSON and markdown handling is mechanical |
| `state-store.js` | Source registry, run log | The record of what happened must not be a model's recollection |
| `validate-okf.js` | Schema and provenance enforcement | A format rule either holds or does not |
| `generate-index.js` | `index.md`, `log.md` | Derived data drifts the moment a human types it |
| `pipeline.js` | Stage sequencing, publish gate | Ordering and the fail-closed rule are control flow |

### Agent layer (`.claude/agents/`)

| Subagent | Tools | Why that grant |
|---|---|---|
| `scout` | WebSearch, WebFetch, Read | Discovery that could write would bypass Validate and Merge |
| `extractor` | Read, Grep | Extraction produces a proposal, not a document |
| `validator` | Read, Grep, Glob | Classification must not mutate what it classifies |
| `merger` | Read | Merge decisions are proposals; the Publisher executes them |
| `publisher` | Read, Write, Edit | The single write path, so the hooks only have one door to guard |

### Skill layer (`.claude/skills/`)

`okf-format` carries the schema and the split between OKF conformance and this
project's provenance extension. `dedup-merge` carries same-concept and conflict
rules. `citation-tracking` carries source tiers, confidence, and the source-key
rule. They are skills rather than prose in `CLAUDE.md` so that four subagents can
share one definition of the rules the validator enforces.

### Hook layer

`PreToolUse` validates a full-file `Write` and denies it before the tool lands the
file. `PostToolUse` handles what `PreToolUse` structurally cannot: `Edit` passes a
fragment, so the finished file is re-read after the write and reverted if invalid. Reverting means `git checkout` against
the file's last committed state where one exists; where none exists — a
brand-new, untracked file made invalid via `Edit` rather than `Write` — the
hook deletes it instead of leaving it on disk for a human to clean up. Together
they close every persistent write path into `knowledge/concepts/`: `Write` is
blocked before disk, while an invalid `Edit` is reverted for tracked files or
deleted for new untracked files before the hook completes. The guarantee is about
the final persisted state, not a claim that an Edit fragment can never transiently
touch disk.

## 4. State

`state/sources.json` is the knowledge state: one record per canonical URL with
content hash, type, status, and the documents it contributed to. Statuses are
`fetched`, `awaiting-agent`, `published`, `fetch-failed`.

`state/run-log.json` is the activity record: append-only, one entry per run,
written by `appendRunLog()` in `pipeline.js`.

Splitting them matters for the re-run guarantee. Knowledge state stays
byte-identical on a no-op run; the activity record is expected to grow.

Both files' load-mutate-save cycle runs inside a lock: `state-store.js` takes
an exclusive `mkdir` on `state/.lock` before reading either file and releases
it after writing, so two pipeline invocations racing each other can't each
read stale state and have the second write clobber the first's update. A lock
older than 10 seconds is treated as abandoned by a crashed process and broken
rather than hung on forever.

## 5. Tech choices

**Node.js and plain ESM, no framework.** The deterministic layer is under 800
lines. A framework would add more concepts than it removed.

**gray-matter, cheerio, turndown, node-fetch.** Frontmatter parsing, HTML
cleanup, markdown conversion, fetching. Nothing else is imported.

**No database.** The bundle is the product and it is files. Git already provides
history, diffs, and review, which is most of what a database would have been for.

**No embedding index.** Same-concept matching is the Validator's judgment at this
scale. Section 6 of `DESIGN.md` covers when that stops being true.

**Content hashing over ETags and Last-Modified.** Both are advisory and many
sources omit or lie about them. Hashing the normalized text is slower and correct.
