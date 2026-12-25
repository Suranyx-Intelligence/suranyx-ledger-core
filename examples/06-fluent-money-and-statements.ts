/**
 * Runnable Example 06 — Fluent money() API, HashChainedLedger & Live Financial Statements
 * Run: npx tsx examples/06-fluent-money-and-statements.ts
 */

import { money } from "../src/money/index.js";
import {
  HashChainedLedger,
  generateBalanceSheet,
  generateIncomeStatement,
  generateTrialBalance,
} from "../src/ledger/index.js";

// 1. Penny-exact allocation & split (0n drift)
const split3 = money("$10.00").allocate([1, 1, 1]);
console.log("ALLOCATE_10_USD:", split3.map((s) => s.format()).join(" + "));

const negSplit3 = money("-$10.00").allocate([1, 1, 1]);
console.log("ALLOCATE_NEG_10_USD:", negSplit3.map((s) => s.format()).join(" + "));

// 2. Basis-point math & FX conversion
const gst = money("₹1,000.00").percentage(18);
const jpy = money("$100.00").convert("JPY", 150_500_000n);
console.log("GST_18PCT:", gst.format(), "| FX_USD_TO_JPY:", jpy.format());

// 3. Immutable SHA-256 hash-chained ledger + live statements
const ledger = new HashChainedLedger();
ledger.post({
  idempotencyKey: "seed-001",
  postedAtIso: "2026-12-01T09:00:00Z",
  description: "Founder equity contribution",
  lines: [
    { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 500_000n, currency: "USD" },
    { accountCode: "3000", accountName: "Common Equity", accountType: "EQUITY", side: "CREDIT", amountMinor: 500_000n, currency: "USD" },
  ],
});
ledger.post({
  idempotencyKey: "inv-001",
  postedAtIso: "2026-12-05T14:00:00Z",
  description: "Enterprise SaaS annual invoice",
  lines: [
    { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 120_000n, currency: "USD" },
    { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: 120_000n, currency: "USD" },
  ],
});
ledger.post({
  idempotencyKey: "exp-001",
  postedAtIso: "2026-12-10T10:00:00Z",
  description: "Cloud hosting expense",
  lines: [
    { accountCode: "5000", accountName: "Cloud Infrastructure", accountType: "EXPENSE", side: "DEBIT", amountMinor: 35_000n, currency: "USD" },
    { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "CREDIT", amountMinor: 35_000n, currency: "USD" },
  ],
});

const chainCheck = ledger.verifyChain();
const tb = generateTrialBalance(ledger.getEntries(), "USD");
const pnl = generateIncomeStatement(ledger.getEntries(), "USD");
const bs = generateBalanceSheet(ledger.getEntries(), "USD");

console.log(
  "CHAIN_VALID:",
  chainCheck.valid,
  "CHECKED:",
  chainCheck.checkedCount,
  "HEAD_SHA256:",
  chainCheck.headHash.slice(0, 16) + "..."
);
console.log("TRIAL_BALANCE:", tb.balanced, "DEBITS:", money(tb.totalDebitsMinor, "USD").format(), "DRIFT:", tb.driftMinor.toString() + "n");
console.log("NET_INCOME:", money(pnl.netIncomeMinor, "USD").format());
console.log(
  "BALANCE_SHEET:",
  bs.balanced,
  "ASSETS:",
  money(bs.totalAssetsMinor, "USD").format(),
  "L+E:",
  money(bs.totalLiabilitiesAndEquityMinor, "USD").format(),
  "DRIFT:",
  bs.driftMinor.toString() + "n"
);
