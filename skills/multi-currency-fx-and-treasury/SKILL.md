---
name: multi-currency-fx-and-treasury
description: Prevent cross-currency mixing bugs, zero-decimal JPY scaling errors, and float FX drift in multi-currency wallets, international payouts, and treasury rollups using @suranyx/ledger-core/global and @suranyx/ledger-core/money.
license: MIT
---

# Multi-Currency FX & Treasury

Use this skill whenever you build multi-currency wallets, Wise/Airwallex treasury dashboards, cross-border payouts, FX quotes, or financial SQL rollups.

## Anti-Patterns vs Exact Fixes

1. **Summing mixed currencies.** Never add `USD` cents to `INR` paise or `JPY` yen. Wrap arithmetic in `Money` or `addSameCurrencyMinor()` so mismatches throw `CurrencyMismatchError`.
2. **Assuming every currency has 2 decimals.** Zero-decimal currencies (`JPY`, `KRW`, `VND`) have exponent `0` while `KWD`/`BHD`/`OMR` have exponent `3`.
3. **Float FX multipliers.** Multiply using integer `1e6`-scaled rates (`150.50` = `150_500_000n`) via `convertCurrencyMinorScaled1e6()`.
4. **Unscoped SQL `SUM()` (`FIN-010`).** Always include `GROUP BY currency` or a `WHERE currency = ?` predicate when aggregating monetary columns.

## Reference Snippet

```ts
import {
  convertCurrencyMinorScaled1e6,
  formatMoneyMinorExact,
  sumLedgerByCurrency,
} from "@suranyx/ledger-core/global";
import { money } from "@suranyx/ledger-core/money";

// Exact 1e6-scaled FX conversion: $100.00 -> ¥15,050 (exponent 0)
const jpy = convertCurrencyMinorScaled1e6(10_000n, "USD", "JPY", 150_500_000n);
console.log(formatMoneyMinorExact(jpy, "JPY")); // "¥15,050"

// Strict per-currency isolation (throws CurrencyMismatchError if mixed directly)
const buckets = sumLedgerByCurrency([
  { currency: "USD", amountMinor: 50_000n },
  { currency: "EUR", amountMinor: 30_000n },
  { currency: "USD", amountMinor: 10_000n },
]);
console.log(money(buckets.USD.totalMinor, "USD").format()); // "$600.00"
```
