import path from "node:path";

/**
 * Parse the explicit document list required by the manual publish close-out.
 * Provenance must never be inferred as "every document in the bundle".
 * Each entry is a concept filename, not an arbitrary filesystem path.
 */
export function parsePublishDocuments(value) {
  if (!value || !String(value).trim()) {
    throw new Error("manual publish requires --documents=<concept.md[,other.md...]>");
  }

  const docs = [...new Set(String(value)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean))];

  if (!docs.length) throw new Error("--documents must contain at least one concept filename");

  for (const doc of docs) {
    if (path.basename(doc) !== doc || !doc.endsWith(".md") || doc === ".md") {
      throw new Error(`invalid concept filename "${doc}"; use a filename such as api-authentication.md`);
    }
  }

  return docs;
}
