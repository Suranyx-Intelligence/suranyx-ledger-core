/**
 * Example 14 — Pure-BigInt SaaS Metrics, QuickBooks IIF / Xero CSV Exports & Offline HTML Audit Certificate
 *
 * Run with: npx tsx examples/14-saas-metrics-exports-and-certificate.ts
 */

import { auditFinancialFileContent } from "../src/check/index.js";
import {
  HashChainedLedger,
  exportLedgerToQuickBooksIif,
  exportLedgerToXeroManualJournalCsv,
} from "../src/ledger/index.js";
import {
  calculateCashRunway,
  calculateMrrFromSubscriptions,
  calculateSaasGrowthMetrics,
} from "../src/metrics/index.js";
import {
  generateCheckAuditCertificateHtml,
  verifyAuditCertificateHtml,
} from "../src/report/index.js";

const mrr = calculateMrrFromSubscriptions(
  [
    { id: "s1", status: "active", amountMinor: 9_900n, billingInterval: "monthly", currency: "USD", customerId: "c1" },
    { id: "s2", status: "active", amountMinor: 120_000n, billingInterval: "annual", currency: "USD", customerId: "c2" },
    { id: "s3", status: "active", amountMinor: 30_000n, billingInterval: "quarterly", currency: "USD", customerId: "c3" },
    { id: "s4", status: "canceled", amountMinor: 50_000n, billingInterval: "monthly", currency: "USD", customerId: "c4" },
  ],
  "USD"
);

const growth = calculateSaasGrowthMetrics({
  currency: "USD",
  startingMrrMinor: 100_000_00n,
  newMrrMinor: 15_000_00n,
  expansionMrrMinor: 18_000_00n,
  contractionMrrMinor: 2_000_00n,
  churnedMrrMinor: 3_500_00n,
  startingCustomers: 100,
  churnedCustomers: 2,
});

const runway = calculateCashRunway({
  currency: "USD",
  cashBalanceMinor: 50_000_000n,
  monthlyGrossBurnMinor: 4_500_000n,
  monthlyRevenueMinor: 1_500_000n,
  netNewArrMinor: growth.netNewArrMinor,
});

const ledger = new HashChainedLedger();
ledger.post({
  idempotencyKey: "inv-2026-100",
  postedAtIso: "2026-12-01T00:00:00Z",
  description: "Enterprise annual subscription",
  reference: "INV-100",
  lines: [
    { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 120_000n, currency: "USD" },
    { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: 120_000n, currency: "USD" },
  ],
});

const iif = exportLedgerToQuickBooksIif(ledger.getEntries());
const xeroCsv = exportLedgerToXeroManualJournalCsv(ledger.getEntries());

const audit = auditFinancialFileContent(
  "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.80,usd,2026-12-01,Sub",
  "stripe-sample.csv"
);
const html = generateCheckAuditCertificateHtml(audit, { generatedLabel: "Example Run" });
const verified = verifyAuditCertificateHtml(html);

if (!iif.includes("!TRNS") || !xeroCsv.includes("*Narration") || !verified.valid) {
  throw new Error("Example 14 invariant failed.");
}

console.log(
  JSON.stringify(
    {
      mrr: mrr.formatted.mrr,
      arr: mrr.formatted.arr,
      excludedCount: mrr.excludedCount,
      nrr: growth.formatted.nrr,
      grr: growth.formatted.grr,
      quickRatio: growth.quickRatioLabel,
      runway: runway.runwayLabel,
      runwayStatus: runway.status,
      burnMultiple: runway.burnMultipleLabel,
      iifLines: iif.trim().split("\n").length,
      xeroRows: xeroCsv.trim().split("\n").length,
      certificateValid: verified.valid,
      certificateSha256Prefix: verified.expectedSha256?.slice(0, 16),
    },
    null,
    2
  )
);
