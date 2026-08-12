# Design Document

## 1. Problem framing

The goal of this project is not to build a scraper that runs once and stops. The system needs to continuously collect, update, and maintain a knowledge base.

There are two parts of the problem that turned out to be particularly difficult.

**Knowing what is actually new.**

Two sources can talk about Sponsored Products using completely different wording while making the same claim. Detecting that is not something simple string matching can solve. It requires some judgment about whether two statements are really talking about the same thing.

**Making a re-run a true no-op.**

When nothing has changed, the pipeline should not just produce "roughly the same output." It should write nothing. That needs to be something we can verify from the code rather than relying on a model remembering that it already processed a page.

## 2. The deterministic and fuzzy line

The rule I followed throughout the project was:

**If getting it wrong would be a bug, put it in code. If it requires judgment, let Claude handle it.**

For example, deciding whether the content at a URL has changed is not a judgment call. We can compare the actual content, hash it, and test the result. Making this deterministic is what makes the safe re-run guarantee something a reviewer can actually verify with a command such as `md5sum`.

On the other hand, deciding whether "SP" and "Sponsored Products" refer to the same concept is different. Similarly, deciding whether a claim from a third-party repository should take precedence over an official Amazon page does not have a simple algorithmic answer.

Applying this rule moved several responsibilities from Claude into code. Doing that also exposed a few bugs in my original implementation.

* **Source identity:** Initially, I used the raw URL as the source key. That meant `/en-us/x` and `/x` could become two separate records even though they pointed to the same content and had the same hash. The bundle would then count one page twice. URL canonicalisation is now done before anything else in the pipeline.

* **The index and run log:** Originally, the model generated both of these files and even added headers saying they were generated automatically. That is not very useful if the same model is responsible for recording what it did. They are now generated from frontmatter by `generate-index.js`, while the orchestrator handles the run log.

* **The publish gate:** Previously, a source could be marked as published simply because it had been fetched. Now the complete bundle is validated first. If even one document fails validation, nothing is marked as published. This is important because a partially published bundle can look complete on the next run.

* **The unchanged decision:** The decision is now based on both the source status and its hash. Previously, if a run stopped after fetching a source, that source could end up being treated as unchanged forever.

## 3. Where code and Claude meet

There are two hooks, and they solve different problems.

`PreToolUse` checks a document before it is written. One important detail here was understanding how Claude Code handles hook output.

The current Claude Code behavior reads `hookSpecificOutput.permissionDecision` from stdout. When a hook exits with code 2, the error message is read from stderr.

My first implementation printed the error to stdout and exited with code 2. The agent could therefore be blocked without actually seeing why it was blocked. That was a problem because `publisher.md` tells the agent to read the error and retry.

A validation mechanism that blocks the agent but does not explain the reason is basically a wall rather than a guardrail.

`PostToolUse` handles a different problem. `PreToolUse` cannot fully validate an `Edit` because an edit only provides a fragment of the final document. There is no complete document to validate yet.

The post-write hook therefore reads the finished file after the edit and reverts it if the resulting document is invalid.

My first version treated this as a known limitation. That was technically honest, but it still left a real hole in the system: an invalid document could be introduced through an `Edit` and remain there.

## 4. Safe re-run, concretely

The guarantee I wanted was simple:

> If the sources have not changed, the working tree should be byte-for-byte identical after a re-run, except for the append-only `state/run-log.json`.

Four things make that possible.

First, canonical URLs ensure that the same page is represented by only one source record.

Second, the content is whitespace-normalized before hashing, so harmless formatting or rendering differences do not appear as content changes.

Third, the unchanged path performs no writes. It does not even update something like `last_fetched`.

Finally, if fetching a published source fails, the pipeline does not update its state. A failed request is not proof that the source itself changed.

`RUN.md` demonstrates this using `md5sum` before and after a `recheck`. It also shows `git status`, where the only expected modification is the append-only run log.

The opposite case is tested as well. The stored hash is manually changed to simulate an upstream modification. That causes the affected source to report `CHANGED` and go through the processing stages again, while the other three sources continue to be skipped.

## 5. OKF conformance, and what belongs to this project

OKF v0.1 section 9 defines conformance using one required frontmatter field: a non-empty `type`.

The other fields described by the specification are optional, and consumers are expected to tolerate missing optional fields and broken links. `index.md` and `log.md` are also reserved filenames with defined formats.

My first implementation got this wrong. I created my own schema and called it OKF. The validator then enforced that custom schema.

There were several problems with that approach:

* Documents did not contain the required `type`.
* The reserved files were named `_index.md` and `_log.md`.
* `okf_version` was repeated inside every concept instead of being stored in the root index, as described in section 11.

The validator now clearly separates the two layers.

**Layer 1 is actual OKF conformance.**

**Layer 2 contains project-specific provenance fields**, such as `sources`, `confidence`, source keys, and citation tags.

The OKF specification allows producers to define their own additional keys, so this extension is valid. The mistake was presenting those project-specific fields as if they were part of the OKF specification itself.

## 6. What I would improve

There are still several areas I would improve if I continued working on the project.

* **Embedding pre-filter for same-concept matching:** The Validator currently reads `index.md` and uses Claude to make the judgment. That approach will become expensive once there are a few hundred concepts. A better approach would be to add a cheap similarity filter in code first. That would narrow down the possible matches and let Claude make the final decision only on the smaller set of candidates.

* **Fact-level change detection:** Source identity and state still work at the source level, but when a source changes, the pipeline now produces a small changed-line window. The agent receives that delta first and can use the cached full source for additional context. This avoids making the entire unchanged page the main extraction input. A proper fact-level diff would make review even faster.

* **Confidence decay:** A fact that has not been checked for six months should probably not continue to appear as `high` confidence indefinitely. The confidence system should take the age of the information into account.

* **JavaScript-rendered pages:** `fetch-source.js` currently handles HTML, JSON, and Markdown. Pages that require browser rendering still need to be handled manually through the Playwright MCP.

* **More sources, especially official sources:** This has already improved somewhat. The bundle now uses ten sources across four source types, including Amazon's own product page and three repositories under the `amzn` GitHub organization.

Interestingly, this also disproved one of my earlier assumptions.

I expected an official source to settle the disagreement between S2 and S3 in `api-authentication.md`. Instead, the official sources supported S2's direct-OAuth model without actually contradicting S3.

The automated Merger therefore correctly kept the disagreement instead of forcing a decision that the evidence did not support. S2 and S3 are describing two different integration models rather than disagreeing about the same fact.

That led to a more useful rule:

**An official source should only override an unofficial source when there is a genuine conflict about the same fact.**

The second live session in `RUN.md` also introduced a fourth source type, `blog`, and exposed a different failure case. One page contained no checkable facts at all. Instead of filling the knowledge base with paraphrased marketing text, the Extractor discarded it.

That is the same principle working in the opposite direction: don't invent useful-looking information when the source does not actually provide checkable facts.

## 7. What broke during a real automated run

Most of the system was originally tested by manually running the four fuzzy stages inside a Claude Code session and then finishing with `pipeline.js publish`. That was the documented fallback when the CLI runner was not available.

The real test came when I tried to make `pipeline.js ingest` run all four stages automatically.

That uncovered five bugs that were not visible during manual testing.

### 1. `spawnSync("claude", ...)` needs `shell: true` on Windows

Without `shell: true`, Node could not resolve the npm-installed `claude.cmd` shim.

This was confusing because the exact same command worked from an interactive shell.

As a result, the orchestrator silently fell back to `--runner=manual`. This meant the code for running the complete pipeline existed, but the orchestrator could not actually find the Claude executable.

The fix was to enable `shell: true` on Windows.

### 2. `--agents extractor` is not the same as `--agent extractor`

This was another CLI issue.

`--agents` expects a JSON object describing new inline agents. Passing the bare string `extractor` is therefore invalid.

In my case, that malformed argument caused a runaway chain of `claude` and `node` processes, more than 30 levels deep. Those processes eventually started writing concurrently to `state/sources.json` and `knowledge/log.md`.

The issue was caught by looking at the process tree rather than by the automated tests.

The fix was to use the singular `--agent extractor` flag.

I also tested the spawned session with `--agent extractor` and asked it to list its tools. This confirmed that Claude Code actually limits the spawned agent to the tools declared in its `.md` file.

That makes the claim that four of the five subagents have no write tool an actual enforced property of the runner rather than just a comment in a frontmatter file.

### 3. A one-shot `-p` session can ask a question instead of doing the work

A headless one-shot Claude session can sometimes decide that it needs clarification instead of executing the task.

That becomes especially problematic here because the output of one stage becomes the input to the next stage.

If Discover does not produce the expected answer, Extract has bad input. That then affects Validate and Merge.

I changed the prompts to explicitly say that there is no human available to answer questions and that the agent should perform the task directly. This reduced the problem, but did not completely eliminate it.

On one run, every stage still asked a question. On another, only the Publisher stopped and recognized that its input was unusable. It then read the actual cached source itself and completed the job.

So this is not completely solved.

The important safety mechanism is underneath the agents.

`pipeline.js` compares the actual concept files before and after the stage sequence. It does not simply trust the status reported by the agents.

So if a session responds with a menu instead of actually doing the work, the pipeline reports:

`0 documents changed`

instead of falsely reporting success.

This means a confused Claude session degrades into a safe no-op rather than corrupting the knowledge base or marking a source as published without actually processing it.

The honest status is therefore:

**The orchestration and fail-safe behavior are solid, but the reliability of an individual headless Claude call is not completely solved yet.**

The `state/stage-transcripts/` files generated during a run are useful here because they make these failures visible instead of hiding them behind a successful exit code.

### 4. The Windows `import.meta.url` check was broken

The original check was:

`file://${process.argv[1]}`

That does not work correctly with Windows paths such as `C:\...`.

Because of that, running:

`node scripts/validate-okf.js --bundle`

could silently validate zero files and still exit with code 0.

The existing tests did not catch this because they imported `validateOkfDocument` directly as a function. None of them actually spawned the CLI the way a reviewer would.

The fix was to use `pathToFileURL`.

I also added a test that launches the CLI itself, so this particular regression should now be caught.

### 5. The Publisher's `Write` permission was too broad

The Publisher was allowed to write files outside the directory it actually needed.

That meant it could potentially modify:

* `state/run-log.json`
* `knowledge/log.md`

The reasoning was understandable: those files needed to be updated. But the Publisher should not be responsible for updating them.

The intended workflow is for `pipeline.js publish` to close the loop.

The problem became more obvious when the orchestrator itself spawned the Publisher. From inside a single `-p` session, the Publisher had no way to know that the orchestrator would handle those files later.

The fix was to add deny rules for:

`Edit(./state/**)`

and

`Edit(./knowledge/{index,log}.md)`

in `.claude/settings.json`.

Claude Code treats the `Edit(path)` restriction as applying to both Edit and Write for that path. I verified this by testing the exact write operation that had previously been possible.

## 8. What I learned from actually running the system

None of the issues above were obvious just from reading the code or prompts.

They appeared when the system was actually executed.

That was probably the biggest lesson from the project: **a clean exit code is not the same thing as successful work.**

The same lesson came up earlier with the hand-written stages, and it showed up again at the orchestration level.

The system needs to verify what actually changed instead of trusting what an agent says it changed.

## 9. How I used Claude Code

I split the implementation into roughly the same stages as the problem itself:

1. Architecture
2. Deterministic scripts
3. Subagent and skill prompts
4. Hooks
5. End-to-end testing

I checked each part before moving on to the next one.

In practice, the checking was more important than the generation.

For example, the `scout` subagent initially had a malformed frontmatter ending. It used a row of dashes instead of the correct `---`, so its YAML could not be parsed and the agent was not loaded correctly.

The symptom was that Discover never actually ran.

The problem only became obvious when I parsed all five agent files with `gray-matter` in a loop.

I found another problem with the run log. It looked like real pipeline output, but it was actually just manually written prose. I found this by searching for calls to `appendRunLog` and discovering that there was only the function definition and no actual call.

There were also two files in `knowledge/concepts/` that were really test stubs. One of them contained a fact literally saying `Test fact`.

They passed validation because the validator accepted any string as a source label.

These examples all point to the same lesson:

**The important failures were usually not inside the code itself. They were in the gap between what the documentation claimed the system did and what the actual files and scripts proved it did.**

That is why the final checks focused on the artifacts themselves rather than trusting the documentation.

## 10. Final provenance hardening

The manual close-out path is intentionally more restricted than the automated path.

`pipeline.js publish` now accepts exactly one source URL and an explicit `--documents=` list.

It also rejects missing document names and path traversal attempts.

This prevents someone running a manual close-out from accidentally marking every concept in the knowledge base as having been contributed by a single source.

There is also a reviewer-facing `verify:live` command.

It fails closed unless the checked-in run log contains a genuine `runner=claude` Discover run with Scout candidates and processed sources.

In other words, it does not manufacture evidence just to make the verification pass.

## 11. Final hardening

The orchestrator now treats Discover as a proper first-class pipeline command.

Scout output is parsed deterministically, and only URLs that match the required typed shortlist format are accepted for ingestion.

A process-level pipeline mutex prevents two full mutating runs from modifying concept files at the same time.

The state store also keeps its existing JSON read-modify-write lock.

Finally, each source records its own concept snapshot before and after processing. This means `contributed_documents` now contains the documents actually changed by that particular source rather than simply listing everything changed during the overall pipeline run.

That makes the provenance much more accurate and gives the system a clearer answer to a basic question:

**Which source actually caused this concept to change?**
