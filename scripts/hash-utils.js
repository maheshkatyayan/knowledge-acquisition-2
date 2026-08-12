import { createHash } from "node:crypto";

/**
 * Hash the normalized text of a source, not its raw bytes.
 *
 * A page that re-renders with different whitespace has not changed. Hashing raw
 * bytes would report a change on every fetch and defeat skip-if-unchanged.
 */
export function hashContent(text) {
  const normalized = String(text).replace(/\s+/g, " ").trim();
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
