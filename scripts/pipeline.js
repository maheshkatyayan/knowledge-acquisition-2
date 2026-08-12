#!/usr/bin/env node
/**
 * The orchestrator. This is what makes "Discover, Extract, Validate, Merge,
 * Publish" one pipeline instead of five things a human runs by hand.
 *
 * The spine is deterministic and lives here: canonicalise, fetch, hash, decide
 * skip-or-process, sequence the agent stages, validate the result, regenerate the
 * index, append the run log, then and only then mark sources published.
 *
 * The four fuzzy stages are delegated to Claude Code subagents. Two runners:
 *
 *   --runner=claude  (default) spawns `claude -p` once per stage with that stage's
 *                    subagent, passing the previous stage's output on stdin.
 *   --runner=manual  prints the exact prompt for each stage and records the source
 *                    as `awaiting-agent`. Used when the CLI is unavailable, and in
 *                    RUN.md, so the transcript shows what was delegated to whom.
 *
 * Commands:
 *   discover <topic>                ask Scout for 3-8 candidate URLs, then ingest them end to end
 *   ingest <url...> [--type=repo]   run the pipeline for one or more sources
 *   publish <one-url> --documents=...
 *                                   close the loop after an interactive Claude Code
 *                                   session; the explicit document list is required
 *                                   so provenance cannot be inferred as the whole bundle
 *   recheck                         re-run over every source already in state
 *   reindex                         regenerate index.md and log.md from the bundle
 *   status                          show the source registry
 */
import { spawnSync } from "node:child_process";
import { readdir, readFile, mkdir, writeFile, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchSource } from "./fetch-source.js";
import { canonicalizeUrl, cacheKey } from "./url-canonical.js";
import { loadSources, appendRunLog, markPublished, upsertSourceRecord, STATUS } from "./state-store.js";
import { validateOkfDocument } from "./validate-okf.js";
import { regenerateIndex, appendLogEntry } from "./generate-index.js";
import { parseScoutOutput } from "./discovery-utils.js";
import { parsePublishDocuments } from "./publish-utils.js";
import { validateSourceRelevance } from "./validate-source-relevance.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONCEPTS = path.join(ROOT, "knowledge", "concepts");

const STAGES = [
  { name: "Extract", agent: "extractor" },
  { name: "Validate", agent: "validator" },
  { name: "Merge", agent: "merger" },
  { name: "Publish", agent: "publisher" },
];

function log(msg) {
  process.stdout.write(msg + "\n");
}

// spawnSync("claude", ...) without shell:true cannot resolve the npm-installed
// claude.cmd shim on Windows even though the same command works directly in a
// shell, so the CLI silently looked "not found" there. shell:true makes PATH
// resolution go through the OS shell the way an interactive terminal does.
const SPAWN_OPTS = { shell: true };

function claudeAvailable() {
  const r = spawnSync("claude", ["--version"], { encoding: "utf8", ...SPAWN_OPTS });
  return r.status === 0;
}

function runAgentStage({ agent, prompt, runner }) {
  if (runner === "manual") {
    log(`      delegated to subagent "${agent}" (manual runner: not executed)`);
    return { ran: false, output: "" };
  }
  const r = spawnSync("claude", ["-p", prompt, "--agent", agent], {
    encoding: "utf8",
    cwd: ROOT,
    maxBuffer: 32 * 1024 * 1024,
    ...SPAWN_OPTS,
  });
  if (r.status !== 0) {
    throw new Error(`subagent "${agent}" failed: ${(r.stderr || "").trim().slice(0, 400)}`);
  }
  return { ran: true, output: r.stdout || "" };
}

async function conceptSnapshot() {
  const files = (await readdir(CONCEPTS)).filter((f) => f.endsWith(".md")).sort();
  const map = {};
  for (const f of files) {
    map[f] = await readFile(path.join(CONCEPTS, f), "utf8");
  }
  return map;
}

function diffSnapshots(before, after) {
  const changed = [];
  for (const f of Object.keys(after)) {
    if (before[f] === undefined) changed.push(`${f} (created)`);
    else if (before[f] !== after[f]) changed.push(`${f} (updated)`);
  }
  return changed;
}

async function validateBundle() {
  const files = (await readdir(CONCEPTS)).filter((f) => f.endsWith(".md")).sort();
  const failures = [];
  for (const f of files) {
    const p = path.join(CONCEPTS, f);
    const { valid, errors } = validateOkfDocument(await readFile(p, "utf8"), p);
    if (!valid) failures.push({ file: f, errors });
  }
  return failures;
}

const TRANSCRIPT_DIR = path.join(ROOT, "state", "stage-transcripts");

// Every stage's raw output goes to disk, not just stdout. A pipeline claiming
// "the agent did the work" is not provable from a summary line; the reviewer
// needs to see what each stage actually returned.
async function writeTranscript(runId, stageName, prompt, output) {
  await mkdir(TRANSCRIPT_DIR, { recursive: true });
  const file = path.join(TRANSCRIPT_DIR, `${runId}-${stageName.toLowerCase()}.md`);
  await writeFile(
    file,
    `# ${stageName} stage — ${runId}\n\n## Prompt\n\n\`\`\`\n${prompt}\n\`\`\`\n\n## Output\n\n${output}\n`
  );
  return path.relative(ROOT, file);
}

async function withPipelineLock(fn) {
  const lockPath = path.join(ROOT, "state", ".pipeline-lock");
  const start = Date.now();
  const timeoutMs = 60_000;
  await mkdir(path.dirname(lockPath), { recursive: true });
  for (;;) {
    try { await mkdir(lockPath); break; }
    catch (err) {
      if (err.code !== "EEXIST") throw err;
      if (Date.now() - start > timeoutMs) {
        try {
          const st = await stat(lockPath);
          if (Date.now() - st.mtimeMs > timeoutMs) { await rmdir(lockPath); continue; }
        } catch { continue; }
        throw new Error(`Timed out waiting for pipeline lock at ${lockPath}`);
      }
      await new Promise((r) => setTimeout(r, 25 + Math.random() * 50));
    }
  }
  try { return await fn(); }
  finally { await rmdir(lockPath).catch(() => {}); }
}

async function discover(topic, runner) {
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-scout`;
  const prompt = `Run the Discover stage for this topic right now, non-interactively.\nFollow .claude/agents/scout.md exactly. There is no human available to answer questions. Do not write files. Return only the exact "### Sources found for" output block with 3 to 8 candidate URLs, using only the allowed source types.\n\nTopic: ${topic}`;
  const { ran, output } = runAgentStage({ agent: "scout", prompt, runner });
  if (!ran) return { candidates: [], transcript: null };
  const transcript = await writeTranscript(runId, "Scout", prompt, output);
  const candidates = parseScoutOutput(output);
  if (!candidates.length) throw new Error("Scout returned no parseable candidate URLs in its required output format");
  return { candidates, transcript };
}

async function processOne(rawUrl, { type, runner }) {
  const url = canonicalizeUrl(rawUrl);
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${cacheKey(url)}`.slice(0, 150);
  log(`\n  source: ${url}`);
  if (url !== String(rawUrl).trim()) log(`      canonicalised from ${rawUrl}`);

  const before = await conceptSnapshot();
  let fetched;
  try {
    fetched = await fetchSource(url, { type });
  } catch (err) {
    log(`      FETCH FAILED  ${err.message}`);
    log(`      recorded as ${STATUS.FETCH_FAILED}; continuing with remaining sources`);
    return { url, outcome: "fetch-failed", error: err.message };
  }

  log(`      hash ${fetched.hash.slice(0, 16)}  ${fetched.content.length} bytes`);

  if (fetched.unchanged) {
    log("      SKIP: content unchanged and already published, no stages run");
    return { url, outcome: "skipped" };
  }

  // Check source relevance for Amazon Ads
  const relevanceCheck = validateSourceRelevance(fetched.content, url);
  if (!relevanceCheck.isRelevant) {
    log(`      SKIP: source relevance check failed - ${relevanceCheck.reason} (confidence: ${relevanceCheck.confidence})`);
    return { url, outcome: "irrelevant", reason: relevanceCheck.reason };
  }
  log(`      ✓ Source relevance confirmed: ${relevanceCheck.reason} (confidence: ${relevanceCheck.confidence})`);

  log(fetched.isUpdate ? "      CHANGED: content differs from stored hash" : "      NEW: first time seen");

  await upsertSourceRecord(url, { status: STATUS.AWAITING_AGENT });

  const delta = fetched.isUpdate && fetched.changedSections?.length
    ? fetched.changedSections.map((s) => `### Changed lines ${s.startLine}-${s.endLine}\n${s.text}`).join("\n\n")
    : fetched.content;
  let carried = `Source: ${url}\nType: ${type || "unknown"}\nCached markdown: ${path.relative(ROOT, fetched.cacheFile)}\n` +
    (fetched.isUpdate && fetched.changedSections?.length
      ? `Update mode: extract only the changed sections below; use the cached source only to resolve local context.\n\n${delta}\n`
      : `Full source content:\n${delta}\n`);
  for (const stage of STAGES) {
    log(`      stage ${stage.name} -> ${stage.agent}`);
    // This runs headless, once, with no human available to answer a question.
    // Without an explicit instruction to that effect, a one-shot -p session
    // reliably treats a terse task description as ambiguous and responds with
    // a menu of options instead of doing the work, which stalls every stage
    // after it on the same non-answer.
    const prompt =
      `Run the ${stage.name} stage of the knowledge acquisition pipeline, right now, non-interactively.\n` +
      `Follow .claude/agents/${stage.agent}.md exactly. There is no human on the other end of this session ` +
      `to ask for clarification or confirmation — do not ask a question, do not propose options, do not summarise ` +
      `the repository state. Perform the stage's work on the input below and reply with only the "## Output format" ` +
      `block from .claude/agents/${stage.agent}.md, filled in from what you actually found. If a step in that file ` +
      `says to write, write; do not describe the write instead of doing it.\n\n${carried}`;
    const { ran, output } = runAgentStage({ agent: stage.agent, prompt, runner });
    if (!ran) {
      return { url, outcome: "awaiting-agent" };
    }
    const transcriptPath = await writeTranscript(runId, stage.name, prompt, output);
    log(`      transcript -> ${transcriptPath}`);
    carried = output;
  }

  const after = await conceptSnapshot();
  return { url, outcome: "processed", documentsChanged: diffSnapshots(before, after) };
}

async function runTargets(targets, { command, runner, started, discovery = null }) {
  log(`Pipeline run: ${targets.length} source(s), runner=${runner}`);
  const results = [];
  for (const t of targets) results.push(await processOne(t.url, { type: t.type, runner }));
  const after = await conceptSnapshot();
  const documentsChanged = [...new Set(results.flatMap((r) => r.documentsChanged || []))];
  const failures = await validateBundle();
  if (failures.length) {
    log("\nBundle validation FAILED, refusing to mark anything published:");
    for (const f of failures) { log(`  ${f.file}`); f.errors.forEach((e) => log(`    - ${e}`)); }
    await appendRunLog({ command, runner, ...(discovery ? { discovery } : {}), sources_checked: targets.length, sources_skipped: results.filter(r=>r.outcome==="skipped").map(r=>r.url), sources_processed: results.filter(r=>r.outcome==="processed").map(r=>r.url), sources_failed: results.filter(r=>r.outcome==="fetch-failed").map(r=>r.url), documents_changed: documentsChanged, documents_by_source: Object.fromEntries(results.filter(r=>r.outcome==="processed").map(r=>[r.url,r.documentsChanged||[]])), validation:"failed", duration_ms:Date.now()-started });
    return 1;
  }
  const processed = results.filter(r=>r.outcome==="processed");
  for (const r of processed) await markPublished(r.url, { documents: r.documentsChanged || [] });
  let indexed = 0;
  if (documentsChanged.length) {
    indexed = await regenerateIndex();
    await appendLogEntry({ command, ...(discovery ? { discovery } : {}), documentsChanged, results });
  }
  const entry = await appendRunLog({ command, runner, ...(discovery ? { discovery } : {}), sources_checked:targets.length, sources_skipped:results.filter(r=>r.outcome==="skipped").map(r=>r.url), sources_processed:processed.map(r=>r.url), sources_awaiting_agent:results.filter(r=>r.outcome==="awaiting-agent").map(r=>r.url), sources_failed:results.filter(r=>r.outcome==="fetch-failed").map(r=>r.url), sources_irrelevant:results.filter(r=>r.outcome==="irrelevant").map(r=>r.url), documents_changed:documentsChanged, documents_by_source:Object.fromEntries(processed.map(r=>[r.url,r.documentsChanged||[]])), documents_in_bundle:Object.keys(after).length, validation:"passed", duration_ms:Date.now()-started });
  log("\nSummary");
  log(`  checked           ${targets.length}`);
  log(`  skipped unchanged ${entry.sources_skipped.length}`);
  log(`  processed         ${entry.sources_processed.length}`);
  log(`  awaiting agent    ${entry.sources_awaiting_agent.length}`);
  log(`  fetch failed      ${entry.sources_failed.length}`);
  log(`  irrelevant        ${entry.sources_irrelevant?.length || 0}`);
  log(`  documents changed ${documentsChanged.length}${documentsChanged.length ? " -> " + documentsChanged.join(", ") : ""}`);
  log(`  bundle validation passed (${Object.keys(after).length} documents)`);
  if (indexed) log(`  index.md regenerated from ${indexed} documents`);
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0] || "help";
  const flags = Object.fromEntries(
    argv.filter((a) => a.startsWith("--")).map((a) => a.replace(/^--/, "").split("="))
  );
  const positional = argv.slice(1).filter((a) => !a.startsWith("--"));

  let runner = flags.runner || "claude";
  if (runner === "claude" && !claudeAvailable()) {
    log("error: `claude` CLI is required for --runner=claude. Use --runner=manual only for explicit delegation/review runs.\n");
    return 2;
  }

  if (command === "discover") {
    const topic = positional.join(" ").trim();
    if (!topic) { log("Usage: node scripts/pipeline.js discover <topic> [--runner=claude|manual]"); return 1; }
    const started = Date.now();
    log(`Discover: ${topic}`);
    const result = await discover(topic, runner);
    if (!result.candidates.length) { log("Scout delegated but not executed under --runner=manual."); return 0; }
    log(`Scout found ${result.candidates.length} candidates:`);
    for (const c of result.candidates) log(`  [${c.type}] ${c.url}`);
    return await withPipelineLock(() => runTargets(result.candidates, { command:"discover", runner, started, discovery:{ topic, candidates:result.candidates, transcript:result.transcript } }));
  }

  if (command === "status") {
    const { sources } = await loadSources();
    for (const s of Object.values(sources)) {
      log(`${(s.status || "unknown").padEnd(14)} ${(s.type || "-").padEnd(14)} ${s.url}`);
    }
    return 0;
  }

  if (command === "publish") {
    if (positional.length !== 1) {
      log("Usage: node scripts/pipeline.js publish <one-url> --documents=<concept.md[,other.md...]>");
      log("Manual publish requires an explicit source-to-document mapping; it never attributes the whole bundle to a source.");
      return 1;
    }
    let documents;
    try {
      documents = parsePublishDocuments(flags.documents);
    } catch (err) {
      log(`error: ${err.message}`);
      return 1;
    }
    const failures = await validateBundle();
    if (failures.length) {
      log("Bundle validation FAILED, nothing marked published:");
      for (const f of failures) {
        log(`  ${f.file}`);
        f.errors.forEach((e) => log(`    - ${e}`));
      }
      return 1;
    }
    const snapshot = await conceptSnapshot();
    const missing = documents.filter((d) => !Object.prototype.hasOwnProperty.call(snapshot, d));
    if (missing.length) {
      log(`error: --documents names concept files that do not exist: ${missing.join(", ")}`);
      return 1;
    }
    const u = positional[0];
    const rec = await markPublished(u, { documents });
    log(`published  ${rec.url}`);
    const indexed = await regenerateIndex();
    await appendLogEntry({
      command: "publish",
      bullets: [`* **Publication**: ${canonicalizeUrl(u)} → ${documents.join(", ")}`],
    });
    await appendRunLog({
      command: "publish",
      runner: "claude-code-session",
      sources_checked: 1,
      sources_skipped: [],
      sources_processed: [canonicalizeUrl(u)],
      documents_changed: documents.map((d) => `${d} (published)`),
      documents_by_source: { [canonicalizeUrl(u)]: documents },
      documents_in_bundle: Object.keys(snapshot).length,
      validation: "passed",
    });
    log(`\nbundle validated (${Object.keys(snapshot).length} documents), index.md regenerated from ${indexed}, log.md appended`);
    return 0;
  }

  if (command === "reindex") {
    const written = await regenerateIndex();
    log(`index.md regenerated from ${written} concept documents`);
    return 0;
  }

  let targets = [];
  if (command === "ingest") {
    targets = positional.map((u) => ({ url: u, type: flags.type || null }));
  } else if (command === "recheck") {
    const { sources } = await loadSources();
    targets = Object.values(sources).map((s) => ({ url: s.url, type: s.type || null }));
  } else {
    log("Usage: node scripts/pipeline.js <discover <topic>|ingest <url...>|publish <one-url> --documents=<concept.md,...>|recheck|reindex|status> [--type=...] [--runner=claude|manual]");
    return 1;
  }

  if (!targets.length) {
    log("Nothing to do: no sources given and none in state/sources.json");
    return 0;
  }

  const started = Date.now();
  return await withPipelineLock(() => runTargets(targets, { command, runner, started }));
}

process.exit(await main());
