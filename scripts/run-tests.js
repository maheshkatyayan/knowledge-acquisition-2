/**
 * Offline test suite. No network, no Claude Code, no side effects left behind.
 *
 * Covers the deterministic layer, which is the part where being wrong is a bug
 * rather than a judgment call: canonicalisation, hashing, OKF validation, both
 * hooks, the state lifecycle, and index generation.
 */
import assert from "node:assert/strict";
import { readFile, writeFile, rm, mkdtemp } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { hashContent, slugify } from "./hash-utils.js";
import { canonicalizeUrl, cacheKey } from "./url-canonical.js";
import { validateOkfDocument, validateIndex, validateLog } from "./validate-okf.js";
import { loadSources, saveSources, upsertSourceRecord, getSourceRecord, appendRunLog, loadRunLog, STATUS } from "./state-store.js";
import { htmlToMarkdown, jsonToMarkdown, changedSections } from "./fetch-source.js";
import { parseScoutOutput } from "./discovery-utils.js";
import { parsePublishDocuments } from "./publish-utils.js";

let passed = 0;
let failed = 0;
const only = process.argv[2];

async function test(name, fn) {
  if (only && !name.includes(only)) return;
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
    failed++;
  }
}

function group(title) {
  console.log(`\n${title}`);
}

const VALID_DOC = `---
type: Ad Product
title: "Example Concept"
description: "An example."
tags: [example]
timestamp: "2026-08-11T00:00:00Z"
id: example-concept
confidence: high
sources:
  - key: S1
    url: "https://example.com/docs"
    type: official-docs
    is_official: true
    last_checked: "2026-08-11"
---

## Overview
Example.

## Facts
- A checkable claim. [source: S1, confidence: high]

## Citations
[1] [Example](https://example.com/docs) - S1, official-docs, checked 2026-08-11
`;

function mutate(doc, from, to) {
  assert.ok(doc.includes(from), `fixture missing "${from}"`);
  return doc.replace(from, to);
}

// ---------------------------------------------------------------------------
group("url-canonical.js");

await test("collapses locale prefix, scheme, www and trailing slash to one identity", () => {
  const variants = [
    "https://advertising.amazon.com/en-us/solutions/products/sponsored-products",
    "http://www.advertising.amazon.com/solutions/products/sponsored-products/",
    "https://advertising.amazon.com/solutions/products/sponsored-products?utm_source=x",
    "https://advertising.amazon.com/solutions/products/sponsored-products#faq",
  ];
  const canonical = variants.map(canonicalizeUrl);
  assert.equal(new Set(canonical).size, 1, `expected one identity, got ${JSON.stringify(canonical)}`);
  assert.equal(canonical[0], "https://advertising.amazon.com/solutions/products/sponsored-products");
});

await test("keeps meaningful query params and sorts them", () => {
  assert.equal(
    canonicalizeUrl("https://example.com/a?b=2&a=1&utm_medium=x"),
    "https://example.com/a?a=1&b=2"
  );
});

await test("distinct pages stay distinct", () => {
  assert.notEqual(
    canonicalizeUrl("https://example.com/a"),
    canonicalizeUrl("https://example.com/b")
  );
});

await test("rejects a non-absolute or non-http URL", () => {
  assert.throws(() => canonicalizeUrl("not a url"));
  assert.throws(() => canonicalizeUrl("ftp://example.com/x"));
});

await test("Scout parser accepts only typed candidates and deduplicates URLs", () => {
  const output = `### Sources found for "Amazon Ads"
- [official-docs] https://example.com/docs - primary
- [repo] https://github.com/example/repo - implementation
- [repo] https://github.com/example/repo - duplicate
- [not-a-type] https://evil.example/x - ignored
- https://missing-type.example/x - ignored`;
  assert.deepEqual(parseScoutOutput(output), [
    { url: "https://example.com/docs", type: "official-docs" },
    { url: "https://github.com/example/repo", type: "repo" },
  ]);
});

await test("Scout parser caps discovery to eight candidates", () => {
  const output = [1,2,3,4,5,6,7,8,9,10].map(i => `- [repo] https://example.com/${i} - x`).join("\n");
  assert.equal(parseScoutOutput(output).length, 8);
});

await test("manual publish requires an explicit concept document list", () => {
  assert.deepEqual(parsePublishDocuments("api-authentication.md,campaign-reporting.md"), [
    "api-authentication.md",
    "campaign-reporting.md",
  ]);
});

await test("manual publish deduplicates document names without changing order", () => {
  assert.deepEqual(parsePublishDocuments("a.md,b.md,a.md"), ["a.md", "b.md"]);
});

await test("manual publish rejects missing or empty document lists", () => {
  assert.throws(() => parsePublishDocuments());
  assert.throws(() => parsePublishDocuments("   "));
});

await test("manual publish rejects path traversal and non-markdown document paths", () => {
  assert.throws(() => parsePublishDocuments("../secrets.md"));
  assert.throws(() => parsePublishDocuments("knowledge/concepts/a.md"));
  assert.throws(() => parsePublishDocuments("a.txt"));
});

await test("cacheKey is filesystem safe and stable", () => {
  const k = cacheKey(canonicalizeUrl("https://pypi.org/pypi/amazon-ads-mcp/json"));
  assert.equal(k, "pypi.org-pypi-amazon-ads-mcp-json");
  assert.ok(!/[^a-zA-Z0-9.\-]/.test(k));
});

// ---------------------------------------------------------------------------
group("fetch-source.js");

await test("changedSections returns only a small changed window", () => {
  const oldText = ["# title", "same 1", "same 2", "same 3", "old fact", "same 5", "same 6", "same 7", "same 8"].join("\n");
  const newText = ["# title", "same 1", "same 2", "same 3", "new fact", "same 5", "same 6", "same 7", "same 8"].join("\n");
  const ranges = changedSections(oldText, newText);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].text, "same 2\nsame 3\nnew fact\nsame 5\nsame 6");
  assert.ok(ranges[0].startLine > 1 && ranges[0].endLine < 9);
});

await test("changedSections is empty for identical content", () => {
  assert.deepEqual(changedSections("a\nb", "a\nb"), []);
});


await test("htmlToMarkdown strips an analytics beacon whose URL carries a per-request id", () => {
  const before = htmlToMarkdown(
    '<body><img src="//fls-na.amazon.com/1/batch/1/OP/A1:SESSION-ONE$uedata=x"><main><h1>Sponsored Products</h1><p>Cost-per-click ads.</p></main></body>'
  );
  const after = htmlToMarkdown(
    '<body><img src="//fls-na.amazon.com/1/batch/1/OP/A1:SESSION-TWO$uedata=y"><main><h1>Sponsored Products</h1><p>Cost-per-click ads.</p></main></body>'
  );
  // A tracking pixel is the only thing that differs between the two fetches;
  // if it leaks into the normalized markdown, the hash never stabilizes and
  // an unchanged page looks like a new one on every run.
  assert.equal(before, after);
  assert.equal(hashContent(before), hashContent(after));
});

await test("htmlToMarkdown drops nav, footer and script noise but keeps main content", () => {
  const md = htmlToMarkdown(
    "<body><nav>Home</nav><header>Site</header><main><h1>Title</h1></main><footer>Copyright</footer></body>"
  );
  assert.ok(md.includes("Title"));
  assert.ok(!md.includes("Home") && !md.includes("Copyright"));
});

await test("jsonToMarkdown pulls the long-form description out of a PyPI-style payload", () => {
  const md = jsonToMarkdown(
    JSON.stringify({
      info: { name: "amazon-ads-mcp", summary: "MCP server", version: "1.2.3", license: "MIT", description: "Full docs here." },
    })
  );
  assert.ok(md.includes("amazon-ads-mcp"));
  assert.ok(md.includes("MCP server"));
  assert.ok(md.includes("Version: 1.2.3"));
  assert.ok(md.includes("Full docs here."));
});

// ---------------------------------------------------------------------------
group("hash-utils.js");

await test("hash ignores incidental whitespace", () => {
  assert.equal(hashContent("Hello   world\n"), hashContent("Hello world"));
});

await test("hash changes when content changes", () => {
  assert.notEqual(hashContent("Hello world"), hashContent("Goodbye world"));
});

await test("slugify produces kebab-case", () => {
  assert.equal(slugify("Sponsored Products!!"), "sponsored-products");
});

// ---------------------------------------------------------------------------
group("validate-okf.js — OKF v0.1 conformance");

await test("the reference document passes with no warnings", () => {
  const r = validateOkfDocument(VALID_DOC, "knowledge/concepts/example-concept.md");
  assert.equal(r.valid, true, r.errors.join("; "));
  assert.deepEqual(r.warnings, []);
});

await test("missing type is rejected (spec section 9, the one hard rule)", () => {
  const r = validateOkfDocument(mutate(VALID_DOC, "type: Ad Product\n", ""), "knowledge/concepts/example-concept.md");
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes('"type"')), r.errors.join("; "));
});

await test("empty type is rejected", () => {
  const r = validateOkfDocument(mutate(VALID_DOC, "type: Ad Product", 'type: "   "'), "knowledge/concepts/example-concept.md");
  assert.equal(r.valid, false);
});

await test("okf_version in concept frontmatter warns but does not fail", () => {
  const r = validateOkfDocument(
    mutate(VALID_DOC, "type: Ad Product", 'type: Ad Product\nokf_version: "0.1"'),
    "knowledge/concepts/example-concept.md"
  );
  assert.equal(r.valid, true, r.errors.join("; "));
  assert.ok(r.warnings.some((w) => w.includes("okf_version")));
});

await test("a bad timestamp fails", () => {
  const r = validateOkfDocument(mutate(VALID_DOC, '"2026-08-11T00:00:00Z"', '"11-08-2026"'), "knowledge/concepts/example-concept.md");
  assert.equal(r.valid, false);
});

// ---------------------------------------------------------------------------
group("validate-okf.js — provenance extension");

await test("a fact with no citation tag is rejected", () => {
  const r = validateOkfDocument(
    mutate(VALID_DOC, "- A checkable claim. [source: S1, confidence: high]", "- A claim with no tag."),
    "knowledge/concepts/example-concept.md"
  );
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("missing")));
});

await test("a prose source label instead of a key is rejected", () => {
  const r = validateOkfDocument(
    mutate(VALID_DOC, "[source: S1, confidence: high]", "[source: Amazon Advertising official docs, confidence: high]"),
    "knowledge/concepts/example-concept.md"
  );
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("unknown source key")), r.errors.join("; "));
});

await test("a source key that resolves to no frontmatter entry is rejected", () => {
  const r = validateOkfDocument(
    mutate(VALID_DOC, "[source: S1, confidence: high]", "[source: S1+S9, confidence: high]"),
    "knowledge/concepts/example-concept.md"
  );
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("S9")));
});

await test("a multi-source citation resolves when both keys exist", () => {
  const twoSources = VALID_DOC
    .replace('    last_checked: "2026-08-11"\n---', '    last_checked: "2026-08-11"\n  - key: S2\n    url: "https://example.org/repo"\n    type: repo\n    is_official: false\n    last_checked: "2026-08-11"\n---')
    .replace("[source: S1, confidence: high]", "[source: S1+S2, confidence: high]");
  const r = validateOkfDocument(twoSources, "knowledge/concepts/example-concept.md");
  assert.equal(r.valid, true, r.errors.join("; "));
});

await test("a source url that is not a real URL is rejected", () => {
  const r = validateOkfDocument(
    mutate(VALID_DOC, 'url: "https://example.com/docs"', 'url: "official docs"'),
    "knowledge/concepts/example-concept.md"
  );
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("resolvable")));
});

await test("id must match the filename", () => {
  const r = validateOkfDocument(VALID_DOC, "knowledge/concepts/something-else.md");
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("must match filename")));
});

await test("a wrapped multi-line fact bullet is still checked as one fact", () => {
  const wrapped = mutate(
    VALID_DOC,
    "- A checkable claim. [source: S1, confidence: high]",
    "- A checkable claim that runs\n  onto a second line. [source: S1, confidence: high]"
  );
  const r = validateOkfDocument(wrapped, "knowledge/concepts/example-concept.md");
  assert.equal(r.valid, true, r.errors.join("; "));
});

// ---------------------------------------------------------------------------
group("validate-okf.js — reserved files");

await test("index.md must declare okf_version and use the spec bullet form", () => {
  assert.equal(validateIndex('---\nokf_version: "0.1"\n---\n\n# Group\n\n* [A](concepts/a.md) - a thing\n').valid, true);
  assert.equal(validateIndex("# Group\n\n| A | B |\n|---|---|\n").valid, false);
});

await test("log.md must group entries under ISO date headings", () => {
  assert.equal(validateLog("# Log\n\n## 2026-08-11\n* **Update**: x\n").valid, true);
  assert.equal(validateLog("# Log\n\n## 2026-08-11 — first ingestion run\n").valid, false);
});

// ---------------------------------------------------------------------------
group("hooks");

function runHook(script, payload) {
  return spawnSync("node", [`scripts/${script}`], { input: JSON.stringify(payload), encoding: "utf8" });
}

await test("PreToolUse blocks a malformed Write with the reason on stderr", () => {
  const r = runHook("hook-validate-before-write.js", {
    tool_name: "Write",
    tool_input: { file_path: "knowledge/concepts/bad.md", content: "---\nid: bad\n---\n\n## Facts\n- untagged\n" },
  });
  assert.equal(r.status, 2, "expected exit code 2");
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  // The agent only ever sees stderr on the exit-2 path, so the reason must be there.
  assert.ok(r.stderr.includes("type"), "block reason must reach stderr");
});

await test("PreToolUse allows a valid Write", () => {
  const r = runHook("hook-validate-before-write.js", {
    tool_name: "Write",
    tool_input: { file_path: "knowledge/concepts/example-concept.md", content: VALID_DOC },
  });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "allow");
});

await test("PreToolUse ignores files outside knowledge/concepts", () => {
  const r = runHook("hook-validate-before-write.js", {
    tool_name: "Write",
    tool_input: { file_path: "README.md", content: "anything" },
  });
  assert.equal(r.status, 0);
});

await test("PreToolUse defers an Edit fragment instead of waving it through silently", () => {
  const r = runHook("hook-validate-before-write.js", {
    tool_name: "Edit",
    tool_input: { file_path: "knowledge/concepts/example-concept.md", new_string: "- no frontmatter here" },
  });
  assert.equal(r.status, 0);
  assert.ok(
    JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason.includes("PostToolUse"),
    "must say the check moves to PostToolUse"
  );
});

await test("PostToolUse rejects an invalid file that reached disk via Edit", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "okf-"));
  const file = path.join(dir, "knowledge", "concepts", "broken.md");
  await import("node:fs/promises").then((fs) => fs.mkdir(path.dirname(file), { recursive: true }));
  await writeFile(file, "---\nid: broken\n---\n\n## Facts\n- untagged fact\n");
  const r = runHook("hook-postwrite-validate.js", {
    tool_name: "Edit",
    tool_input: { file_path: file },
  });
  assert.equal(r.status, 2, "expected the post-write hook to reject");
  assert.ok(r.stderr.includes("AFTER writing"));
  await rm(dir, { recursive: true, force: true });
});

await test("PostToolUse deletes an invalid untracked file with no committed version to revert to", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "okf-"));
  const file = path.join(dir, "knowledge", "concepts", "broken.md");
  await import("node:fs/promises").then((fs) => fs.mkdir(path.dirname(file), { recursive: true }));
  await writeFile(file, "---\nid: broken\n---\n\n## Facts\n- untagged fact\n");
  const r = runHook("hook-postwrite-validate.js", {
    tool_name: "Edit",
    tool_input: { file_path: file },
  });
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes("deleted"), "reason must say the file was deleted, not left in place");
  await assert.rejects(readFile(file, "utf8"), "the invalid untracked file must not remain on disk");
  await rm(dir, { recursive: true, force: true });
});

await test("PostToolUse reverts an invalid file to its last committed state when one exists", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "okf-"));
  const file = path.join(dir, "knowledge", "concepts", "example-concept.md");
  await import("node:fs/promises").then((fs) => fs.mkdir(path.dirname(file), { recursive: true }));
  const run = (cmd, args) => spawnSync(cmd, args, { cwd: dir, stdio: "ignore" });
  run("git", ["init", "-q"]);
  run("git", ["config", "user.email", "test@example.com"]);
  run("git", ["config", "user.name", "Test"]);
  run("git", ["config", "core.autocrlf", "false"]); // don't let Windows git rewrite line endings on checkout
  await writeFile(file, VALID_DOC);
  run("git", ["add", "-A"]);
  run("git", ["commit", "-q", "-m", "good version"]);
  await writeFile(file, "---\nid: example-concept\n---\n\n## Facts\n- untagged fact\n");
  const r = runHook("hook-postwrite-validate.js", { tool_name: "Edit", tool_input: { file_path: file } });
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes("reverted"), "reason must say the file was reverted, not deleted");
  const restored = await readFile(file, "utf8");
  assert.equal(restored, VALID_DOC, "file must be back to its last committed, valid content");
  await rm(dir, { recursive: true, force: true });
});

await test("PostToolUse accepts a valid file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "okf-"));
  const file = path.join(dir, "knowledge", "concepts", "example-concept.md");
  await import("node:fs/promises").then((fs) => fs.mkdir(path.dirname(file), { recursive: true }));
  await writeFile(file, VALID_DOC);
  const r = runHook("hook-postwrite-validate.js", { tool_name: "Edit", tool_input: { file_path: file } });
  assert.equal(r.status, 0);
  await rm(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
group("state-store.js");

await test("records are keyed by canonical URL, so variants collapse to one entry", async () => {
  const snapshot = await loadSources();
  try {
    await upsertSourceRecord("https://example.com/en-us/page/", { content_hash: "abc", status: STATUS.FETCHED });
    await upsertSourceRecord("http://www.example.com/page", { status: STATUS.PUBLISHED });
    const rec = await getSourceRecord("https://example.com/page");
    assert.equal(rec.url, "https://example.com/page");
    assert.equal(rec.content_hash, "abc", "first write must be preserved, not clobbered");
    assert.equal(rec.status, STATUS.PUBLISHED);
    const all = await loadSources();
    const matches = Object.keys(all.sources).filter((k) => k.includes("example.com"));
    assert.equal(matches.length, 1, `expected one entry, got ${matches.length}`);
  } finally {
    await saveSources(snapshot);
  }
});

await test("appendRunLog grows the run log by exactly one entry without touching prior ones", async () => {
  const before = await loadRunLog();
  try {
    const run = await appendRunLog({ command: "test-run", sources_checked: 0 });
    const after = await loadRunLog();
    assert.equal(after.runs.length, before.runs.length + 1, "expected exactly one new entry");
    assert.deepEqual(after.runs.slice(0, before.runs.length), before.runs, "prior entries must be untouched");
    assert.equal(after.runs.at(-1).command, "test-run");
    assert.ok(run.timestamp, "appended entry must carry a timestamp");
  } finally {
    await writeFile("state/run-log.json", JSON.stringify(before, null, 2) + "\n");
  }
});

await test("concurrent upserts to different sources do not lose a record under the state lock", async () => {
  const snapshot = await loadSources();
  try {
    await Promise.all([
      upsertSourceRecord("https://race-a.example.com/x", { status: STATUS.FETCHED }),
      upsertSourceRecord("https://race-b.example.com/y", { status: STATUS.FETCHED }),
      upsertSourceRecord("https://race-c.example.com/z", { status: STATUS.FETCHED }),
      upsertSourceRecord("https://race-d.example.com/w", { status: STATUS.FETCHED }),
    ]);
    const all = await loadSources();
    for (const host of ["race-a", "race-b", "race-c", "race-d"]) {
      assert.ok(
        Object.keys(all.sources).some((k) => k.includes(host)),
        `${host} record lost to a concurrent write race`
      );
    }
  } finally {
    await saveSources(snapshot);
  }
});

// ---------------------------------------------------------------------------
group("CLI entry points");

await test("validate-okf.js --bundle actually runs when invoked as a script, not just when imported", () => {
  // The CLI guard used to be `import.meta.url === \`file://${process.argv[1]}\``,
  // which is never a valid file:// URL on Windows (drive letter, backslashes).
  // It silently matched nothing, so `node scripts/validate-okf.js --bundle`
  // exited 0 having validated zero files. Importing the function directly, as
  // every other test in this file does, could never have caught that.
  const r = spawnSync("node", ["scripts/validate-okf.js", "--bundle"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(/\d+ checked, \d+ passed/.test(r.stdout), `expected a summary line, got: ${r.stdout || "(empty)"}`);
  assert.ok(!/^0 checked/.test(r.stdout.match(/\d+ checked.*/)?.[0] || ""), "checked zero files: the CLI guard is not matching");
});

await test("generate-index.js regenerates index.md when invoked as a real subprocess", async () => {
  // Same class of bug as the validate-okf.js entry point above: importing
  // regenerateIndex() directly, as every other test does, would never catch
  // the CLI guard itself failing to match on Windows.
  const before = await readFile("knowledge/index.md", "utf8");
  try {
    const r = spawnSync("node", ["scripts/generate-index.js"], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(
      /index\.md regenerated from \d+ concept documents/.test(r.stdout),
      `expected a summary line, got: ${r.stdout || "(empty)"}`
    );
    const after = await readFile("knowledge/index.md", "utf8");
    assert.ok(validateIndex(after).valid, "regenerated index.md must itself be valid");
  } finally {
    await writeFile("knowledge/index.md", before);
  }
});

// ---------------------------------------------------------------------------
group("bundle");

await test("every shipped concept document is valid", async () => {
  const { readdir } = await import("node:fs/promises");
  const files = (await readdir("knowledge/concepts")).filter((f) => f.endsWith(".md"));
  assert.ok(files.length >= 10, `expected at least 10 concept docs, found ${files.length}`);
  for (const f of files) {
    const p = `knowledge/concepts/${f}`;
    const r = validateOkfDocument(await readFile(p, "utf8"), p);
    assert.equal(r.valid, true, `${f}: ${r.errors.join("; ")}`);
  }
});

await test("the bundle contains no broken internal cross-links", async () => {
  const { readdir } = await import("node:fs/promises");
  const files = (await readdir("knowledge/concepts")).filter((f) => f.endsWith(".md"));
  const have = new Set(files);
  const broken = [];
  for (const f of files) {
    const body = await readFile(`knowledge/concepts/${f}`, "utf8");
    for (const m of body.matchAll(/\]\((?:\.\/)?([a-z0-9-]+\.md)\)/g)) {
      if (!have.has(m[1])) broken.push(`${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, [], `broken links: ${broken.join(", ")}`);
});

await test("the bundle draws on at least three sources of at least two types", async () => {
  const { readdir } = await import("node:fs/promises");
  const matter = (await import("gray-matter")).default;
  const files = (await readdir("knowledge/concepts")).filter((f) => f.endsWith(".md"));
  const urls = new Set();
  const types = new Set();
  for (const f of files) {
    for (const s of matter(await readFile(`knowledge/concepts/${f}`, "utf8")).data.sources || []) {
      urls.add(s.url);
      types.add(s.type);
    }
  }
  assert.ok(urls.size >= 3, `expected 3+ distinct sources, found ${urls.size}`);
  assert.ok(types.size >= 2, `expected 2+ source types, found ${[...types].join(", ")}`);
});

await test("index.md matches the documents actually on disk", async () => {
  const { readdir } = await import("node:fs/promises");
  const files = (await readdir("knowledge/concepts")).filter((f) => f.endsWith(".md"));
  const index = await readFile("knowledge/index.md", "utf8");
  const missing = files.filter((f) => !index.includes(`concepts/${f}`));
  assert.deepEqual(missing, [], `index.md is stale, missing: ${missing.join(", ")}`);
  assert.equal(validateIndex(index).valid, true);
});

console.log(`\n${passed + failed} tests, ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
