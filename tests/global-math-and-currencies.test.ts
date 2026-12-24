import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MoneyParseError, parseDecimalToMinorUnits } from "../src/cfir/moneyMinor.js";
import {
  CurrencyMismatchError,
  GLOBAL_CURRENCY_REGISTRY,
  SUPPORTED_GLOBAL_CURRENCIES,
  addSameCurrencyMinor,
  computeUkCorporationTaxPence,
  convertCurrencyMinorScaled1e6,
  evaluateEuGlobalBusinessTax,
  evaluateGlobalTaxScenario,
  evaluateUsBusinessTax,
  formatMoneyMinorExact,
  splitTaxInclusiveOrExclusiveMinor,
  sumLedgerByCurrency,
} from "../src/global/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("Global 7-currency & 4-jurisdiction pure-BigInt engine", () => {
  it.each([
    ["S$499.99", "SGD", 49_999n],
    ["SG$1,250.50", "SGD", 125_050n],
    ["A$100.00", "AUD", 10_000n],
    ["AU$2,000.05", "AUD", 200_005n],
    ["C$250.25", "CAD", 25_025n],
    ["CA$19.99", "CAD", 1_999n],
    ["HK$88.80", "HKD", 8_880n],
    ["NZ$77.70", "NZD", 7_770n],
    ["US$99.01", "USD", 9_901n],
    ["S$(120.00)", "SGD", -12_000n],
    ["499.99 S$", "SGD", 49_999n],
    ["₹(45,000.00)", "INR", -4_500_000n],
  ] as const)("parses %s (%s) -> %sn exact minor units", (input, iso, expected) => {
    expect(parseDecimalToMinorUnits(input, iso).amountMinor).toBe(expected);
  });

  it("rejects sub-minor precision overflow in REJECT mode even with multi-char prefix", () => {
    expect(() => parseDecimalToMinorUnits("S$49.999", "SGD")).toThrow(MoneyParseError);
    expect(parseDecimalToMinorUnits("S$49.995", "SGD", { subMinorHandling: "HALF_EVEN" }).amountMinor).toBe(5_000n);
  });

  it("registers all 7 ISO-4217 currencies with exact metadata", () => {
    expect(SUPPORTED_GLOBAL_CURRENCIES).toEqual(["USD", "EUR", "GBP", "INR", "AED", "SGD", "JPY"]);
    expect(GLOBAL_CURRENCY_REGISTRY.INR.groupingStyle).toBe("INDIAN");
    expect(GLOBAL_CURRENCY_REGISTRY.JPY.exponent).toBe(0);
    expect(GLOBAL_CURRENCY_REGISTRY.AED.symbolPrefixSpace).toBe(true);
  });

  it.each([
    [125_000_000n, "INR", "₹12,50,000.00"],
    [125_000_000n, "USD", "$1,250,000.00"],
    [125_000_000n, "EUR", "€1,250,000.00"],
    [125_000_000n, "GBP", "£1,250,000.00"],
    [125_000_000n, "AED", "AED 1,250,000.00"],
    [125_000_000n, "SGD", "S$1,250,000.00"],
    [15_050n, "JPY", "¥15,050"],
    [-125_000_000n, "INR", "-₹12,50,000.00"],
  ] as const)("formats %sn in %s -> %s", (amt, cur, expected) => {
    expect(formatMoneyMinorExact(amt, cur)).toBe(expected);
  });

  it("enforces CurrencyMismatchError on raw cross-currency addition & strict aggregation", () => {
    expect(() =>
      addSameCurrencyMinor({ amountMinor: 100n, currency: "USD" }, { amountMinor: 100n, currency: "INR" })
    ).toThrow(CurrencyMismatchError);
    expect(() =>
      sumLedgerByCurrency([{ amountMinor: 100n, currency: "USD" }, { amountMinor: 100n, currency: "GBP" }], {
        strictSingleCurrency: true,
      })
    ).toThrow(CurrencyMismatchError);
  });

  it("aggregates multi-currency credit/debit buckets without mixing units", () => {
    const summary = sumLedgerByCurrency([
      { amountMinor: 50_000n, currency: "USD", direction: "CREDIT" },
      { amountMinor: 12_000n, currency: "USD", direction: "DEBIT" },
      { amountMinor: 20_000n, currency: "JPY", direction: "CREDIT" },
      { amountMinor: 5_000n, currency: "AED", direction: "DEBIT" },
    ]);
    expect(summary.currencyCount).toBe(3);
    expect(summary.totalsByCurrency.USD).toBe(38_000n);
    expect(summary.totalsByCurrency.JPY).toBe(20_000n);
    expect(summary.totalsByCurrency.AED).toBe(-5_000n);
  });

  it("converts 2-decimal USD <-> 0-decimal JPY accurately with pure BigInt", () => {
    expect(convertCurrencyMinorScaled1e6(10_000n, "USD", "JPY", 150_500_000n)).toBe(15_050n);
    expect(convertCurrencyMinorScaled1e6(15_050n, "JPY", "USD", 6_644n)).toBe(9_999n);
    expect(convertCurrencyMinorScaled1e6(1_234n, "EUR", "EUR", 1_000_000n)).toBe(1_234n);
    expect(() => convertCurrencyMinorScaled1e6(100n, "USD", "EUR", 0n)).toThrow(RangeError);
  });

  it("evaluates US 2026 Federal entity comparison & conserves quarterly installments with 0n drift", () => {
    const res = evaluateUsBusinessTax({ netProfitCents: 15_000_000n });
    expect(res.entities.map((e) => e.entity)).toEqual(["SOLE_PROP_LLC", "S_CORP", "C_CORP"]);
    const best = res.entities.find((e) => e.entity === res.lowestTaxEntity)!;
    expect(res.quarterlyScheduleBestEntity.reduce((a, q) => a + q.amountCents, 0n)).toBe(best.totalTaxCents);
    expect(res.entities.find((e) => e.entity === "C_CORP")!.totalTaxCents).toBe(3_150_000n);
  });

  it("respects US S-Corp custom salary override & OASDI wage base cap", () => {
    const high = evaluateUsBusinessTax({ netProfitCents: 30_000_000n, reasonableSalaryCents: 25_000_000n });
    const scorp = high.entities.find((e) => e.entity === "S_CORP")!;
    expect(scorp.reasonableSalaryCents).toBe(25_000_000n);
    const low = evaluateUsBusinessTax({ netProfitCents: 30_000_000n, reasonableSalaryCents: 10_000_000n });
    expect(low.entities.find((e) => e.entity === "S_CORP")!.payrollOrSeTaxCents).toBeLessThan(scorp.payrollOrSeTaxCents);
  });

  it("handles zero US profit without NaN or negative tax", () => {
    const zero = evaluateUsBusinessTax({ netProfitCents: 0n });
    for (const ent of zero.entities) {
      expect(ent.totalTaxCents).toBe(0n);
      expect(ent.effectiveRateBps).toBe(0n);
    }
  });

  it("evaluates UK corporation tax boundaries at £50k, £120k (3/200 relief), and £250k", () => {
    expect(computeUkCorporationTaxPence(5_000_000n)).toEqual({
      taxPence: 950_000n,
      marginalReliefPence: 0n,
      regimeLabel: "SMALL_PROFITS_19",
    });
    expect(computeUkCorporationTaxPence(12_000_000n)).toEqual({
      taxPence: 2_805_000n,
      marginalReliefPence: 195_000n,
      regimeLabel: "MARGINAL_RELIEF_19_TO_25",
    });
    expect(computeUkCorporationTaxPence(25_000_000n)).toEqual({
      taxPence: 6_250_000n,
      marginalReliefPence: 0n,
      regimeLabel: "MAIN_RATE_25",
    });
  });

  it("evaluates UK £100k–£125,140 PA taper & £90k VAT threshold", () => {
    const hit = evaluateGlobalTaxScenario({ jurisdiction: "UK", netProfitPence: 12_000_000n, annualTurnoverPence: 9_000_000n });
    if (hit.jurisdiction !== "UK") throw new Error("Expected UK");
    expect(hit.vatRegistrationRequired).toBe(true);
    expect(hit.soleTrader.personalAllowancePence).toBe(257_000n);

    const zeroPa = evaluateGlobalTaxScenario({ jurisdiction: "UK", netProfitPence: 13_000_000n });
    if (zeroPa.jurisdiction !== "UK") throw new Error("Expected UK");
    expect(zeroPa.soleTrader.personalAllowancePence).toBe(0n);

    const under = evaluateGlobalTaxScenario({ jurisdiction: "UK", netProfitPence: 4_000_000n, annualTurnoverPence: 8_999_999n });
    if (under.jurisdiction !== "UK") throw new Error("Expected UK");
    expect(under.vatRegistrationRequired).toBe(false);
  });

  it("evaluates UAE 9% CT (exempt up to AED 375k) & 5% VAT", () => {
    const exempt = evaluateEuGlobalBusinessTax({ preset: "UAE_CT_9", currency: "AED", netProfitMinor: 37_500_000n });
    expect(exempt.corporateTaxReserveMinor).toBe(0n);
    const taxed = evaluateEuGlobalBusinessTax({ preset: "UAE_CT_9", currency: "AED", netProfitMinor: 50_000_000n });
    expect(taxed.corporateTaxReserveMinor).toBe(1_125_000n);
    expect(taxed.vatSplit.rateBps).toBe(500n);
  });

  it("evaluates Singapore 17% CT with partial exemption & integer runway impact days", () => {
    const sg = evaluateEuGlobalBusinessTax({
      preset: "SINGAPORE_CT_17",
      currency: "SGD",
      netProfitMinor: 20_000_000n,
      settledCashMinor: 50_000_000n,
      monthlyBurnMinor: 10_000_000n,
    });
    expect(sg.corporateTaxReserveMinor).toBeGreaterThan(0n);
    expect(sg.baseRunwayDays).toBe(150n);
    expect(sg.postReserveRunwayDays).toBeLessThan(150n);
    expect(sg.runwayImpactDays).toBe((sg.postReserveRunwayDays ?? 0n) - 150n);
  });

  it("rejects out-of-range custom corporate tax & VAT bps cleanly", () => {
    expect(() =>
      evaluateEuGlobalBusinessTax({ preset: "EU_CUSTOM", currency: "EUR", netProfitMinor: 10_000n, customCorpRateBps: 6_000n })
    ).toThrow(RangeError);
    expect(() =>
      splitTaxInclusiveOrExclusiveMinor({ amountMinor: 100n, currency: "EUR", rateBps: 3_500n, taxMode: "INCLUSIVE" })
    ).toThrow(RangeError);
  });

  it.each([
    [9_999n, "EUR", 2_000n],
    [101n, "USD", 825n],
    [3_333n, "GBP", 2_000n],
    [7_777n, "SGD", 900n],
    [4_444n, "AED", 500n],
  ] as const)("conserves net + tax === gross (0n drift) for %sn %s @ %sn bps", (amt, cur, bps) => {
    const inc = splitTaxInclusiveOrExclusiveMinor({ amountMinor: amt, currency: cur, rateBps: bps, taxMode: "INCLUSIVE" });
    expect(inc.conservationBalanced).toBe(true);
    expect(inc.netMinor + inc.taxMinor).toBe(inc.grossMinor);

    const exc = splitTaxInclusiveOrExclusiveMinor({ amountMinor: amt, currency: cur, rateBps: bps, taxMode: "EXCLUSIVE" });
    expect(exc.conservationBalanced).toBe(true);
    expect(exc.netMinor + exc.taxMinor).toBe(exc.grossMinor);
  });

  it("delegates India (IN) directly to the TY 2026-27 Income-tax Act 2025 engine", () => {
    const ind = evaluateGlobalTaxScenario({
      jurisdiction: "IN",
      indiaInput: {
        annualGrossRevenuePaise: 45_00_000_00n,
        annualBusinessExpensesPaise: 8_00_000_00n,
        category: "PROFESSION",
        digitalReceiptsPercentBps: 10_000n,
      },
    });
    expect(ind.jurisdiction).toBe("IN");
    if (ind.jurisdiction !== "IN") return;
    expect(ind.result.bestStructureId).toBe("PROP_PRESUMPTIVE_SEC58");
  });

  it("guarantees src/global/** has zero node:*, zero Math.*, and zero wall-clock reads", () => {
    const globalDir = path.join(ROOT, "src", "global");
    for (const name of fs.readdirSync(globalDir)) {
      const raw = fs.readFileSync(path.join(globalDir, name), "utf8");
      const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(stripped, name).not.toMatch(/node:/i);
      expect(stripped, name).not.toMatch(/\bMath\./);
      expect(stripped, name).not.toMatch(/Date\.now|new Date/);
    }
  });
});
