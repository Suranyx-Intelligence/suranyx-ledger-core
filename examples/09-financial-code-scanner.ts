/**
 * Runnable Example 09 — Deterministic Financial Code Bug Scanner (FIN-001..FIN-010)
 * Run: npx tsx examples/09-financial-code-scanner.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatScanReportMarkdown,
  formatScanReportSarif,
  scanFinancialFiles,
} from "../src/scan/index.js";

const FIXTURES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "samples",
  "scan-fixtures"
);

const cleanReport = scanFinancialFiles([
  {
    filePath: "clean-billing.ts",
    content: fs.readFileSync(path.join(FIXTURES, "clean-billing.ts"), "utf8"),
  },
]);
console.log(
  `CLEAN_SCAN: findings=${cleanReport.totalFindings} errors=${cleanReport.errorCount} passedStrict=${cleanReport.passedStrict}`
);

const buggyReport = scanFinancialFiles([
  {
    filePath: "buggy-billing.ts",
    content: fs.readFileSync(path.join(FIXTURES, "buggy-billing.ts"), "utf8"),
  },
  {
    filePath: "buggy-schema.sql",
    content: fs.readFileSync(path.join(FIXTURES, "buggy-schema.sql"), "utf8"),
  },
]);
console.log(
  `BUGGY_SCAN: findings=${buggyReport.totalFindings} errors=${buggyReport.errorCount} warnings=${buggyReport.warningCount} suppressed=${buggyReport.suppressedCount} passedStrict=${buggyReport.passedStrict}`
);
console.log("\n" + formatScanReportMarkdown(buggyReport));

const sarif = JSON.parse(formatScanReportSarif(buggyReport, "0.3.0")) as {
  version: string;
  runs: Array<{ tool: { driver: { rules: unknown[] } }; results: unknown[] }>;
};
console.log(
  `\nSARIF_CHECK: version=${sarif.version} rules=${sarif.runs[0]!.tool.driver.rules.length} results=${sarif.runs[0]!.results.length}`
);
