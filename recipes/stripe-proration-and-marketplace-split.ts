/**
 * Production Recipe 1 — Stripe Subscription Proration & 3-Way Marketplace Payout Split
 *
 * Demonstrates:
 *  - Exact mid-cycle SaaS subscription proration using pure-BigInt minor units
 *  - 3-way marketplace split (15% platform / 80% seller / 5% affiliate) on odd cents ($99.97)
 *  - Deterministic payment idempotency key construction
 *  - Append-only SHA-256 hash-chained ledger posting & signed contra reversal
 *
 * Run: npx tsx recipes/stripe-proration-and-marketplace-split.ts
 */

import { money, Money } from "../src/money/index.js";
import {
  HashChainedLedger,
  generateBalanceSheet,
  pureSha256Hex,
} from "../src/ledger/index.js";

function buildIdempotencyKey(scope: string, entityId: string, version: string): string {
  const digest = pureSha256Hex(`${scope}:${entityId}:${version}`);
  return `${scope}_${digest.slice(0, 24)}`;
}

// 1. Mid-cycle SaaS proration: upgrade from $49.00/mo to $99.00/mo with 18 of 30 days remaining
const oldPlan = money("$49.00");
const newPlan = money("$99.00");
const deltaPerCycle = newPlan.subtract(oldPlan);
const [unusedCredit] = deltaPerCycle.allocate([18, 12]);
const proratedDue = unusedCredit!;

console.log(
  "SAAS_PRORATION:",
  `old=${oldPlan.format()}`,
  `new=${newPlan.format()}`,
  `delta=${deltaPerCycle.format()}`,
  `prorated_18_of_30_days=${proratedDue.format()}`
);

// 2. Odd-cent 3-way marketplace split: $99.97 -> platform 15% / seller 80% / affiliate 5%
const orderGross = money("$99.97");
const [platformShare, sellerShare, affiliateShare] = orderGross.allocate([15, 80, 5]);
const recomposed = Money.sum([platformShare!, sellerShare!, affiliateShare!], "USD");
const splitDriftMinor = orderGross.minor - recomposed.minor;

console.log(
  "MARKETPLACE_SPLIT:",
  `gross=${orderGross.format()}`,
  `platform=${platformShare!.format()}`,
  `seller=${sellerShare!.format()}`,
  `affiliate=${affiliateShare!.format()}`,
  `drift=${splitDriftMinor.toString()}n`
);

// 3. Deterministic idempotency key + append-only HashChainedLedger posting
const chargeKey = buildIdempotencyKey("charge", "ord_2026_1001", "v1");
const reversalKey = buildIdempotencyKey("refund", "ord_2026_1001", "v1");

const ledger = new HashChainedLedger();
const saleEntry = ledger.post({
  idempotencyKey: chargeKey,
  postedAtIso: "2026-12-15T10:00:00Z",
  description: "Marketplace order #1001 settlement split",
  lines: [
    { accountCode: "1000", accountName: "Clearing Cash", accountType: "ASSET", side: "DEBIT", amountMinor: orderGross.minor, currency: "USD" },
    { accountCode: "4000", accountName: "Platform Fee Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: platformShare!.minor, currency: "USD" },
    { accountCode: "2100", accountName: "Seller Payable", accountType: "LIABILITY", side: "CREDIT", amountMinor: sellerShare!.minor, currency: "USD" },
    { accountCode: "2200", accountName: "Affiliate Payable", accountType: "LIABILITY", side: "CREDIT", amountMinor: affiliateShare!.minor, currency: "USD" },
  ],
});

// Replay with identical idempotency key returns the exact same frozen entry
const replayEntry = ledger.post({
  idempotencyKey: chargeKey,
  postedAtIso: "2026-12-15T10:00:00Z",
  description: "Marketplace order #1001 settlement split",
  lines: saleEntry.lines,
});

// Full refund via immutable contra reversal (original row is never edited or deleted)
const reversalEntry = ledger.reverse(
  saleEntry.seq,
  reversalKey,
  "2026-12-16T08:30:00Z",
  "Customer requested full refund within cooling window"
);

const chain = ledger.verifyChain();
const sheet = generateBalanceSheet(ledger.getEntries(), "USD");

console.log(
  "LEDGER_PROOF:",
  `replaySameHash=${replayEntry.entryHash === saleEntry.entryHash}`,
  `reversesSeq=${reversalEntry.reversesSeq}`,
  `chainValid=${chain.valid}`,
  `entries=${chain.checkedCount}`,
  `balanceSheetBalanced=${sheet.balanced}`,
  `drift=${sheet.driftMinor.toString()}n`
);
