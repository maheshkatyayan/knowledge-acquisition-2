import matter from "gray-matter";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Two-layer validator.
 *
 * Layer 1 - OKF v0.1 conformance (spec section 9). The spec has exactly one hard
 * frontmatter rule: every concept document carries a non-empty `type`. Reserved
 * filenames `index.md` and `log.md` are not concept documents and are checked
 * separately. Everything else in the spec is soft guidance, and consumers are
 * required to tolerate missing optional fields and broken links.
 *
 * Layer 2 - this project's provenance extension. The spec permits producer-defined
 * keys, so `sources`, `confidence` and the inline citation tags are an extension
 * layered on top of a conformant bundle, not a redefinition of OKF. Layer 2 is
 * where "no unchecked AI output becomes fact" is actually enforced.
 *
 * Errors fail a document. Warnings are reported and do not.
 */

export const OKF_VERSION = "0.1";

// Spec section 3.1: these are reserved and are not concept documents.
export const RESERVED_FILENAMES = new Set(["index.md", "log.md"]);

// Layer 2 vocabulary.
const VALID_CONFIDENCE = ["high", "medium", "low"];
const VALID_SOURCE_TYPES = ["official-docs", "api-reference", "blog", "repo", "mcp-listing"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function isRealUrl(value) {
  try {
    const u = new URL(String(value));
    return (u.protocol === "https:" || u.protocol === "http:") && Boolean(u.hostname) && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/** Collect fact bullets from the Facts section, folding wrapped lines. */
function collectFacts(body) {
  const section = body.split(/^##\s*Facts\s*$/m)[1];
  if (section === undefined) return null;
  const upToNextH2 = section.split(/^##\s/m)[0];
  const facts = [];
  for (const line of upToNextH2.split("\n")) {
    const t = line.trim();
    if (t.startsWith("- ")) facts.push(t);
    else if (t && !t.startsWith("#") && facts.length) facts[facts.length - 1] += " " + t;
  }
  return facts;
}

export function validateOkfDocument(fileContent, filePath = "") {
  const errors = [];
  const warnings = [];
  const baseName = filePath ? path.basename(filePath) : "";

  let parsed;
  try {
    parsed = matter(fileContent);
  } catch (err) {
    return { valid: false, errors: [`Could not parse frontmatter: ${err.message}`], warnings };
  }
  const fm = parsed.data || {};
  const body = parsed.content || "";

  // ---------- Layer 1: OKF v0.1 conformance ----------

  if (!fileContent.trimStart().startsWith("---")) {
    errors.push("OKF v0.1 section 4: document must open with a YAML frontmatter block");
  }

  // The one hard rule.
  if (typeof fm.type !== "string" || fm.type.trim() === "") {
    errors.push('OKF v0.1 section 9: frontmatter must contain a non-empty "type" field');
  }

  // Recommended fields. Missing ones cannot fail a document per section 9.
  for (const field of ["title", "description", "timestamp"]) {
    if (fm[field] === undefined || fm[field] === "") {
      warnings.push(`OKF recommends a "${field}" field`);
    }
  }
  if (fm.timestamp !== undefined && !ISO_TIMESTAMP.test(String(fm.timestamp))) {
    errors.push(`"timestamp" must be ISO 8601, got "${fm.timestamp}"`);
  }
  if (fm.tags !== undefined && !Array.isArray(fm.tags)) {
    errors.push('"tags" must be a YAML list');
  }
  if (fm.resource !== undefined && !isRealUrl(fm.resource)) {
    errors.push(`"resource" must be a URI, got "${fm.resource}"`);
  }
  // Section 11: okf_version belongs in the bundle-root index.md, not per concept.
  if (fm.okf_version !== undefined) {
    warnings.push(
      'OKF v0.1 section 11 places "okf_version" in the bundle-root index.md only; remove it from concept frontmatter'
    );
  }
  if (baseName && RESERVED_FILENAMES.has(baseName)) {
    errors.push(`"${baseName}" is a reserved filename and must not be validated as a concept document`);
  }

  // ---------- Layer 2: provenance extension ----------

  if (fm.id !== undefined) {
    if (/[^a-z0-9-]/.test(String(fm.id))) errors.push(`"id" must be kebab-case, got "${fm.id}"`);
    if (baseName && fm.id !== baseName.replace(/\.md$/, "")) {
      errors.push(`Frontmatter "id" ("${fm.id}") must match filename ("${baseName}")`);
    }
  } else {
    errors.push('Missing required field "id"');
  }

  if (!VALID_CONFIDENCE.includes(fm.confidence)) {
    errors.push(`"confidence" must be one of ${VALID_CONFIDENCE.join(", ")}, got "${fm.confidence}"`);
  }

  const sourceKeys = new Set();
  if (!Array.isArray(fm.sources) || fm.sources.length === 0) {
    errors.push('"sources" must be a non-empty array');
  } else {
    fm.sources.forEach((s, i) => {
      if (!s || typeof s !== "object") {
        errors.push(`sources[${i}] must be a mapping`);
        return;
      }
      if (!s.key || !/^S\d+$/.test(String(s.key))) {
        errors.push(`sources[${i}] needs a "key" of the form S1, S2, ...`);
      } else {
        if (sourceKeys.has(s.key)) errors.push(`sources[${i}] duplicate key "${s.key}"`);
        sourceKeys.add(String(s.key));
      }
      // A source that is not a resolvable URL cannot be checked by a human, which
      // is the entire point of recording it.
      if (!isRealUrl(s.url)) errors.push(`sources[${i}] "url" must be a resolvable http(s) URL, got "${s.url}"`);
      if (!VALID_SOURCE_TYPES.includes(s.type)) {
        errors.push(`sources[${i}] invalid "type" "${s.type}" (one of ${VALID_SOURCE_TYPES.join(", ")})`);
      }
      if (typeof s.is_official !== "boolean") errors.push(`sources[${i}] needs boolean "is_official"`);
      if (!ISO_DATE.test(String(s.last_checked))) {
        errors.push(`sources[${i}] needs "last_checked" as YYYY-MM-DD`);
      }
    });
  }

  const facts = collectFacts(body);
  if (facts === null) {
    errors.push('Body must contain a "## Facts" section');
  } else if (facts.length === 0) {
    errors.push('"## Facts" section has no bullet points');
  } else {
    for (const fact of facts) {
      const tag = fact.match(/\[source:\s*([^,\]]+)\s*,\s*confidence:\s*(high|medium|low)\s*\]/i);
      if (!tag) {
        errors.push(`Fact missing "[source: S#, confidence: ...]" tag: "${fact.slice(0, 70)}"`);
        continue;
      }
      // Every cited key must resolve to a frontmatter source. This is what stops a
      // fact from carrying a vague label like "official docs" that traces nowhere.
      for (const key of tag[1].split("+").map((k) => k.trim())) {
        if (!sourceKeys.has(key)) {
          errors.push(`Fact cites unknown source key "${key}": "${fact.slice(0, 60)}"`);
        }
      }
    }
  }

  // Spec section 8 convention. The spec's own examples show this as an H1
  // ("# Citations"); this project's body convention uses H2 throughout, so
  // either level satisfies the intent.
  if (!/^#{1,2}\s*Citations\s*$/m.test(body)) {
    warnings.push('OKF section 8 recommends a "Citations" section listing the sources');
  }

  return { valid: errors.length === 0, errors, warnings };
}

/** Validate the bundle-root index.md against spec sections 6 and 11. */
export function validateIndex(fileContent) {
  const errors = [];
  const parsed = matter(fileContent);
  if (String(parsed.data?.okf_version) !== OKF_VERSION) {
    errors.push(`Bundle root index.md must declare okf_version: "${OKF_VERSION}" (spec section 11)`);
  }
  if (!/^#\s+\S/m.test(parsed.content)) {
    errors.push("index.md must group entries under at least one heading (spec section 6)");
  }
  if (!/^\*\s+\[[^\]]+\]\([^)]+\)\s+-\s+\S/m.test(parsed.content)) {
    errors.push('index.md entries must use "* [Title](url) - description" (spec section 6)');
  }
  return { valid: errors.length === 0, errors, warnings: [] };
}

/** Validate log.md against spec section 7. */
export function validateLog(fileContent) {
  const errors = [];
  if (!/^#\s+\S/m.test(fileContent)) errors.push("log.md needs a top-level heading");
  if (!/^##\s+\d{4}-\d{2}-\d{2}\s*$/m.test(fileContent)) {
    errors.push("log.md entries must be grouped under ISO date headings (spec section 7)");
  }
  return { valid: errors.length === 0, errors, warnings: [] };
}

async function validatePath(target) {
  const base = path.basename(target);
  const content = await readFile(target, "utf8");
  if (base === "index.md") return { label: target, ...validateIndex(content) };
  if (base === "log.md") return { label: target, ...validateLog(content) };
  return { label: target, ...validateOkfDocument(content, target) };
}

// `file://${process.argv[1]}` is not a valid URL on Windows (drive letter,
// backslashes), so this guard never matched there and `node
// scripts/validate-okf.js --bundle` silently validated nothing while exiting 0.
// pathToFileURL is the platform-correct way to build the comparison URL.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  let targets = args.filter((a) => !a.startsWith("--"));

  if (args.includes("--bundle") || targets.length === 0) {
    const dir = "knowledge/concepts";
    targets = (await readdir(dir)).filter((f) => f.endsWith(".md")).map((f) => path.join(dir, f));
    targets.unshift("knowledge/index.md", "knowledge/log.md");
  }

  let failed = 0;
  let warned = 0;
  for (const t of targets) {
    const r = await validatePath(t);
    if (r.valid) {
      console.log(`PASS  ${r.label}${r.warnings.length ? `  (${r.warnings.length} warning)` : ""}`);
    } else {
      failed++;
      console.error(`FAIL  ${r.label}`);
      r.errors.forEach((e) => console.error(`        ${e}`));
    }
    r.warnings.forEach((w) => {
      warned++;
      console.log(`      warning: ${w}`);
    });
  }
  console.log(`\n${targets.length} checked, ${targets.length - failed} passed, ${failed} failed, ${warned} warnings`);
  process.exit(failed ? 1 : 0);
}
