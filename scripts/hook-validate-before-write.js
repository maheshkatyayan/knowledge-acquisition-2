#!/usr/bin/env node
/**
 * PreToolUse hook: reject a malformed concept document before it lands on disk.
 *
 * Two things the previous version got wrong and this one does not:
 *
 * 1. Output contract. Current Claude Code reads `hookSpecificOutput.permissionDecision`
 *    from stdout, and on a bare exit code 2 it reads STDERR. Writing the reason to
 *    stdout and exiting 2 meant the agent could be blocked without ever being told
 *    why, so it could not follow publisher.md step 6 and retry.
 *
 * 2. Edit fragments. `Edit` and `MultiEdit` pass a fragment, not a whole file, so
 *    this hook cannot validate them. Rather than waving them through silently, it
 *    defers to the PostToolUse hook, which re-reads the finished file.
 */
import { validateOkfDocument } from "./validate-okf.js";

const CONCEPT_PATH = /knowledge[\\/]concepts[\\/][^\\/]+\.md$/;

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

function emit(decision, reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: decision,
        permissionDecisionReason: reason,
      },
    })
  );
  if (decision === "deny") {
    process.stderr.write(reason + "\n"); // exit-2 fallback path reads stderr
    process.exit(2);
  }
  process.exit(0);
}

const raw = await readStdin();
let payload;
try {
  payload = JSON.parse(raw || "{}");
} catch {
  emit("allow", "Unparseable hook payload; deferring to PostToolUse validation.");
}

const toolName = payload.tool_name || "";
const input = payload.tool_input || {};
const filePath = input.file_path || input.path || "";

if (!CONCEPT_PATH.test(filePath)) {
  emit("allow", "Not a concept document.");
}

if (toolName !== "Write") {
  emit("allow", `${toolName} passes a fragment, not a whole file; PostToolUse revalidates the result.`);
}

const content = input.content;
if (typeof content !== "string") {
  emit("deny", `Write to ${filePath} carried no content string.`);
}

const { valid, errors } = validateOkfDocument(content, filePath);
if (valid) {
  emit("allow", "OKF validation passed.");
} else {
  emit(
    "deny",
    `OKF validation failed for ${filePath}:\n` +
      errors.map((e) => `  - ${e}`).join("\n") +
      "\nFix per .claude/skills/okf-format/SKILL.md and retry."
  );
}
