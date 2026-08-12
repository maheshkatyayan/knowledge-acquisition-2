# RUN.md — Real End-to-End Run

## Current submission status

The current project has **50 deterministic tests**. Some of the older run records below show lower numbers because those runs happened earlier while the project was still being developed.

Before submitting, I would run `npm test` again and use that result as the final test count.

There is also a reviewer-facing `npm run verify:live` command. It is intentionally strict: it will only pass if the run log contains a real Claude-driven Discover run with Scout candidates and processed sources.

The manual publish command has also been tightened. It now requires one source URL and an explicit `--documents=` list, so a single source cannot accidentally be credited with the entire knowledge base.

## 1. Setup and initial tests

The main end-to-end testing was done on Windows using Node `v22.22.2` and Claude CLI `v2.1.226`.

The important part here is that `node scripts/pipeline.js ingest` actually starts the Claude stages itself. I was not manually copying each prompt into Claude.

At this point, the project had six sources:

| Key | Type                          | Official |
| --- | ----------------------------- | -------- |
| S1  | Amazon official documentation | Yes      |
| S2  | GitHub repository             | No       |
| S3  | GitHub repository             | No       |
| S4  | PyPI listing                  | No       |
| S5  | Amazon `amzn` repository      | Yes      |
| S6  | Amazon `amzn` repository      | Yes      |

S1 through S4 were already in the knowledge base.

I added S5 and S6 specifically to see what would happen when an official Amazon source was introduced into an existing disagreement.

The initial test run passed:

```text
37 tests, 37 passed, 0 failed
```

The tests covered things like URL canonicalisation, source fetching, hashing, OKF validation, hooks, state management, CLI entry points, and bundle validation.

One useful test was the CLI validation test. Instead of simply importing the validation function, it actually runs `validate-okf.js` as a command. This matters because the Windows-specific bug would not have been caught otherwise.

## 2. Ingesting a new official source

The next test was a real ingestion through the orchestrator.

The source was Amazon's `ads-advanced-tools-docs` repository. It contains Postman collection documentation for Amazon Ads APIs and also confirmed some region-related information that was already present in the knowledge base.

I ran:

```text
node scripts/pipeline.js ingest https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md --type=repo
```

The pipeline reported:

```text
Pipeline run: 1 source(s), runner=claude

NEW: first time seen

stage Extract -> extractor
stage Validate -> validator
stage Merge -> merger
stage Publish -> publisher
```

The important result was:

```text
documents changed 3
- amazon-ads-api.md
- api-authentication.md
- postman-collections.md
```

The bundle then passed validation and `index.md` was regenerated.

This was the first important proof that the complete pipeline was actually working through the orchestrator. Extract, Validate, Merge, and Publish were all started automatically in the correct order.

The exact prompts and outputs from the stages are stored in `state/stage-transcripts/`. I kept those transcripts because they show what the agents actually did, including the runs where a one-shot Claude session asked a clarification question instead of immediately performing the task.

## 3. What happened when an official source disagreed with an existing source

Before this run, `api-authentication.md` already contained a disagreement.

S2 described an Amazon Ads MCP integration using direct OAuth credentials such as:

* client ID
* client secret
* refresh token

S3 described a different integration using a bearer token supplied by another service.

I initially expected an official Amazon source to tell us which one was correct.

It didn't.

And that was actually the correct result.

The new official source added information about the Postman collections, including different account-context headers and the OAuth configuration used by the collections.

It also confirmed the use of credentials such as `client_secret`, `access_token`, and `refresh_token`.

But it did not contradict S3.

The reason is that S2 and S3 are describing different integration architectures. They are not necessarily making two conflicting claims about the same setup.

So the Merger did not try to force a resolution.

Instead, it:

1. Added the new facts from the official source.
2. Kept the existing disagreement.
3. Added the appropriate source and confidence information.
4. Left the original disagreement visible in `api-authentication.md`.

This was important because it showed that the conflict-resolution logic is not simply:

**official source = automatically correct**

It first needs to determine whether the sources are actually talking about the same fact.

## 4. Checking the safe re-run behavior

After the new source had been processed, I tested the most important property of the pipeline: running it again without any source changes should not modify the knowledge base.

Before the re-run, I recorded the hashes of:

```text
state/sources.json
knowledge/index.md
```

Then I ran:

```text
node scripts/pipeline.js recheck
```

All six sources were skipped:

```text
SKIP: content unchanged and already published, no stages run
```

The final summary was:

```text
checked 6
skipped unchanged 6
processed 0
documents changed 0
```

The hashes after the run were exactly the same as before.

So the result was genuinely byte-identical.

No Extract stage ran.

No Validate stage ran.

No Merge stage ran.

No Publish stage ran.

That is stronger than simply saying "the output looked the same." The actual tracked files remained unchanged.

## 5. Testing real change detection

I also wanted to test the opposite case.

Instead of changing the source itself, I manually changed the stored hash for S6 to a fake value. This simulates what the pipeline would see if the upstream source had changed.

Then I ran:

```text
node scripts/pipeline.js recheck --runner=manual
```

Five sources were skipped as expected.

S6 was the only one that reported:

```text
CHANGED: content differs from stored hash
```

It then entered the Extract stage.

So the pipeline correctly identified the one source whose stored state no longer matched its current content.

After running the real Claude runner again against the unchanged source, the original hash was restored and the source was processed without producing any document changes.

This confirmed that the change detection is based on the actual stored content hash rather than simply remembering that a source was processed before.

## 6. Bundle validation

I then ran:

```text
node scripts/validate-okf.js --bundle
```

The validator checked the entire knowledge base.

The result was:

```text
18 checked, 18 passed, 0 failed, 0 warnings
```

This also caught an important Windows issue that had existed earlier.

Previously, the command could exit successfully even though it had actually validated zero files. The problem was caused by manually constructing a `file://` URL from a Windows path.

The fix was to use `pathToFileURL`.

I also added a test that actually launches the CLI command, so a similar problem should not be able to hide behind a successful exit code again.

## 7. What a reviewer should verify

A reviewer should be able to check the important parts without trusting the documentation alone.

### Tests

```text
npm test
```

The test suite should pass without requiring network access.

### Bundle validation

```text
node scripts/validate-okf.js --bundle
```

This should validate all concept documents and the reserved files without warnings.

### Safe re-run

Run:

```text
node scripts/pipeline.js recheck
```

twice.

The second run should not change the source state or knowledge index. Only the append-only run log should be updated.

### Conflict handling

Open:

```text
knowledge/concepts/api-authentication.md
```

The existing disagreement should still be there, along with the official source information that was added later.

The important thing is that the system did not invent a resolution just because one of the sources was official.

### Run log ownership

Running:

```text
grep -rn "appendRunLog" scripts/
```

should show that `pipeline.js` is responsible for writing the run log.

The Claude agents should not be writing `state/run-log.json` or the generated index/log files directly.

### Stage transcripts

The directory:

```text
state/stage-transcripts/
```

contains the actual prompts and outputs from the agent stages.

This makes it possible to inspect both successful and unsuccessful runs rather than relying only on the final status.

## 8. Second hardening session

On August 12, I ran another session focused on tightening the write protection and then testing the pipeline with four more live sources.

Two important fixes were made before adding the new sources.

### Post-write hook

The post-write validation hook had a small gap.

If an invalid file was newly created and had never been tracked by Git, there was nothing for `git checkout` to restore. The invalid file could therefore remain on disk.

The hook now deletes the file itself when there is no tracked version to restore.

That makes the original promise stronger: an invalid document should not remain inside `knowledge/concepts/`, whether it was an existing tracked file or a brand-new file.

### State locking

I also added a directory-based lock at:

```text
state/.lock
```

The lock surrounds the load-modify-save operation in the state store.

This prevents two pipeline runs from reading the same old state at the same time and accidentally overwriting each other's changes.

Five additional tests were added for these changes.

The historical run recorded:

```text
42 tests, 42 passed, 0 failed
```

The current project has since grown beyond that count, which is why the submission verification section uses the current test count rather than this historical number.

## 9. Testing more live sources

The next test used a Helium 10 blog page:

```text
https://www.helium10.com/blog/amazon-ppc-academy/
```

The page was fetched successfully.

However, when I checked it against the Extractor's rule, it turned out to be a course landing page rather than a useful factual source.

Most of the page was marketing and calls to action rather than claims that could be independently checked.

So the Extractor produced zero usable facts.

Nothing was merged into the knowledge base.

Nothing new was published from that source.

This was actually a good result.

The pipeline did not try to fill the knowledge base with paraphrased marketing content just because the page had been successfully fetched.

The source was still recorded as processed, but with an empty `contributed_documents` list.

That distinction is important:

**Published means the source went through the pipeline. It does not necessarily mean the source added a new document.**

## 10. Three more official sources

I then tested three Amazon repositories under the `amzn` organization.

They were related to:

* Amazon Ads Events API
* OAuth authentication
* timestamp formatting

These sources contained actual technical information that could be extracted.

The extraction produced eleven checkable facts.

The Validator classified ten as new information.

The remaining fact, related to the OAuth token endpoint and token caching, belonged in the existing `api-authentication.md` document because it extended the existing OAuth information rather than representing a completely separate concept.

The Merge stage therefore:

* created one new concept document from the ten new facts
* added the eleventh fact to `api-authentication.md`

The resulting documents passed validation on the first attempt.

The final bundle validation reported:

```text
19 checked, 19 passed, 0 failed, 0 warnings
```

The new concept was:

```text
knowledge/concepts/amazon-ads-events-api.md
```

It was based entirely on official Amazon sources and was cross-linked with `api-authentication.md`.

## 11. Final no-op test with ten sources

After all these additions, the knowledge base had grown to ten sources.

I recorded the hashes of:

```text
state/sources.json
knowledge/index.md
```

Then I ran:

```text
node scripts/pipeline.js recheck
```

All ten sources were skipped:

```text
checked 10
skipped unchanged 10
processed 0
documents changed 0
```

The bundle still passed validation.

The hashes before and after the run were identical.

So even after adding the extra sources and the new write-locking logic, the safe re-run property still held.

## Final result

At the end of these runs, the important parts of the system had been tested against actual source data rather than only fixtures.

The pipeline can now:

* discover and ingest real sources
* canonicalise source URLs
* detect unchanged content using hashes
* skip unchanged sources without running the fuzzy stages
* extract facts from live sources
* reject sources that contain no useful checkable facts
* distinguish new concepts from updates to existing concepts
* preserve disagreements when the evidence does not justify resolving them
* prefer official evidence when it actually addresses the same fact
* validate the resulting knowledge bundle
* protect generated files from direct agent writes
* prevent concurrent state updates from overwriting each other
* keep stage transcripts for debugging
* prove that an unchanged re-run produces no document changes

The biggest takeaway from the testing was that the system became much more trustworthy once I stopped treating a successful command or agent response as proof that the job was completed.

The pipeline now checks the actual files and state after the agents run.

That is what makes the final result something that can be verified rather than something we simply have to trust.
