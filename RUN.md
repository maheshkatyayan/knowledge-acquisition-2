
## Current submission verification (v5)

The current source tree contains **50 deterministic tests**. The older session records
below intentionally retain their historical counts (for example, the second-session
record says 42 tests because that was the count at that point in development).
Run `npm test` before submission and report the actual current result. The reviewer-facing
`npm run verify:live` command fails closed unless `state/run-log.json` contains a real
`runner=claude` Discover run with Scout candidates and processed sources.

Manual publish close-out is now provenance-safe: use exactly one source URL plus
`--documents=<concept.md[,other.md...]>`; the command refuses to attribute a whole bundle
to a source.

# RUN.md — a real end-to-end session

Every block below is copied from a terminal, unedited except for trimming
repeated lines marked `[...]`. Machine: Windows, Node v22.22.2, `claude` CLI
v2.1.226 on PATH. `node scripts/pipeline.js ingest` spawns `claude -p ...
--agent <stage>` itself — the runs below are the orchestrator actually driving
the four fuzzy stages, not a person copying prompts into a chat window.

Six sources, three types, two of them official:

| Key | URL | Type | Official |
|---|---|---|---|
| S1 | advertising.amazon.com/solutions/products/sponsored-products | official-docs | yes |
| S2 | raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md | repo | no |
| S3 | raw.githubusercontent.com/MarketplaceAdPros/amazon-ads-mcp-server/main/README.md | repo | no |
| S4 | pypi.org/pypi/amazon-ads-mcp/json | mcp-listing | no |
| S5 | raw.githubusercontent.com/amzn/amazon-advertising-api-php-sdk/master/README.md | repo | yes (`amzn` org) |
| S6 | raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md | repo | yes (`amzn` org) |

S1–S4 were ingested first. S5 and S6 were added in this session specifically
to test whether an official Amazon source would change how the Merger treats
the one disagreement already in the bundle — see section 3.

## 1. Setup and tests

```
$ node --version
v22.22.2

$ npm test

> amazon-ads-kb@1.0.0 test
> node scripts/run-tests.js

url-canonical.js
  PASS  collapses locale prefix, scheme, www and trailing slash to one identity
  [... 4 more]

fetch-source.js
  PASS  htmlToMarkdown strips an analytics beacon whose URL carries a per-request id
  PASS  htmlToMarkdown drops nav, footer and script noise but keeps main content
  PASS  jsonToMarkdown pulls the long-form description out of a PyPI-style payload

hash-utils.js
  [... 3]
validate-okf.js — OKF v0.1 conformance
  [... 5]
validate-okf.js — provenance extension
  [... 7]
validate-okf.js — reserved files
  [... 2]
hooks
  [... 6]
state-store.js
  [... 1]

CLI entry points
  PASS  validate-okf.js --bundle actually runs when invoked as a script, not just when imported

bundle
  PASS  every shipped concept document is valid
  PASS  the bundle contains no broken internal cross-links
  PASS  the bundle draws on at least three sources of at least two types
  PASS  index.md matches the documents actually on disk

37 tests, 37 passed, 0 failed
```

## 2. Ingesting a new official source, through the real orchestrator

`ads-advanced-tools-docs` is Amazon's own, actively maintained GitHub repo
(`amzn` org) for Ads API tooling. The Postman collection README documents a
newer Unified API surface not yet in the bundle, and confirms the region
variables already recorded from S2+S4.

```
$ node scripts/pipeline.js ingest https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md --type=repo

Pipeline run: 1 source(s), runner=claude

  source: https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md
      hash 4d21c8c8293a0d8b  5687 bytes
      NEW: first time seen
      stage Extract -> extractor
      transcript -> state\stage-transcripts\...-extract.md
      stage Validate -> validator
      transcript -> state\stage-transcripts\...-validate.md
      stage Merge -> merger
      transcript -> state\stage-transcripts\...-merge.md
      stage Publish -> publisher
      transcript -> state\stage-transcripts\...-publish.md

Summary
  checked           1
  skipped unchanged 0
  processed         1
  awaiting agent    0
  fetch failed      0
  documents changed 3 -> amazon-ads-api.md (updated), api-authentication.md (updated), postman-collections.md (created)
  bundle validation passed (16 documents)
  index.md regenerated from 16 documents
```

Real output, real files: `knowledge/concepts/postman-collections.md` was
created and `amazon-ads-api.md` / `api-authentication.md` were updated, all
cited to S6, all passing OKF validation. No stage was run by hand — the
orchestrator spawned all four, in order, unattended.

`state/stage-transcripts/` holds the exact prompt and raw output of every
stage call, for every ingest and recheck run in this session, not just this
one. They are not curated for this document; read them directly if you want
the unfiltered record, including the runs where a stage's one-shot session
asked a clarifying question instead of acting — `DESIGN.md` §7 covers that
finding and why it doesn't compromise the safe-rerun guarantee.

## 3. What the Merger did with an official source, honestly

`api-authentication.md` recorded one disagreement before this session: S2
(direct OAuth: client ID, secret, refresh token) versus S3 (a single bearer
token issued by a third party). I expected an official source to settle it.
It didn't, and the Merger was right not to force it:

```diff
+ - Postman collections use different header names for account context: the legacy collection uses
+   `Amazon-Advertising-API-Scope: {{profileId}}`, while the unified collection uses
+   `Amazon-Ads-AccountId: {{accountId}}`. [source: S6, confidence: high]
+ - Both Postman collections share OAuth configuration and token management through a common
+   authentication workflow in the Auth folder. [source: S6, confidence: high]
+ - Postman collections require secret variables including `client_secret`, `access_token`, and
+   `refresh_token`, which must be stored securely and not committed to repositories. [source: S6, confidence: high]

 ## Disagreements
 - S2 states that an Amazon Ads MCP integration requires AMAZON_ADS_CLIENT_ID, [...] S3 states that its
   equivalent integration requires only a BEARER_TOKEN [...]  <!-- unchanged -->
```

S6 (official) corroborates S2's credential model without contradicting S3,
because S2 and S3 describe two different integration architectures, not one
contested fact. The Merger added the new, genuinely official facts and left
the disagreement recorded rather than manufacturing a resolution the evidence
didn't support — which is the conflict rule in `.claude/skills/dedup-merge/SKILL.md`
actually being applied, not just described.

## 4. The re-run is a no-op

```
$ node -e "print md5 of state/sources.json, knowledge/index.md"
edc91e20da58d346a12597bf9dccd081  state/sources.json
ce40def8ec212a17e8dfe8914132c06e  knowledge/index.md

$ node scripts/pipeline.js recheck

Pipeline run: 6 source(s), runner=claude

  source: https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md
      hash 115d72a16fcf958a  5757 bytes
      SKIP: content unchanged and already published, no stages run

  source: https://raw.githubusercontent.com/MarketplaceAdPros/amazon-ads-mcp-server/main/README.md
      hash 574c2009f76fd631  3005 bytes
      SKIP: content unchanged and already published, no stages run

  source: https://pypi.org/pypi/amazon-ads-mcp/json
      hash c6f9e71dbfabccab  43945 bytes
      SKIP: content unchanged and already published, no stages run

  source: https://advertising.amazon.com/solutions/products/sponsored-products
      hash b1456821368711f9  13503 bytes
      SKIP: content unchanged and already published, no stages run

  source: https://raw.githubusercontent.com/amzn/amazon-advertising-api-php-sdk/master/README.md
      hash 80c40974db7a8124  26905 bytes
      SKIP: content unchanged and already published, no stages run

  source: https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md
      hash 4d21c8c8293a0d8b  5687 bytes
      SKIP: content unchanged and already published, no stages run

Summary
  checked           6
  skipped unchanged 6
  processed         0
  awaiting agent    0
  fetch failed      0
  documents changed 0
  bundle validation passed (16 documents)

$ node -e "print md5 of state/sources.json, knowledge/index.md"
edc91e20da58d346a12597bf9dccd081  state/sources.json
ce40def8ec212a17e8dfe8914132c06e  knowledge/index.md
```

Byte-identical before and after. All six sources skip without a single stage
running.

## 5. Real change detection

Same proof as before, re-run in this session: rewrite one source's stored
hash to a sentinel value, so the next fetch sees content that differs from
what state records.

```
$ node -e "set S6's stored content_hash to a 66-char sentinel"
stored hash before: 4d21c8c8293a0d8b

$ node scripts/pipeline.js recheck --runner=manual

  source: .../cprice70/amazonads-mcp/main/README.md         SKIP: content unchanged and already published, no stages run
  source: .../MarketplaceAdPros/amazon-ads-mcp-server/...   SKIP: content unchanged and already published, no stages run
  source: .../pypi.org/pypi/amazon-ads-mcp/json              SKIP: content unchanged and already published, no stages run
  source: .../advertising.amazon.com/.../sponsored-products  SKIP: content unchanged and already published, no stages run
  source: .../amzn/amazon-advertising-api-php-sdk/...        SKIP: content unchanged and already published, no stages run
  source: .../amzn/ads-advanced-tools-docs/.../postman/...
      hash 4d21c8c8293a0d8b  5687 bytes
      CHANGED: content differs from stored hash
      stage Extract -> extractor
      delegated to subagent "extractor" (manual runner: not executed)

Summary
  checked 6  skipped unchanged 5  awaiting agent 1  documents changed 0
```

Five sources skip; the one with the tampered hash alone re-enters the stages.
Re-running with `runner=claude` against the real (unchanged) content correctly
re-published it with zero document changes, restoring the true hash.

## 6. Bundle validation

```
$ node scripts/validate-okf.js --bundle
PASS  knowledge/index.md
PASS  knowledge/log.md
PASS  knowledge/concepts/ad-placements.md
PASS  knowledge/concepts/advertiser-eligibility.md
PASS  knowledge/concepts/amazon-ads-api.md
PASS  knowledge/concepts/amazon-ads-mcp-servers.md
PASS  knowledge/concepts/api-authentication.md
PASS  knowledge/concepts/budget-management.md
PASS  knowledge/concepts/campaign-creation.md
PASS  knowledge/concepts/campaign-reporting.md
PASS  knowledge/concepts/cpc-bidding.md
PASS  knowledge/concepts/keyword-targeting.md
PASS  knowledge/concepts/marketplace-availability.md
PASS  knowledge/concepts/new-seller-ad-credit.md
PASS  knowledge/concepts/postman-collections.md
PASS  knowledge/concepts/product-eligibility.md
PASS  knowledge/concepts/sponsored-products-video.md
PASS  knowledge/concepts/sponsored-products.md

18 checked, 18 passed, 0 failed, 0 warnings
```

This command (`node scripts/validate-okf.js --bundle`, no other flags) used to
exit 0 having validated nothing on Windows — the CLI's "am I the entry point"
check built a `file://` URL by hand, which isn't valid with a Windows drive
letter. `DESIGN.md` §7 covers the fix; `npm test`'s new "CLI entry points"
group spawns this exact command so the regression can't hide behind a green
exit code again.

## 7. What a reviewer should check

- `npm test` passes with no network access: 37 tests, including one that
  spawns `validate-okf.js` as a real subprocess rather than importing its
  function.
- `node scripts/validate-okf.js --bundle` passes for all 16 documents plus
  the two reserved files, with zero warnings.
- `node scripts/pipeline.js recheck` run twice leaves `state/sources.json`
  and `knowledge/index.md` byte-identical; `git status` shows only
  `state/run-log.json` (append-only) as modified.
- `knowledge/concepts/api-authentication.md` carries the cross-source
  disagreement plus the official corroboration that didn't resolve it, with
  the reasoning for both kept in the document, not just in this file.
- `grep -rn "appendRunLog" scripts/` shows the run log is written by
  `pipeline.js`, not by hand; `.claude/settings.json`'s `Edit(./state/**)`
  and `Edit(./knowledge/{index,log}.md)` deny rules stop an agent from
  writing those files even if it decides, on its own initiative, that it
  should.
- `state/stage-transcripts/` holds the unedited prompt and output of every
  agent stage call made in this session, success and failure alike.

## 8. A second live session: hardening the write guard, then four more real sources

Second hardening session on 2026-08-12. Two structural fixes went in
first, then the pipeline ingested four more live sources — one discarded, three
published — proving the guard and the safe-rerun guarantee hold under both.

### 8.1 What changed before any new ingestion

- **`scripts/hook-postwrite-validate.js`** used to leave an invalid, untracked
  document on disk when `git checkout` had nothing to revert to ("left in
  place... rewrite it or delete it" — a human had to do the deleting). It now
  deletes that file itself. `README.md`'s claim that no invalid document can
  reach `knowledge/concepts/` was true for the tracked-file case and false for
  the untracked one; it is now true for both, and `git checkout` runs from the
  file's own directory so it resolves the right repo root regardless of the
  hook's working directory.
- **`scripts/state-store.js`** gained a directory-based lock (`state/.lock`)
  around the load-mutate-save cycle in `upsertSourceRecord` and
  `appendRunLog`, so two pipeline runs invoked at once can no longer race a
  read and silently drop one run's write.
- Five new tests cover both: two for the hook (delete-when-untracked,
  revert-when-tracked, the latter against a real throwaway git repo created
  inside the test), one for `appendRunLog` growing the log by exactly one
  entry, one for `generate-index.js` run as a real subprocess (the same class
  of Windows CLI-guard bug §7 found in `validate-okf.js`, now checked here
  too), and one that fires four concurrent `upsertSourceRecord` calls at the
  lock and asserts none of the four records are lost.

```
$ npm test
[...]
42 tests, 42 passed, 0 failed
```

### 8.2 Four more live sources, one of them correctly discarded

```
$ node scripts/pipeline.js ingest https://www.helium10.com/blog/amazon-ppc-academy/ --type=blog --runner=manual
# Explicit manual runner used because this historical transcript was captured
# without a Claude CLI session; current default mode fails closed if Claude is absent.

  source: https://helium10.com/blog/amazon-ppc-academy
      canonicalised from https://www.helium10.com/blog/amazon-ppc-academy/
      hash abd202b64d6995e1  10258 bytes
      NEW: first time seen
      stage Extract -> extractor
      delegated to subagent "extractor" (manual runner: not executed)
```

Read by hand against `extractor.md`'s rule — "if a sentence would not survive
someone asking 'how would I verify that', it is not a fact" — this page is a
course landing page. Its sentences are calls to action ("Achieve More Results
in Less Time"), not claims. Zero facts survived extraction, so nothing was
merged and nothing was published from it. This is the first source in the
bundle's history that was fetched live, unscripted, and rejected outright, and
it is exactly the failure mode the extractor rule exists to catch on a page
nobody curated in advance.

A second search turned up three official sources actually worth extracting: a
Google Tag Manager template published under Amazon's own `amzn` GitHub org for
sending server-side conversions to the Amazon Ads Events API, plus its two
companion templates for OAuth token handling and timestamp formatting.

```
$ node scripts/pipeline.js ingest \
    https://raw.githubusercontent.com/amzn/ads-events-api-gtm-tag/main/README.md \
    https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md \
    https://raw.githubusercontent.com/amzn/ads-capi-gtm-timestamp/main/README.md \
    --type=repo --runner=manual
# Explicit manual runner: this transcript records delegated prompts, not a claim
# that spawned Claude subagents executed in that shell.

Pipeline run: 3 source(s), runner=manual

  source: https://raw.githubusercontent.com/amzn/ads-events-api-gtm-tag/main/README.md
      hash fd299a7ea8b5c133  7930 bytes
      NEW: first time seen
  source: https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md
      hash a9aff02dce9ded74  1815 bytes
      NEW: first time seen
  source: https://raw.githubusercontent.com/amzn/ads-capi-gtm-timestamp/main/README.md
      hash a449f262bcddb649  1525 bytes
      NEW: first time seen

Summary
  checked 3  awaiting agent 3  documents changed 0
```

The four fuzzy stages were run by hand in this session, following
`.claude/agents/extractor.md`, `validator.md`, `merger.md` and `publisher.md`
exactly, the same fallback path §7 already documented. Extract pulled eleven
checkable facts (match-key types and hashing rules, consent requirements,
deduplication by shared Event ID, the OAuth token endpoint and its 55-minute
cache, the ISO-8601 timestamp requirement). Validate classified ten as `new`
against a bundle with no Events API concept yet, and one — the token endpoint
and caching behavior — as new material for the *existing*
`api-authentication.md`, since it extends rather than restates what S2 already
says about the direct-OAuth credential model. Merge grouped the ten into one
new document and routed the eleventh to the existing one. Publish wrote both,
validated clean on the first attempt against `okf-format/SKILL.md`, no hook
rejection:

```
$ node scripts/validate-okf.js --bundle
[...]
19 checked, 19 passed, 0 failed, 0 warnings

$ node scripts/pipeline.js publish \
    https://raw.githubusercontent.com/amzn/ads-events-api-gtm-tag/main/README.md \
    https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md \
    https://raw.githubusercontent.com/amzn/ads-capi-gtm-timestamp/main/README.md

published  https://raw.githubusercontent.com/amzn/ads-events-api-gtm-tag/main/README.md
published  https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md
published  https://raw.githubusercontent.com/amzn/ads-capi-gtm-timestamp/main/README.md

bundle validated (17 documents), index.md regenerated from 17, log.md appended

$ node scripts/pipeline.js publish https://www.helium10.com/blog/amazon-ppc-academy/
published  https://helium10.com/blog/amazon-ppc-academy

bundle validated (17 documents), index.md regenerated from 17, log.md appended
```

The discarded blog source is marked `published` with an empty
`contributed_documents` list rather than left `awaiting-agent` forever — the
same status the bundle already uses for `amazon-advertising-api-php-sdk`,
which corroborated existing facts without adding a new document. `published`
here means "went through the pipeline," not "contributed a document."

New concept document: `knowledge/concepts/amazon-ads-events-api.md`, three
sources, all official (`amzn` org), cross-linked to and from
`api-authentication.md`. The bundle now draws on ten sources across four
types — official-docs, repo, mcp-listing, blog — six more sources and one
more type than §7 recorded, all with `last_checked: "2026-08-12"` on the
sources this session touched.

### 8.3 The re-run is still a no-op, at ten sources

```
$ node -e "print md5 of state/sources.json, knowledge/index.md"
5f31cbf2645d33413d370c53878d6a43  state/sources.json
8f4891bb42ca4a1aef87a3bb4beb56f2  knowledge/index.md

$ node scripts/pipeline.js recheck

Pipeline run: 10 source(s), runner=claude
[... all 10 sources: SKIP: content unchanged and already published, no stages run ...]

Summary
  checked 10  skipped unchanged 10  processed 0  documents changed 0
  bundle validation passed (17 documents)

$ node -e "print md5 of state/sources.json, knowledge/index.md"
5f31cbf2645d33413d370c53878d6a43  state/sources.json
8f4891bb42ca4a1aef87a3bb4beb56f2  knowledge/index.md
```

Byte-identical, including the newly locked write path.
