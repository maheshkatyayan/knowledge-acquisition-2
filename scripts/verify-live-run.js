#!/usr/bin/env node
/**
 * Reviewer-facing proof check. It never creates evidence; it only verifies that
 * the checked-in run log contains a real Claude-driven discovery/ingestion run.
 * Run it after executing `node scripts/pipeline.js discover ...` with Claude Code.
 */
import { loadRunLog } from "./state-store.js";

const { runs } = await loadRunLog();
const live = runs.filter((r) =>
  r.runner === "claude" &&
  r.command === "discover" &&
  r.sources_processed?.length > 0 &&
  r.discovery?.candidates?.length > 0
);

if (!live.length) {
  console.error("LIVE PROOF NOT FOUND");
  console.error("Run: node scripts/pipeline.js discover \"Amazon Ads\" --runner=claude");
  console.error("Then commit the resulting state/run-log.json and state/stage-transcripts/*.md.");
  process.exit(1);
}

const latest = live[live.length - 1];
console.log("LIVE PROOF FOUND");
console.log(`  timestamp: ${latest.timestamp}`);
console.log(`  candidates: ${latest.discovery.candidates.length}`);
console.log(`  processed: ${latest.sources_processed.length}`);
console.log(`  documents changed: ${latest.documents_changed?.length ?? 0}`);
console.log("  runner: claude");
