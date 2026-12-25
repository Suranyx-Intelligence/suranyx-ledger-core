---
name: global-tax-vat-and-gst-engine
description: Compute zero-drift VAT/GST invoice splits and indicative US, UK, EU/UAE/Singapore, and India Tax Year 2026-27 (Income-tax Act, 2025) estimates with pure-BigInt math and statutory CPA/CA disclaimers using @suranyx/ledger-core/global and @suranyx/ledger-core/tax.
license: MIT
---

# Global Tax, VAT & GST Engine

Use this skill whenever you compute VAT/GST inclusive or exclusive splits, US LLC/S-Corp/C-Corp federal estimates, UK Ltd marginal relief or VAT thresholds, UAE/Singapore corporate tax, or India Tax Year 2026–27 calculations.

## Anti-Patterns vs Exact Fixes

1. **Float VAT/GST splits (`FIN-001`).** Computing `gross / 1.2` in JS `number` breaks `net + tax === gross`. Always use `splitTaxInclusiveOrExclusiveMinor()` so `netMinor + taxMinor === grossMinor` (`0n` drift).
2. **Stale statutory thresholds.** Account for the `£90,000` UK VAT registration threshold, `$176,100` US OASDI cap, and India Tax Year 2026–27 Income-tax Act, 2025 rules (including Finance Act, 2026 `14%` MAT and Sec 157 rebate).
3. **Unlabeled estimates.** Every statutory tax or filing figure MUST carry: `"Indicative estimate — verify with a licensed CPA / CA / tax advisor"`.

## Reference Snippet

```ts
import {
  GLOBAL_TAX_DISCLAIMER,
  evaluateGlobalTaxScenario,
  splitTaxInclusiveOrExclusiveMinor,
} from "@suranyx/ledger-core/global";
import { compareEntityStructures } from "@suranyx/ledger-core/tax";

const vat = splitTaxInclusiveOrExclusiveMinor({
  amountMinor: 9_999n,
  currency: "EUR",
  rateBps: 2_000n,
  taxMode: "INCLUSIVE",
});
console.log(vat.formattedNet, "+", vat.formattedTax, "=", vat.formattedGross); // €83.33 + €16.66 = €99.99

const uk = evaluateGlobalTaxScenario({ jurisdiction: "UK", netProfitPence: 12_000_000n });
const india = compareEntityStructures({
  annualGrossRevenuePaise: 45_00_000_00n,
  annualBusinessExpensesPaise: 8_00_000_00n,
  category: "PROFESSION",
  digitalReceiptsPercentBps: 10_000n,
});
console.log(uk.jurisdiction, india.bestStructureId, GLOBAL_TAX_DISCLAIMER);
```
