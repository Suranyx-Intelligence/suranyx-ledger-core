---
name: double-entry-ledger-architecture
description: Design immutable double-entry ledgers, wallets, payouts, credits, and 3-way reconciliation pipelines with strict debit/credit conservation and idempotency using @suranyx/ledger-core/ledger.
license: MIT
---

# Double-Entry Ledger Architecture

Use this skill whenever you design accounting tables, wallets, credit systems, payout flows, marketplace splits, or bank-to-books reconciliation pipelines.

## Non-Negotiable Rules

1. **Enforce `sum(debits) === sum(credits)` per ISO-4217 currency at post time.** Reject imbalanced entries loudly before persisting.
2. **Append-only immutability.** Never `UPDATE` or `DELETE` posted journal rows; correct mistakes exclusively by posting a reversing entry referencing the original entry.
3. **Require deterministic idempotency keys** on every posting so retried webhooks, jobs, or API requests never double-post balances.
4. **Isolate currencies strictly.** Never sum `USD` cents with `INR` paise or `JPY` yen inside one bucket without an explicit scaled FX conversion entry.
5. **Preserve source provenance and chain integrity** via optional `SHA-256` hash chaining and 3-way bank/books/tax reconciliation (`0n` drift).

## Reference Snippet

```ts
import { createLedger, fromJsonSnapshot } from "@suranyx/ledger-core/ledger";

const ledger = createLedger();
ledger.defineAccount({ code: "1000", name: "Cash USD", type: "ASSET", currency: "USD" });
ledger.defineAccount({ code: "4000", name: "Subscription Revenue", type: "REVENUE", currency: "USD" });

ledger.postEntry({
  idempotencyKey: "inv-2026-0042",
  postedAtIso: "2026-10-15T12:00:00Z",
  description: "Annual plan invoice",
  lines: [
    { accountCode: "1000", side: "DEBIT", amountMinor: 49_900n, currency: "USD" },
    { accountCode: "4000", side: "CREDIT", amountMinor: 49_900n, currency: "USD" },
  ],
});

// Safe BigInt snapshot round-trip and trial balance check
const restored = fromJsonSnapshot(ledger.toJsonString());
const tb = restored.getTrialBalance();
if (!tb.isBalanced) {
  throw new Error("Trial balance drift detected");
}
```
