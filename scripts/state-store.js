import { readFile, writeFile, mkdir, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonicalizeUrl } from "./url-canonical.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SOURCES_PATH = path.join(ROOT, "state", "sources.json");
const RUNLOG_PATH = path.join(ROOT, "state", "run-log.json");
const LOCK_PATH = path.join(ROOT, "state", ".lock");

/**
 * Advisory mutex for the read-modify-write cycle on state/*.json.
 *
 * Two `pipeline.js` runs invoked at once each do loadSources -> mutate -> saveSources.
 * Without serializing that cycle, the second save can overwrite the first's update with
 * a stale copy it read before the first save landed, silently dropping a record. A
 * directory `mkdir` is atomic on every platform this runs on (unlike an O_EXCL file open,
 * which behaves inconsistently across some network filesystems), so it doubles as the lock.
 * A lock older than the timeout is assumed to be left by a crashed process and broken.
 */
async function withLock(fn) {
  const start = Date.now();
  const timeoutMs = 10_000;
  for (;;) {
    try {
      await mkdir(LOCK_PATH);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      if (Date.now() - start > timeoutMs) {
        try {
          const st = await stat(LOCK_PATH);
          if (Date.now() - st.mtimeMs > timeoutMs) {
            await rmdir(LOCK_PATH);
            continue;
          }
        } catch {
          continue; // lock disappeared between the failed mkdir and this stat; retry
        }
        throw new Error(`Timed out waiting for state lock at ${LOCK_PATH}`);
      }
      await new Promise((r) => setTimeout(r, 15 + Math.random() * 25));
    }
  }
  try {
    return await fn();
  } finally {
    await rmdir(LOCK_PATH).catch(() => {});
  }
}

/**
 * Source lifecycle. A source is only skippable on a re-run once it reaches
 * `published`. Anything else means the pipeline did not finish for that source,
 * so the next run must pick it up again even if the content hash matches.
 */
export const STATUS = {
  FETCHED: "fetched",              // content retrieved, agent stages not done
  AWAITING_AGENT: "awaiting-agent", // handed to the agent stages, not yet published
  PUBLISHED: "published",           // facts merged into the bundle, safe to skip
  FETCH_FAILED: "fetch-failed",     // network or HTTP error, recorded not swallowed
};

async function readJson(filePath, fallback) {
  await mkdir(path.dirname(filePath), { recursive: true });
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

export async function loadSources() {
  return readJson(SOURCES_PATH, { sources: {} });
}

export async function saveSources(data) {
  await writeFile(SOURCES_PATH, JSON.stringify(data, null, 2) + "\n");
}

export async function getSourceRecord(url) {
  const key = canonicalizeUrl(url);
  const data = await loadSources();
  return data.sources[key] || null;
}

/**
 * Insert or update a source record, keyed by canonical URL.
 *
 * Callers pass only the fields they mean to change. Notably, `last_fetched` is
 * NOT written here on an unchanged fetch: a run that discovers nothing new must
 * leave state byte-identical, otherwise "safe to re-run" is unprovable because
 * every run dirties the file.
 *
 * The load-mutate-save cycle runs inside `withLock` so two runs racing each other
 * can't drop one's update by both reading before either writes.
 */
export async function upsertSourceRecord(url, record) {
  return withLock(async () => {
    const key = canonicalizeUrl(url);
    const data = await loadSources();
    data.sources[key] = { ...(data.sources[key] || {}), ...record, url: key };
    await saveSources(data);
    return data.sources[key];
  });
}

export async function markPublished(url, { documents = [] } = {}) {
  return upsertSourceRecord(url, {
    status: STATUS.PUBLISHED,
    last_published: new Date().toISOString(),
    contributed_documents: documents,
  });
}

/**
 * Append one entry per pipeline run. Called by scripts/pipeline.js, so the run
 * log is program output rather than a hand-written claim about what happened.
 * Locked for the same reason as `upsertSourceRecord`: two concurrent runs each
 * appending must not race a read-modify-write and drop one run's entry.
 */
export async function appendRunLog(entry) {
  return withLock(async () => {
    const data = await readJson(RUNLOG_PATH, { runs: [] });
    const run = { timestamp: new Date().toISOString(), ...entry };
    data.runs.push(run);
    await writeFile(RUNLOG_PATH, JSON.stringify(data, null, 2) + "\n");
    return run;
  });
}

export async function loadRunLog() {
  return readJson(RUNLOG_PATH, { runs: [] });
}

// See fetch-source.js for why this can't be a template-literal file:// URL.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cmd = process.argv[2];
  if (cmd === "list") {
    const { sources } = await loadSources();
    const rows = Object.values(sources);
    if (!rows.length) console.log("No sources ingested yet.");
    for (const r of rows) {
      console.log(
        `${(r.status || "unknown").padEnd(14)} ${(r.type || "-").padEnd(14)} ${r.url}`
      );
    }
  } else if (cmd === "runs") {
    const { runs } = await loadRunLog();
    for (const r of runs) {
      console.log(
        `${r.timestamp}  checked=${r.sources_checked ?? "-"} skipped=${r.sources_skipped?.length ?? 0} processed=${r.sources_processed?.length ?? 0} docs_changed=${r.documents_changed?.length ?? 0}`
      );
    }
  } else {
    console.log("Usage: node scripts/state-store.js <list|runs>");
  }
}
