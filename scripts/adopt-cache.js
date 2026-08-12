#!/usr/bin/env node
/**
 * Register a source whose normalized markdown is already in knowledge/raw-cache/.
 *
 * Why this exists: some sources cannot be fetched from every network. Amazon
 * returns HTTP 403 to datacenter IP ranges, so a machine that can reach GitHub
 * and PyPI may still be unable to reach advertising.amazon.com even though the
 * page is public. Rather than hand-editing state/sources.json (which is how a
 * registry stops matching reality), this recomputes the hash from the cached
 * file and writes the record the same way the fetcher would.
 *
 * The hash is derived from the cache, never typed in, so the record is always
 * consistent with the content the bundle was actually built from.
 *
 * Usage:
 *   node scripts/adopt-cache.js <url> --type=official-docs [--status=published]
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashContent } from "./hash-utils.js";
import { canonicalizeUrl, cacheKey } from "./url-canonical.js";
import { upsertSourceRecord, STATUS } from "./state-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const [rawUrl, ...rest] = process.argv.slice(2);
if (!rawUrl) {
  console.error("Usage: node scripts/adopt-cache.js <url> --type=<type> [--status=published]");
  process.exit(1);
}
const flags = Object.fromEntries(
  rest.filter((a) => a.startsWith("--")).map((a) => a.replace(/^--/, "").split("="))
);

const url = canonicalizeUrl(rawUrl);
const file = path.join(ROOT, "knowledge", "raw-cache", `${cacheKey(url)}.md`);

let content;
try {
  content = await readFile(file, "utf8");
} catch {
  console.error(`No cached markdown at ${path.relative(ROOT, file)}. Fetch the source first.`);
  process.exit(1);
}

const hash = hashContent(content);
const record = await upsertSourceRecord(url, {
  content_hash: hash,
  cache_file: path.relative(ROOT, file),
  status: flags.status === "published" ? STATUS.PUBLISHED : STATUS.FETCHED,
  ...(flags.type ? { type: flags.type } : {}),
  adopted_from_cache: true,
  last_fetched: flags.fetched || new Date().toISOString(),
  ...(flags.status === "published" ? { last_published: new Date().toISOString() } : {}),
});

console.log(JSON.stringify({ url, hash, status: record.status, cache_file: record.cache_file }, null, 2));
