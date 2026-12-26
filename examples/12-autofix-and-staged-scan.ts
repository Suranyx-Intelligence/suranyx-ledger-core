/**
 * Example 12 — Deterministic Safe Auto-Fixer (`FIN-004`, `FIN-002`, `FIN-007`, `FIN-008`)
 *
 * Run: npx tsx examples/12-autofix-and-staged-scan.ts
 */

import { autoFixFinancialFiles, autoFixFinancialSource } from "../src/scan/index.js";

const batch = autoFixFinancialFiles(
  [
    {
      filePath: "db/invoices.sql",
      content: [
        "CREATE TABLE invoices (",
        "  id TEXT PRIMARY KEY,",
        "  amount DOUBLE PRECISION NOT NULL,",
        "  tax_total FLOAT DEFAULT 0,",
        "  latitude FLOAT",
        ");",
        "",
      ].join("\n"),
    },
    {
      filePath: "src/billing.ts",
      content: [
        "export function serializeInvoice(rawAmount: string, invoiceNote: string, amountMinor: bigint) {",
        "  const amount = parseFloat(rawAmount);",
        "  const csvLine = `${invoiceNote},${amount}`;",
        "  const payload = JSON.stringify({ amountMinor });",
        "  return { amount, csvLine, payload };",
        "}",
        "",
      ].join("\n"),
    },
  ],
  { currency: "USD" }
);

console.log(
  `AUTOFIX_BATCH: filesScanned=${batch.filesScanned} filesChanged=${batch.filesChanged} applied=${batch.totalAppliedFixes} manual=${batch.totalManualFindings}`
);
console.log(batch.combinedDiff);

for (const res of batch.results) {
  const pass2 = autoFixFinancialSource(res.fixedSource, res.filePath, { currency: "USD" });
  console.log(`IDEMPOTENT[${res.filePath}]: changed=${pass2.changed} appliedCount=${pass2.appliedCount}`);
  if (pass2.changed || pass2.appliedCount !== 0) {
    throw new Error(`Auto-fix was not idempotent on ${res.filePath}`);
  }
}
