#!/usr/bin/env node
/**
 * Pipeline Health Monitoring
 *
 * Provides comprehensive health checks for the knowledge acquisition pipeline
 * including source status, validation results, and system diagnostics.
 */

import { loadSources } from "./state-store.js";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONCEPTS = path.join(ROOT, "knowledge", "concepts");

/**
 * Health check result structure
 */
function healthCheck(status, message, details = {}) {
  return { status, message, details, timestamp: new Date().toISOString() };
}

/**
 * Check source registry health
 */
async function checkSourceHealth() {
  try {
    const { sources } = await loadSources();
    const sourceUrls = Object.keys(sources);

    if (sourceUrls.length === 0) {
      return healthCheck("warning", "No sources registered in the system");
    }

    const statusCounts = {
      published: 0,
      fetched: 0,
      awaiting_agent: 0,
      fetch_failed: 0,
    };

    const issues = [];
    const staleSources = [];

    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    for (const [url, source] of Object.entries(sources)) {
      statusCounts[source.status] = (statusCounts[source.status] || 0) + 1;

      // Check for stale sources (published but not checked in over a week)
      if (source.status === "published" && source.last_fetched) {
        const lastFetched = new Date(source.last_fetched);
        if (lastFetched < weekAgo) {
          staleSources.push({ url, lastFetched });
        }
      }

      // Check for sources with errors
      if (source.last_error) {
        issues.push({ url, error: source.last_error });
      }

      // Check for sources stuck in intermediate states
      if (source.status === "awaiting_agent" || source.status === "fetched") {
        const lastUpdated = new Date(source.last_fetched || source.last_attempted);
        if (lastUpdated < weekAgo) {
          issues.push({ url, status: source.status, reason: "Stuck in intermediate state" });
        }
      }
    }

    const health = issues.length === 0 && staleSources.length < sourceUrls.length / 2;
    return healthCheck(
      health ? "healthy" : "warning",
      `Source registry: ${sourceUrls.length} sources, ${statusCounts.published} published`,
      {
        totalSources: sourceUrls.length,
        statusCounts,
        issues: issues.slice(0, 5), // Limit to first 5 issues
        staleSources: staleSources.slice(0, 5),
        issuesCount: issues.length,
        staleCount: staleSources.length,
      }
    );
  } catch (error) {
    return healthCheck("error", `Failed to check source health: ${error.message}`);
  }
}

/**
 * Check concept documents health
 */
async function checkConceptHealth() {
  try {
    const files = (await readdir(CONCEPTS)).filter((f) => f.endsWith(".md"));

    if (files.length === 0) {
      return healthCheck("warning", "No concept documents found");
    }

    // Check for basic document structure issues
    const issues = [];
    let validDocuments = 0;

    for (const file of files) {
      const content = await readFile(path.join(CONCEPTS, file), "utf8");

      // Check for frontmatter
      if (!content.startsWith("---")) {
        issues.push({ file, issue: "Missing frontmatter" });
        continue;
      }

      // Check for basic OKF structure
      const hasType = content.includes("type:");
      const hasSources = content.includes("sources:");
      const hasId = content.includes("id:");

      if (!hasType || !hasSources || !hasId) {
        issues.push({ file, issue: "Missing required frontmatter fields" });
      } else {
        validDocuments++;
      }
    }

    const health = issues.length === 0;
    return healthCheck(
      health ? "healthy" : "warning",
      `Concept documents: ${validDocuments}/${files.length} valid`,
      {
        totalDocuments: files.length,
        validDocuments,
        issues: issues.slice(0, 5),
        issuesCount: issues.length,
      }
    );
  } catch (error) {
    return healthCheck("error", `Failed to check concept health: ${error.message}`);
  }
}

/**
 * Check pipeline scripts availability
 */
async function checkScriptsHealth() {
  try {
    const scriptsDir = path.join(ROOT, "scripts");
    const requiredScripts = [
      "pipeline.js",
      "fetch-source.js",
      "validate-okf.js",
      "generate-index.js",
      "state-store.js",
      "url-canonical.js",
      "hash-utils.js",
    ];

    const missingScripts = [];
    for (const script of requiredScripts) {
      try {
        await readFile(path.join(scriptsDir, script), "utf8");
      } catch {
        missingScripts.push(script);
      }
    }

    if (missingScripts.length > 0) {
      return healthCheck(
        "error",
        `Missing required scripts: ${missingScripts.join(", ")}`,
        { missingScripts }
      );
    }

    return healthCheck("healthy", "All required scripts are available");
  } catch (error) {
    return healthCheck("error", `Failed to check scripts health: ${error.message}`);
  }
}

/**
 * Overall pipeline health assessment
 */
async function getPipelineHealth() {
  const results = {
    overall: "unknown",
    timestamp: new Date().toISOString(),
    checks: {},
  };

  const checks = [
    { name: "sources", fn: checkSourceHealth },
    { name: "concepts", fn: checkConceptHealth },
    { name: "scripts", fn: checkScriptsHealth },
  ];

  let criticalIssues = 0;
  let warnings = 0;

  for (const { name, fn } of checks) {
    try {
      const result = await fn();
      results.checks[name] = result;

      if (result.status === "error") criticalIssues++;
      else if (result.status === "warning") warnings++;
    } catch (error) {
      results.checks[name] = healthCheck("error", `Check failed: ${error.message}`);
      criticalIssues++;
    }
  }

  // Determine overall health
  if (criticalIssues > 0) {
    results.overall = "critical";
  } else if (warnings > 0) {
    results.overall = "warning";
  } else {
    results.overall = "healthy";
  }

  results.summary = {
    totalChecks: checks.length,
    criticalIssues,
    warnings,
    healthy: checks.length - criticalIssues - warnings,
  };

  return results;
}

/**
 * Format health report for console output
 */
function formatHealthReport(health) {
  const statusColors = {
    healthy: "✅",
    warning: "⚠️",
    error: "❌",
    critical: "🚨",
  };

  console.log(`\n🏥 Pipeline Health Report - ${health.timestamp}`);
  console.log(`Overall Status: ${statusColors[health.overall]} ${health.overall.toUpperCase()}`);
  console.log(`\nSummary:`);
  console.log(`  Total Checks: ${health.summary.totalChecks}`);
  console.log(`  Healthy: ${statusColors.healthy} ${health.summary.healthy}`);
  console.log(`  Warnings: ${statusColors.warning} ${health.summary.warnings}`);
  console.log(`  Critical: ${statusColors.critical} ${health.summary.criticalIssues}`);

  console.log(`\nDetailed Checks:`);
  for (const [name, check] of Object.entries(health.checks)) {
    console.log(`  ${statusColors[check.status]} ${name}: ${check.message}`);
    if (check.details && Object.keys(check.details).length > 0) {
      for (const [key, value] of Object.entries(check.details)) {
        if (Array.isArray(value) && value.length > 0) {
          console.log(`    ${key}: ${value.length} items`);
        } else if (typeof value === "number") {
          console.log(`    ${key}: ${value}`);
        }
      }
    }
  }

  console.log(`\n`);
}

// CLI interface - run health check when called directly
const args = process.argv.slice(2);
const format = args.includes("--json") ? "json" : "text";

getPipelineHealth()
  .then((health) => {
    if (format === "json") {
      console.log(JSON.stringify(health, null, 2));
    } else {
      formatHealthReport(health);
    }

    // Exit with appropriate code
    process.exit(health.overall === "critical" ? 1 : 0);
  })
  .catch((error) => {
    console.error(`Health check failed: ${error.message}`);
    process.exit(1);
  });

export { getPipelineHealth, checkSourceHealth, checkConceptHealth, healthCheck };