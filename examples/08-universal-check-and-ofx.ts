/**
 * Runnable Example 08 — Zero-Config Financial File Auditor & OFX/QFX Parser
 * Run: npx tsx examples/08-universal-check-and-ofx.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditFinancialFileContent,
  formatAuditReportMarkdown,
} from "../src/check/index.js";

const SAMPLES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "samples");

for (const file of ["stripe-balance-usd.csv", "generic-bank-usd.ofx", "duplicate-and-drift.csv"]) {
  const content = fs.readFileSync(path.join(SAMPLES_DIR, file), "utf8");
  const report = auditFinancialFileContent(content, file);
  console.log(
    `${file}: format=${report.detectedFormat} passedStrict=${report.passedStrict} drift=${report.totalDriftMinor.toString()}n duplicates=${report.duplicateCharges.length} dde=${report.securityScan.ddeThreats.length}`
  );
  if (file === "stripe-balance-usd.csv") {
    console.log("\n" + formatAuditReportMarkdown(report) + "\n");
  }
}
