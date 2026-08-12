const TYPES = new Set(["official-docs", "api-reference", "blog", "repo", "mcp-listing"]);

export function parseScoutOutput(output) {
  const results = [];
  const seen = new Set();
  const re = /^\s*-\s*\[([^\]]+)\]\s+(https?:\/\/\S+)(?:\s+-\s+.*)?$/gm;
  let m;
  while ((m = re.exec(String(output || "")))) {
    const type = m[1].trim();
    const url = m[2].replace(/[),.;]+$/, "");
    if (!TYPES.has(type) || seen.has(url)) continue;
    seen.add(url);
    results.push({ url, type });
  }
  return results.slice(0, 8);
}

export const DISCOVERY_TYPES = [...TYPES];
