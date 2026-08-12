import fetch from "node-fetch";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hashContent } from "./hash-utils.js";
import { canonicalizeUrl, cacheKey } from "./url-canonical.js";
import { getSourceRecord, upsertSourceRecord, STATUS } from "./state-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "knowledge", "raw-cache");

const turndown = new TurndownService({ headingStyle: "atx" });

/**
 * Return only the changed line ranges between two normalized source snapshots.
 * The fetch still retrieves the current page, but an update does not hand the
 * entire unchanged document back to the fuzzy stages. This keeps re-extraction
 * focused on the evidence that actually changed.
 */
export function changedSections(previous, current) {
  const oldLines = String(previous || "").split("\n");
  const newLines = String(current || "").split("\n");
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix &&
         oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++;
  if (prefix === oldLines.length && prefix === newLines.length) return [];
  const start = Math.max(0, prefix - 2);
  const end = Math.min(newLines.length, newLines.length - suffix + 2);
  return [{ startLine: start + 1, endLine: end, text: newLines.slice(start, end).join("\n") }];
}

export function htmlToMarkdown(raw) {
  const $ = cheerio.load(raw);
  $("script, style, nav, footer, noscript, svg, header, aside").remove();
  // Analytics beacons embed a fresh per-request session id in the image URL
  // itself, so the same, unchanged page hashes differently on every fetch.
  // That is not a content change and must not look like one.
  $('img[src*="fls-na.amazon.com"], img[src*="/uedata"]').remove();
  const body = $("main").length ? $("main").html() : $("body").html();
  return turndown.turndown(body || "");
}

export function jsonToMarkdown(raw) {
  // Package registries (npm, PyPI) serve JSON. The long-form description field
  // is the part that carries knowledge; the rest is release plumbing.
  const data = JSON.parse(raw);
  const info = data.info || data;
  const parts = [];
  if (info.name) parts.push(`# ${info.name}`);
  if (info.summary || info.description_short) parts.push(String(info.summary || info.description_short));
  if (info.version) parts.push(`Version: ${info.version}`);
  if (info.license) parts.push(`License: ${info.license}`);
  if (info.requires_python) parts.push(`Requires Python: ${info.requires_python}`);
  if (typeof info.description === "string") parts.push(info.description);
  return parts.join("\n\n");
}

/**
 * Retry configuration for specific error types
 */
const RETRY_CONFIG = {
  'HTTP 403': { maxRetries: 3, retryDelayMs: 2000, useCacheFallback: true },
  'HTTP 429': { maxRetries: 2, retryDelayMs: 5000, useCacheFallback: false },
  'network:': { maxRetries: 2, retryDelayMs: 1000, useCacheFallback: false },
};

/**
 * Sleep for a specified duration
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * A source we could not reach has not changed; we simply do not know.
 *
 * Demoting an already-published source to `fetch-failed` on a transient network
 * error would be wrong twice: it discards a known-good state on no evidence, and
 * it dirties sources.json on every run, which destroys the "run it twice and
 * nothing changes" guarantee. Failures against a published source are recorded in
 * the run log instead, which is append-only and is meant to grow.
 */
async function recordFailure(url, reason, existing, type, attemptNumber = 0) {
  // Check if this error type has retry configuration
  const retryConfig = Object.entries(RETRY_CONFIG).find(([key]) => reason.includes(key));

  if (retryConfig && attemptNumber < retryConfig[1].maxRetries) {
    const retryDelay = retryConfig[1].retryDelayMs * (attemptNumber + 1); // Exponential backoff
    console.log(`  ⏳ Retrying after ${retryDelay}ms (attempt ${attemptNumber + 1}/${retryConfig[1].maxRetries})`);
    await sleep(retryDelay);
    return { shouldRetry: true, attemptNumber: attemptNumber + 1 };
  }

  // If we've exhausted retries or this error type isn't retryable
  if (existing && existing.status === STATUS.PUBLISHED) {
    return { shouldRetry: false, canUseCache: true };
  }

  await upsertSourceRecord(url, {
    status: STATUS.FETCH_FAILED,
    last_error: reason,
    last_attempted: new Date().toISOString(),
    ...(type ? { type } : {}),
  });

  return { shouldRetry: false, canUseCache: retryConfig?.[1]?.useCacheFallback || false };
}

/**
 * Fetch one source and report whether it changed.
 *
 * Returns { canonicalUrl, content, hash, unchanged, status, cacheFile }.
 *
 * `unchanged` is true only when the hash matches AND the stored record reached
 * `published`. A source whose previous run died after fetching is reported as
 * changed so the pipeline retries it, rather than being skipped forever.
 */
export async function fetchSource(rawUrl, { type = null, timeoutMs = 30000 } = {}) {
  const url = canonicalizeUrl(rawUrl);
  const existing = await getSourceRecord(url);

  let attemptNumber = 0;
  let maxAttempts = 1;

  while (attemptNumber < maxAttempts) {
    let res;
    try {
      res = await fetch(url, {
        headers: {
          "User-Agent": "amazon-ads-kb/1.0 (knowledge acquisition pipeline)",
          Accept: "text/html,application/json,text/markdown,*/*",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const failureResult = await recordFailure(url, `network: ${err.message}`, existing, type, attemptNumber);
      if (failureResult.shouldRetry) {
        attemptNumber = failureResult.attemptNumber;
        maxAttempts = failureResult.attemptNumber + 1;
        continue;
      }
      if (failureResult.canUseCache && existing?.cache_file) {
        console.log(`  📦 Using cache due to fetch failure: ${url}`);
        return { canonicalUrl: url, content: await readCached(url), hash: existing.content_hash, unchanged: true, status: existing.status, cacheFile: existing.cache_file, fromCache: true };
      }
      throw new Error(`Fetch failed for ${url}: ${err.message}`);
    }

    if (!res.ok) {
      const failureResult = await recordFailure(url, `HTTP ${res.status}`, existing, type, attemptNumber);
      if (failureResult.shouldRetry) {
        attemptNumber = failureResult.attemptNumber;
        maxAttempts = failureResult.attemptNumber + 1;
        continue;
      }
      if (failureResult.canUseCache && existing?.cache_file) {
        console.log(`  📦 Using cache due to HTTP ${res.status}: ${url}`);
        return { canonicalUrl: url, content: await readCached(url), hash: existing.content_hash, unchanged: true, status: existing.status, cacheFile: existing.cache_file, fromCache: true };
      }
      throw new Error(`Fetch failed for ${url}: HTTP ${res.status}`);
    }

    const contentType = res.headers.get("content-type") || "";
    const raw = await res.text();

    let markdown;
    if (contentType.includes("json") || raw.trimStart().startsWith("{")) {
      markdown = jsonToMarkdown(raw);
    } else if (contentType.includes("html") || raw.trimStart().startsWith("<")) {
      markdown = htmlToMarkdown(raw);
    } else {
      markdown = raw;
    }

    const hash = hashContent(markdown);
    const unchanged = Boolean(
      existing && existing.content_hash === hash && existing.status === STATUS.PUBLISHED
    );

    await mkdir(CACHE_DIR, { recursive: true });
    const cacheFile = path.join(CACHE_DIR, `${cacheKey(url)}.md`);
    let previousContent = null;
    if (existing?.content_hash && !unchanged) {
      try { previousContent = await readFile(cacheFile, "utf8"); } catch {}
    }

    if (unchanged) {
      // Deliberately no writes. A no-op run must leave the working tree clean,
      // which is what makes "run it twice" a checkable claim rather than a promise.
      return { canonicalUrl: url, content: markdown, hash, unchanged: true, status: existing.status, cacheFile, changedSections: [] };
    }

    await writeFile(cacheFile, markdown, "utf8");
    const record = await upsertSourceRecord(url, {
      content_hash: hash,
      last_fetched: new Date().toISOString(),
      status: STATUS.FETCHED,
      cache_file: path.relative(ROOT, cacheFile),
      ...(type ? { type } : {}),
      ...(existing?.content_hash && existing.content_hash !== hash
        ? { previous_hash: existing.content_hash }
        : {}),
    });

    return {
      canonicalUrl: url,
      content: markdown,
      hash,
      unchanged: false,
      status: record.status,
      cacheFile,
      isUpdate: Boolean(existing?.content_hash),
      changedSections: previousContent === null ? [] : changedSections(previousContent, markdown),
    };
  }
}

export async function readCached(url) {
  const file = path.join(CACHE_DIR, `${cacheKey(canonicalizeUrl(url))}.md`);
  return readFile(file, "utf8");
}

// `file://${process.argv[1]}` is not a valid URL on Windows (drive letter,
// backslashes), so this never matched there and the CLI block silently did
// nothing. pathToFileURL is the platform-correct way to build it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.argv[2];
  if (!url) {
    console.error("Usage: node scripts/fetch-source.js <url> [--type=official-docs|blog|repo|mcp-listing]");
    process.exit(1);
  }
  const typeArg = process.argv.find((a) => a.startsWith("--type="));
  try {
    const r = await fetchSource(url, { type: typeArg ? typeArg.split("=")[1] : null });
    console.log(
      JSON.stringify(
        {
          canonicalUrl: r.canonicalUrl,
          hash: r.hash,
          unchanged: r.unchanged,
          status: r.status,
          cacheFile: path.relative(ROOT, r.cacheFile),
          bytes: r.content.length,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
