/**
 * URL canonicalisation.
 *
 * Source identity is the canonical URL. Without this, the same page reached by
 * two different paths (locale prefix, trailing slash, tracking params) is stored
 * as two sources with the same content hash, and every downstream dedup decision
 * is already wrong before the Merger sees anything.
 *
 * This is deterministic and testable, so it belongs in code.
 */

// Locale segments that Amazon and most doc sites use as a prefix. Stripping them
// collapses /en-us/x and /x onto one identity.
const LOCALE_SEGMENT = /^[a-z]{2}(-[a-z]{2})?$/;

// Params that never change what the page says.
const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "ref", "ref_", "gclid", "fbclid", "mc_cid", "mc_eid", "_ga",
]);

export function canonicalizeUrl(input) {
  let u;
  try {
    u = new URL(String(input).trim());
  } catch {
    throw new Error(`Not a valid absolute URL: ${input}`);
  }

  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`Unsupported protocol "${u.protocol}" in ${input}`);
  }

  // http and https of the same page are the same page.
  u.protocol = "https:";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  u.hash = "";
  u.port = "";

  for (const p of [...u.searchParams.keys()]) {
    if (TRACKING_PARAMS.has(p)) u.searchParams.delete(p);
  }
  u.searchParams.sort();

  const segments = u.pathname.split("/").filter(Boolean);
  if (segments.length && LOCALE_SEGMENT.test(segments[0].toLowerCase())) {
    segments.shift();
  }
  u.pathname = "/" + segments.join("/");

  let out = u.toString();
  // Trailing slash carries no meaning for these sources.
  if (out.endsWith("/") && u.pathname !== "/") out = out.slice(0, -1);
  return out;
}

/** Filesystem-safe cache filename derived from the canonical URL. */
export function cacheKey(canonicalUrl) {
  const u = new URL(canonicalUrl);
  const path = u.pathname.replace(/^\/|\/$/g, "").replace(/[^a-zA-Z0-9]+/g, "-");
  const query = u.search ? "-" + u.search.slice(1).replace(/[^a-zA-Z0-9]+/g, "-") : "";
  return `${u.hostname}${path ? "-" + path : ""}${query}`.slice(0, 120);
}
