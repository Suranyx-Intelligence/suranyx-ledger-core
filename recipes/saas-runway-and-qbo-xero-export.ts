/**
 * Production Recipe 5: Pure-BigInt SaaS Runway, QuickBooks .iif / Xero .csv Exports & SHA-256 Audit Certificate
 *
 * Run locally:
 *   npx tsx recipes/saas-runway-and-qbo-xero-export.ts
 * Verify zero scanner findings:
 *   npx -y @suranyx/ledger-core scan recipes --strict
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
    { id: "sub_01", status: "active", amountMinor: 49_900n, billingInterval: "monthly", currency: "USD", customerId: "cust_a" },
    { id: "sub_02", status: "active", amountMinor: 120_000n, billingInterval: "quarterly", currency: "USD", customerId: "cust_b" },
    { id: "sub_03", status: "active", amountMinor: 240_000n, billingInterval: "annual", currency: "USD", customerId: "cust_c" },
    { id: "sub_04", status: "canceled", amountMinor: 99_900n, billingInterval: "monthly", currency: "USD", customerId: "cust_d" },
  ],
  "USD"
);

const growth = calculateSaasGrowthMetrics({
  currency: "USD",
  startingMrrMinor: 100_000_00n,
  newMrrMinor: 12_000_00n,
  expansionMrrMinor: 18_000_00n,
  contractionMrrMinor: 2_000_00n,
  churnedMrrMinor: 3_000_00n,
  startingCustomers: 120,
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
  idempotencyKey: "saas-month-2026-12-rev",
  postedAtIso: "2026-12-01T00:00:00Z",
  description: "Monthly recurring subscription settlements",
  reference: "MRR-2026-12",
  lines: [
    { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: mrr.mrrMinor, currency: "USD" },
    { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: mrr.mrrMinor, currency: "USD" },
  ],
});
ledger.post({
  idempotencyKey: "saas-month-2026-12-infra",
  postedAtIso: "2026-12-05T00:00:00Z",
  description: "Cloud hosting infrastructure",
  reference: "INFRA-2026-12",
  lines: [
    { accountCode: "5000", accountName: "Cloud Hosting", accountType: "EXPENSE", side: "DEBIT", amountMinor: 25_000n, currency: "USD" },
    { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "CREDIT", amountMinor: 25_000n, currency: "USD" },
  ],
});

const qboIif = exportLedgerToQuickBooksIif(ledger.getEntries());
const xeroCsv = exportLedgerToXeroManualJournalCsv(ledger.getEntries());

const stripeAudit = auditFinancialFileContent(
  "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\ntxn_1,charge,200.00,6.10,193.90,usd,2026-12-01,Annual Seat",
  "stripe-payouts.csv"
);
const certificateHtml = generateCheckAuditCertificateHtml(stripeAudit, {
  generatedLabel: "Recipe Verification",
});
const verification = verifyAuditCertificateHtml(certificateHtml);

if (!qboIif.includes("!TRNS") || !xeroCsv.includes("*Narration") || !verification.valid) {
  throw new Error("Recipe verification failed.");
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
      runwayStatus: runway.status,
      runway: runway.runwayLabel,
      burnMultiple: runway.burnMultipleLabel,
      qboLines: qboIif.trim().split("\n").length,
      xeroRows: xeroCsv.trim().split("\n").length,
      certificateValid: verification.valid,
    },
    null,
    2
  )
);
