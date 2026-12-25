---
name: zero-float-financial-math
description: Enforce exact pure-BigInt minor-unit arithmetic for pricing, billing, ledgers, invoices, currency conversion, and tax calculations in TypeScript/JavaScript using @suranyx/ledger-core.
license: MIT
---

# Zero-Float Financial Math

Use this skill whenever you write or review pricing, billing, ledger, invoice, currency conversion, discount, or tax logic in TypeScript or JavaScript.

## Non-Negotiable Rules

1. **Never use IEEE-754 `number` floats for money.** Do not write `parseFloat()`, `Number(x) * 100`, `a + b` on decimal amounts, or `Math.round()` on monetary totals.
2. **Parse strictly into `BigInt` minor units** (cents, paise, fils, pence, or `0`-decimal yen) via `parseDecimalToMinorUnits`.
3. **Never mix ISO-4217 currencies.** Guard additions with `CurrencyMismatchError` and keep separate per-currency totals.
4. **Use explicit integer basis-point (`bps`) math** (`1% = 100n bps`) with documented rounding (`HALF_UP` for statutory tax, `HALF_EVEN` for neutral splits).
5. **Prove conservation invariants** on every tax/VAT split and invoice allocation: `netMinor + taxMinor === grossMinor` (`0n` drift).

## Reference Snippet

```ts
import { parseDecimalToMinorUnits } from "@suranyx/ledger-core";
import {
  addSameCurrencyMinor,
  convertCurrencyMinorScaled1e6,
  formatMoneyMinorExact,
  splitTaxInclusiveOrExclusiveMinor,
} from "@suranyx/ledger-core/global";

const sgd = parseDecimalToMinorUnits("S$499.99", "SGD"); // { amountMinor: 49999n, currency: "SGD", exponent: 2 }

const total = addSameCurrencyMinor(
  { amountMinor: 12_500n, currency: "USD" },
  { amountMinor: 2_500n, currency: "USD" }
); // throws CurrencyMismatchError if currencies differ

const jpy = convertCurrencyMinorScaled1e6(10_000n, "USD", "JPY", 150_500_000n); // 15050n ("¥15,050")

const split = splitTaxInclusiveOrExclusiveMinor({
  amountMinor: 9_999n,
  currency: "EUR",
  rateBps: 2_000n,
  taxMode: "INCLUSIVE",
});
// split.netMinor (8333n) + split.taxMinor (1666n) === split.grossMinor (9999n)
console.log(formatMoneyMinorExact(total.amountMinor, "USD"), formatMoneyMinorExact(jpy, "JPY"), split.conservationBalanced);
```
