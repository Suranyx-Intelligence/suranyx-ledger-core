/**
 * Runnable Example 05 — Global 7-Currency & 4-Jurisdiction Pure-BigInt Tax / VAT Lab
 * Run: npx tsx examples/05-global-tax-and-currency.ts
 */

import {
  addSameCurrencyMinor,
  convertCurrencyMinorScaled1e6,
  evaluateGlobalTaxScenario,
  formatMoneyMinorExact,
  splitTaxInclusiveOrExclusiveMinor,
} from "../src/global/index.js";
import { parseDecimalToMinorUnits } from "../src/cfir/moneyMinor.js";

const sgd = parseDecimalToMinorUnits("S$499.99", "SGD");
console.log("Parsed S$499.99 ->", sgd.amountMinor.toString() + "n", sgd.currency);

const usdTotal = addSameCurrencyMinor(
  { amountMinor: 125_000n, currency: "USD" },
  { amountMinor: 25_000n, currency: "USD" }
);
console.log("USD Sum ->", formatMoneyMinorExact(usdTotal.amountMinor, "USD"));

const jpyConverted = convertCurrencyMinorScaled1e6(10_000n, "USD", "JPY", 150_500_000n);
console.log("USD $100.00 -> JPY @150.50 =", formatMoneyMinorExact(jpyConverted, "JPY"));

const us = evaluateGlobalTaxScenario({ jurisdiction: "US", netProfitCents: 15_000_000n });
if (us.jurisdiction === "US") {
  console.log("US Lowest Fed Entity ->", us.lowestTaxEntity);
}

const uk = evaluateGlobalTaxScenario({ jurisdiction: "UK", netProfitPence: 12_000_000n });
if (uk.jurisdiction === "UK") {
  console.log("UK Ltd Marginal Relief ->", formatMoneyMinorExact(uk.limitedCompany.marginalReliefDeductionPence, "GBP"));
}

const vat = splitTaxInclusiveOrExclusiveMinor({
  amountMinor: 9_999n,
  currency: "EUR",
  rateBps: 2_000n,
  taxMode: "INCLUSIVE",
});
console.log("EU VAT Split €99.99 (20% incl.) ->", vat.formattedNet, "+", vat.formattedTax, "=", vat.formattedGross, `(balanced=${vat.conservationBalanced})`);
