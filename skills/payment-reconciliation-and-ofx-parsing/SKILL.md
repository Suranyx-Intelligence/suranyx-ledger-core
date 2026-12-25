---
name: payment-reconciliation-and-ofx-parsing
description: Parse and reconcile bank statements, Stripe, PayPal, Wise Business, Revolut Business, ISO-20022 camt.053, and OFX/QFX 1.x/2.x exports with XXE defense, duplicate detection, and 0n balance conservation using @suranyx/ledger-core/check.
license: MIT
---

# Payment Reconciliation & OFX Parsing

Use this skill whenever you parse bank or payment-processor exports, build cash reconciliation pipelines, or guard against XXE/duplicate/drift anomalies.

## Anti-Patterns vs Exact Fixes

1. **Unprotected OFX/XML parsing.** Both OFX 1.x SGML and OFX 2.x XML must hard-reject `<!DOCTYPE` and `<!ENTITY` payloads (`OFX_XXE_BLOCKED`) and enforce payload byte limits.
2. **Double-counting retried or reversed rows.** Exclude `PENDING`, `FAILED`, `REVERTED`, and `DECLINED` statuses from posted totals and detect duplicate charges via BOTH transaction ID (`FITID` / `id`) and `(date, currency, amountMinor, description)` signatures.
3. **Skipping conservation proofs.** Assert `opening + inflows - outflows === closing` (`LEDGERBAL`) and `amount - fee === net` (`Stripe`) or `gross + fee === net` (`PayPal`) down to `0n` drift.

## Reference Snippet

```ts
import {
  auditFinancialFileContent,
  formatAuditReportMarkdown,
} from "@suranyx/ledger-core/check";

const report = auditFinancialFileContent(rawExportText, "stripe-payouts.csv");
if (!report.passedStrict) {
  console.error(formatAuditReportMarkdown(report));
  process.exitCode = 1;
}
```

## CLI Gate

```bash
npx -y @suranyx/ledger-core check ./exports/bank-statement.ofx --strict
```
