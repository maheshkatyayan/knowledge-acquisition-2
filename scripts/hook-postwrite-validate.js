#!/usr/bin/env node
/**
 * PostToolUse hook: re-read the finished file and validate it.
 *
 * This is the half the PreToolUse hook structurally cannot do. Edit and MultiEdit
 * pass fragments, so the only way to know whether the resulting document is valid
 * is to look at it after the write. If it is invalid, the file is reverted to its
 * previous committed state where one exists. Where none exists (a brand-new,
 * untracked file made invalid via Edit rather than Write), there is no prior
 * state to revert to, so the file is deleted instead: an invalid document must
 * never rest in `knowledge/concepts/`, and "left in place for a human to clean
 * up" is not that guarantee.
 */
import { readFile, unlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { validateOkfDocument } from "./validate-okf.js";

const CONCEPT_PATH = /knowledge[\\/]concepts[\\/][^\\/]+\.md$/;

function readStdin() {
  return new Promise((resolve) => {
    let d = "";
    process.stdin.on("data", (c) => (d += c));
    process.stdin.on("end", () => resolve(d));
    process.stdin.on("error", () => resolve(""));
  });
}

const raw = await readStdin();
let payload = {};
try {
  payload = JSON.parse(raw || "{}");
} catch {
  process.exit(0);
}

const filePath = payload.tool_input?.file_path || payload.tool_input?.path || "";
if (!CONCEPT_PATH.test(filePath)) process.exit(0);

let content;
try {
  content = await readFile(filePath, "utf8");
} catch {
  process.exit(0);
}

const { valid, errors } = validateOkfDocument(content, filePath);
if (valid) process.exit(0);

let reverted = false;
let deleted = false;
try {
  // cwd matters: the hook receives whatever path Claude Code's tool_input carried
  // (absolute in tests, project-relative in a real session), and `git checkout`
  // resolves the repo root by walking up from cwd, not from the pathspec. Running
  // it from the file's own directory works for both cases.
  execFileSync("git", ["checkout", "--", path.basename(filePath)], {
    cwd: path.dirname(filePath),
    stdio: "ignore",
  });
  reverted = true;
} catch {
  // Untracked, or no git repo at all: there is no prior committed version to
  // revert to. Delete it rather than leaving an invalid document on disk.
  try {
    await unlink(filePath);
    deleted = true;
  } catch {
    // Already gone; nothing further to do.
  }
}

const reason =
  `OKF validation failed AFTER writing ${filePath}:\n` +
  errors.map((e) => `  - ${e}`).join("\n") +
  (reverted
    ? "\nThe file was reverted to its last committed state. Re-apply the change as a full valid document."
    : deleted
    ? "\nThe file had no committed version to revert to, so it was deleted. Recreate it as a full valid document with Write."
    : "\nThe file could not be reverted or deleted; it may require manual cleanup.");

process.stderr.write(reason + "\n");
process.exit(2);
