# Design Document

## 1. Problem framing

The brief asks for a system that continuously acquires and maintains knowledge,
not a scraper that runs once. Two properties make that hard, and every decision
below follows from them.

**Knowing what is genuinely new.** A second source describing Sponsored Products
mostly restates the first. Detecting that is not string matching; it is a
judgment about whether two differently worded sentences assert the same claim.

**Making a re-run a no-op.** Not "roughly the same output", but nothing written.
That has to be provable by inspection, which means the decision to skip has to be
made by code from a stored hash, not by a model recalling that it saw the page.

## 2. The deterministic and fuzzy line

The rule I used: **if getting it wrong is a bug, it is code; if getting it wrong
is a judgment call, it is Claude.**

Whether a URL's content changed is not a judgment call. It is a pure function of
the bytes, it is testable, and making it deterministic is what turns "safe to
re-run" from a promise into something a reviewer can check with `md5sum`.
Whether "SP" and "Sponsored Products" are the same concept, or whether a
third-party repository's claim should yield to an official page, has no clean
algorithmic answer.

Applying the rule moved four things into code that were judgment calls in my
first pass, and each one was hiding a bug:

- **Source identity.** I was keying state on the raw URL. `/en-us/x` and `/x`
  produced two records with the same hash, so the bundle was double-counting one
  page as two sources. Canonicalisation is now the first thing the pipeline does.
- **The index and the log.** Both were written by the model and both carried a
  header claiming they were generated. They are now derived from frontmatter by
  `generate-index.js`, and the run log is appended by the orchestrator. A record
  of what happened is worth nothing if the thing being recorded also wrote it.
- **The publish gate.** Sources used to be marked published as a side effect of
  fetching. Now the whole bundle is validated first, and if any document fails,
  nothing is marked. Failing closed matters more than failing loudly here,
  because a half-published bundle looks finished on the next run.
- **The "unchanged" decision.** It now depends on status as well as hash. A run
  that died after fetching used to leave a source that would be skipped forever.

## 3. Where code and Claude meet

Two hooks, and they exist for different reasons.

`PreToolUse` catches a malformed document before it lands. The subtlety is the
output contract: current Claude Code reads `hookSpecificOutput.permissionDecision`
from stdout, and on a bare exit code 2 it reads **stderr**. My first version wrote
the reason to stdout and exited 2, which meant the agent could be blocked without
being told why, and `publisher.md` step 6 tells it to read the error and retry.
An enforcement mechanism the agent cannot learn from is a wall, not a guardrail.

`PostToolUse` exists because `PreToolUse` structurally cannot validate an `Edit`.
An edit passes a fragment, so there is nothing to check until the write lands.
The post-write hook re-reads the finished file and reverts it if invalid. My first
version documented this gap as a known limitation, which was honest but left a
real hole: any document could be made invalid through `Edit` and stay that way.

## 4. Safe-rerun, concretely

The guarantee is: over unchanged sources, the working tree is byte-identical
afterwards apart from `state/run-log.json`.

Four mechanisms hold it up. Canonical URLs mean one page is one record.
Whitespace-normalized hashing means re-rendering is not a change. The unchanged
path performs no writes at all, not even a `last_fetched` bump. And a fetch
failure against a published source updates nothing, because failing to reach a
page is not evidence that it changed.

`RUN.md` shows this as `md5sum` before and after a `recheck`, plus a `git status`
with only the append-only log modified. It also shows the opposite case: with a
stored hash altered to simulate an upstream edit, that one source reports CHANGED
and re-enters the stages while the other three still skip.

## 5. OKF conformance, and what is ours

OKF v0.1 section 9 defines conformance with one frontmatter rule: a non-empty
`type`. Everything else the spec calls recommended, and consumers are required to
tolerate missing optional fields and broken links. `index.md` and `log.md` are
reserved filenames with defined formats.

My first pass invented a schema, called it OKF, and shipped a validator that
enforced the invention. No document had a `type`, the reserved files were named
`_index.md` and `_log.md`, and `okf_version` was repeated in every concept
instead of sitting in the root index where section 11 puts it.

The validator now has two layers and says which is which. Layer 1 is the spec.
Layer 2 is this project's provenance extension: `sources`, `confidence`, source
keys, citation tags. The spec explicitly permits producer-defined keys, so the
extension is legitimate, but calling it OKF without that distinction was not.

## 6. What I would improve

- **Embedding pre-filter for same-concept matching.** The Validator reads
  `index.md` and applies judgment. At a few hundred concepts that will not hold.
  The fix is a cheap similarity pre-filter in code that narrows candidates before
  Claude decides, keeping the judgment and lowering its cost.
- **Fact-level change detection.** Change detection remains per source for identity and
  state, but updates now produce a small changed-line window. The agent receives
  that delta first, with the cached full source available only for local context.
  This avoids re-reading the whole unchanged page as the primary extraction input.
  A fact-level diff would make review dramatically faster.
- **Confidence decay.** A `last_checked` date from six months ago should visibly
  downgrade a fact rather than sitting at `high` forever.
- **JS-rendered pages.** `fetch-source.js` handles HTML, JSON, and markdown. Pages
  that need a browser have to be routed through the Playwright MCP by hand.
- **More sources, especially official ones.** Done, partially: the bundle now
  draws on ten sources across four types, three of them Amazon's own (the
  product page and three repositories under the `amzn` GitHub org). That
  disproved my own assumption above. I expected an official source to settle
  the S2/S3 disagreement in `api-authentication.md`; instead, the official
  sources corroborated S2's direct-OAuth model without contradicting S3, and
  the automated Merger correctly left the disagreement recorded rather than
  forcing a resolution the evidence didn't support — S2 and S3 document two
  different integration models, not one contested fact. The general case this
  points to: official-beats-unofficial only fires when a genuine same-fact
  conflict exists, and a merge step that respects that distinction is doing
  its job even when it changes nothing. A second live session (RUN.md §8)
  added a fourth source type, `blog`, and it surfaced the opposite failure
  mode from a same-fact conflict: a page with no checkable facts at all. The
  Extractor discarding it outright, rather than padding a document with
  paraphrased marketing copy, is the same discipline paying off from the other
  direction.

## 7. What broke on a real automated run, and what that meant

Everything above was written and checked with the four fuzzy stages run by
hand inside a Claude Code session, then closed out with `pipeline.js publish`
— the documented fallback for when the CLI runner isn't available. Getting
`pipeline.js ingest` to actually spawn the four stages itself, unattended,
surfaced five bugs that hand-running never would have:

1. **`spawnSync("claude", ...)` needs `shell: true` on Windows.** Without it,
   Node can't resolve the npm-installed `claude.cmd` shim even though the same
   command works in an interactive shell, so the orchestrator silently fell
   back to `--runner=manual` — the exact "no code runs the five stages as one
   pipeline" failure mode, except the code to do it was already there and just
   couldn't find the binary.
2. **`--agents extractor` is not `--agent extractor`.** `--agents` takes a
   JSON object defining new inline agents; a bare string isn't valid JSON, and
   the CLI's handling of that malformed input somehow triggered a runaway
   chain of re-spawned `claude`/`node` processes over 30 deep, which then hit
   `state/sources.json` and `knowledge/log.md` with concurrent, unordered
   writes. First run at these fixes; caught by the process tree, not by any
   test. Fixed by using the singular, correctly-typed flag, and by verifying
   with `--agent extractor` + "list your tools" that the CLI actually
   restricts a spawned session to the tools its `.md` file declares — it does,
   which is what makes "four of five subagents hold no write tool" a real
   guarantee for this runner and not just a comment in a frontmatter block
   nobody enforces.
3. **A one-shot `-p` session sometimes defaults to asking a clarifying
   question instead of doing the work**, and because each stage's output
   becomes the next stage's input, that non-answer cascades through Extract,
   Validate and Merge. Making the prompt explicit ("no human is present to
   answer, do not ask") reduced this but did not eliminate it — on one run
   every stage still asked, on another the Publisher alone recognised the
   input was unusable, went and read the real cached source itself, and did
   the full job correctly anyway. This is not fully solved. What holds the
   line is the layer below it: `pipeline.js` diffs the actual concept files
   before and after the stage sequence, not the stages' self-reported status,
   so a session that answers with a menu instead of acting produces a
   truthful "0 documents changed" rather than a false claim of success. A
   confused run degrades to a safe no-op; it does not corrupt the bundle or
   silently mark a source published without real work behind it. The honest
   status here is: the orchestration and the fail-safe are solid, the
   per-stage reliability of a single headless call is not yet, and the
   `state/stage-transcripts/` this run produces is what makes that visible
   instead of hidden behind a green exit code.
4. **The Windows `import.meta.url === \`file://${process.argv[1]}\`` guard
   never matches.** `file://` plus a Windows path (`C:\...`) is not a valid
   URL, so `node scripts/validate-okf.js --bundle` — the exact command this
   README tells a reviewer to run — silently validated zero files and exited
   0. `npm test` never caught it because every test imports
   `validateOkfDocument` as a function; none of them spawned the script the
   way a reviewer actually would. Fixed with `pathToFileURL`, and a new test
   spawns the CLI for real so this can't regress silently again.
5. **The Publisher's `Write` grant isn't scoped to `knowledge/concepts/`.**
   Nothing stopped it from writing `state/run-log.json` or `knowledge/log.md`
   directly when it reasoned, correctly, that those files needed updating but
   incorrectly, that it should be the one to update them — CLAUDE.md's
   "if the agent stages ran inside a Claude Code session, close the loop
   with `pipeline.js publish`" guidance doesn't apply when the orchestrator
   is the one that spawned it, but the Publisher has no way to know that from
   inside a single `-p` call. Fixed with `Edit(./state/**)` and
   `Edit(./knowledge/{index,log}.md)` deny rules in `.claude/settings.json` —
   Claude Code treats `Edit(path)` as covering both the Edit and Write tools
   for that path, confirmed by testing the exact write it had just made.

None of these were visible from reading the code or the prompts. They were
only visible from running the thing and treating a clean exit code as a claim
to verify, not a result to trust — the same lesson section 8 draws from the
hand-authored stages, applied one level up, to the orchestrator that was
supposed to remove the hand from the loop entirely.

## 8. How I used Claude Code

I split the work the way the brief splits the problem: architecture, then the
deterministic scripts, then the subagent and skill prompts, then the hooks and an
end-to-end run. Each piece was checked before the next was started.

The checking mattered more than the generating. Three examples. The `scout`
subagent closed its frontmatter with a row of dashes instead of `---`, so YAML
never parsed and the agent silently did not load; the symptom was that Discover
was never exercised and the cause was invisible until I parsed all five agent
files with `gray-matter` in a loop. The run log looked like pipeline output and
was actually prose, which I found by grepping for calls to `appendRunLog` and
getting only the definition. And two files in `knowledge/concepts/` were test
stubs with a fact reading "Test fact"; they passed the validator because the
validator accepted any string as a source label.

The general lesson: the failures were not in the code Claude Code wrote, which was
mostly fine. They were in the seams, where a document claimed something the code
did not do. Those only surface if you check the claim against the artifact rather
than reading the document and believing it.


## Final provenance hardening

The interactive/manual close-out path is deliberately narrower than the automated path.
`pipeline.js publish` now accepts exactly one source URL plus an explicit `--documents=` list
and refuses missing or path-traversing document names. This prevents a human-operated
close-out from marking every concept in the bundle as contributed by one source.
A reviewer-facing `verify:live` command also fails closed unless the checked-in run log
contains a real `runner=claude` Discover run with Scout candidates and processed sources;
it never manufactures evidence.

## Final hardening

The orchestrator now exposes Discover as a first-class command. Scout output is parsed deterministically and only typed URLs in the strict shortlist format are admitted to ingestion. A process-level pipeline mutex prevents two full mutating runs from racing concept writes, while the state store retains its JSON read-modify-write lock. Each source captures its own concept snapshot before and after processing, so `contributed_documents` records the documents changed by that source rather than a global run diff.
