/**
 * @suranyx/ledger-core/scan — Report Formatters (Text, JSON, GitHub PR Markdown, SARIF 2.1.0)
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads.
 */

import type { FinancialCodeScanReport } from "./codeScanner.js";
import { FINANCIAL_SCAN_RULES } from "./rules.js";

const SARIF_SCHEMA_URL =
  "https://json.schemastore.org/sarif-2.1.0.json";
const DOCS_BASE_URL =
  "https://github.com/Suranyx-Intelligence/suranyx-ledger-core#readme";

/**
 * Formats a scan report cleanly for terminal inspection, grouped by file.
 */
export function formatScanReportText(report: FinancialCodeScanReport): string {
  const lines: string[] = [
    "====================================================================",
    `@suranyx/ledger-core scan — ${report.passedStrict ? "PASS" : "FAIL"}`,
    "====================================================================",
    `Files scanned    : ${report.filesScanned}`,
    `Findings         : total=${report.totalFindings} (errors=${report.errorCount}, warnings=${report.warningCount}, suppressed=${report.suppressedCount})`,
  ];

  if (report.findings.length === 0) {
    lines.push("Result           : 0 financial engineering bugs detected.");
    return lines.join("\n");
  }

  const grouped = new Map<string, typeof report.findings[number][]>();
  for (const f of report.findings) {
    const arr = grouped.get(f.filePath) ?? [];
    arr.push(f);
    grouped.set(f.filePath, arr);
  }

  for (const [filePath, items] of grouped.entries()) {
    lines.push("", filePath);
    for (const item of items) {
      lines.push(
        `  ${item.line}:${item.column}  ${item.severity.toUpperCase().padEnd(7)} ${item.ruleId}  ${item.message}`
      );
      if (item.snippet) {
        lines.push(`           code: ${item.snippet}`);
      }
      lines.push(`           fix : ${item.fix}`);
    }
  }
  return lines.join("\n");
}

/**
 * Formats a scan report as deterministic JSON (zero BigInt values).
 */
export function formatScanReportJson(report: FinancialCodeScanReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Formats a scan report as ready-to-paste GitHub PR / Step Summary Markdown.
 */
export function formatScanReportMarkdown(report: FinancialCodeScanReport): string {
  const verdict = report.passedStrict ? "PASS" : "FAIL";
  const lines: string[] = [
    `### ${verdict} — Suranyx Financial Code Scan`,
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Files scanned | ${report.filesScanned} |`,
    `| Errors | ${report.errorCount} |`,
    `| Warnings | ${report.warningCount} |`,
    `| Suppressed | ${report.suppressedCount} |`,
  ];

  const ruleKeys = Object.keys(report.byRule).sort();
  if (ruleKeys.length > 0) {
    lines.push("", "| Rule | Count |", "|---|---|");
    for (const key of ruleKeys) {
      lines.push(`| \`${key}\` | ${report.byRule[key]} |`);
    }
  }

  if (report.findings.length > 0) {
    lines.push("", "| Location | Severity | Rule | Finding |", "|---|---|---|---|");
    for (const f of report.findings) {
      const safeMsg = f.message.replace(/\|/g, "\\|");
      lines.push(`| \`${f.filePath}:${f.line}:${f.column}\` | \`${f.severity}\` | \`${f.ruleId}\` | ${safeMsg} |`);
    }
  }

  return lines.join("\n");
}

/**
 * Formats a scan report as valid SARIF 2.1.0 for native GitHub Security Code Scanning upload.
 */
export function formatScanReportSarif(
  report: FinancialCodeScanReport,
  toolVersion = "0.3.0"
): string {
  const sarif = {
    $schema: SARIF_SCHEMA_URL,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "@suranyx/ledger-core/scan",
            informationUri: DOCS_BASE_URL,
            version: toolVersion,
            rules: FINANCIAL_SCAN_RULES.map((rule) => ({
              id: rule.id,
              name: rule.title,
              shortDescription: { text: rule.shortDescription },
              fullDescription: { text: rule.fullDescription },
              help: { text: rule.fix },
              helpUri: `${DOCS_BASE_URL}#${rule.docsAnchor}`,
              defaultConfiguration: {
                level: rule.severity === "error" ? "error" : "warning",
              },
            })),
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.ruleId,
          level: f.severity === "error" ? "error" : "warning",
          message: { text: `${f.message} Fix: ${f.fix}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.filePath },
                region: {
                  startLine: f.line,
                  startColumn: f.column,
                },
              },
            },
          ],
        })),
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}
