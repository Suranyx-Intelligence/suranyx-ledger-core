/**
 * @suranyx/ledger-core/global — Multi-Jurisdiction Pure-BigInt Tax & VAT/GST Engine
 *
 * Covers indicative business tax & entity comparisons for:
 *   - US (2026 Federal indicative: Sole Prop / LLC vs S-Corp vs C-Corp, USD cents)
 *   - UK (2026–27 indicative: Sole Trader vs Ltd w/ £50k–£250k marginal relief + £90k VAT alert, GBP pence)
 *   - EU / Global (UAE 9% CT / 5% VAT, Singapore 17% CT w/ partial exemption / 9% GST, EU VAT splitter)
 *   - IN (delegates 100% to verified Tax Year 2026–27 Income-tax Act, 2025 engine)
 *
 * Strictly browser-safe: zero Node built-ins, zero floating-point math helpers, zero wall-clock reads.
 */

import {
  BPS_DENOMINATOR,
  computeRateBpsHalfUp,
  formatBpsAsPercent,
  maxBigInt,
  minBigInt,
  mulBpsHalfUp,
  nonNegativePaise,
} from "../tax/taxYear2026Rules.js";
import {
  compareEntityStructures,
  type EntityOptimizerInput,
  type EntityStructureComparisonResult,
} from "../tax/taxCalculatorEngine.js";
import {
  formatMoneyMinorExact,
  type GlobalCurrencyCode,
} from "./currencyRegistry.js";

export const GLOBAL_TAX_DISCLAIMER =
  "Indicative estimate — verify with a licensed CPA / CA / tax advisor" as const;

function divHalfUpPositive(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n || denominator <= 0n) return 0n;
  return (numerator * 2n + denominator) / (denominator * 2n);
}

interface ProgressiveBracket {
  readonly upToMinor: bigint | null;
  readonly rateBps: bigint;
}

function computeProgressiveMinor(taxableMinor: bigint, brackets: readonly ProgressiveBracket[]): bigint {
  let rem = nonNegativePaise(taxableMinor);
  let prev = 0n;
  let tax = 0n;
  for (const b of brackets) {
    if (rem <= 0n) break;
    const width = b.upToMinor === null ? rem : maxBigInt(0n, b.upToMinor - prev);
    const slice = minBigInt(rem, width);
    tax += mulBpsHalfUp(slice, b.rateBps);
    rem -= slice;
    if (b.upToMinor !== null) prev = b.upToMinor;
  }
  return tax;
}

// -----------------------------------------------------------------------------
// Global Inclusive / Exclusive VAT & GST Splitter (0n conservation guarantee)
// -----------------------------------------------------------------------------

export interface GlobalTaxSplitInput {
  readonly amountMinor: bigint;
  readonly currency: GlobalCurrencyCode;
  readonly rateBps: bigint; // 0n..3000n (e.g. 500n = 5% UAE, 900n = 9% SG, 2000n = 20% UK)
  readonly taxMode: "EXCLUSIVE" | "INCLUSIVE";
}

export interface GlobalTaxSplitResult {
  readonly currency: GlobalCurrencyCode;
  readonly taxMode: "EXCLUSIVE" | "INCLUSIVE";
  readonly rateBps: bigint;
  readonly rateLabel: string;
  readonly netMinor: bigint;
  readonly taxMinor: bigint;
  readonly grossMinor: bigint;
  readonly conservationBalanced: boolean;
  readonly formattedNet: string;
  readonly formattedTax: string;
  readonly formattedGross: string;
  readonly disclaimer: typeof GLOBAL_TAX_DISCLAIMER;
}

export function splitTaxInclusiveOrExclusiveMinor(
  input: GlobalTaxSplitInput
): GlobalTaxSplitResult {
  if (input.rateBps < 0n || input.rateBps > 3_000n) {
    throw new RangeError("Tax rateBps must be between 0n and 3000n (0% to 30%).");
  }
  const safeAmt = nonNegativePaise(input.amountMinor);
  let netMinor: bigint;
  let taxMinor: bigint;
  let grossMinor: bigint;

  if (input.taxMode === "EXCLUSIVE") {
    netMinor = safeAmt;
    taxMinor = mulBpsHalfUp(safeAmt, input.rateBps);
    grossMinor = netMinor + taxMinor;
  } else {
    grossMinor = safeAmt;
    netMinor = divHalfUpPositive(grossMinor * BPS_DENOMINATOR, BPS_DENOMINATOR + input.rateBps);
    taxMinor = grossMinor - netMinor;
  }

  return {
    currency: input.currency,
    taxMode: input.taxMode,
    rateBps: input.rateBps,
    rateLabel: formatBpsAsPercent(input.rateBps),
    netMinor,
    taxMinor,
    grossMinor,
    conservationBalanced: netMinor + taxMinor === grossMinor,
    formattedNet: formatMoneyMinorExact(netMinor, input.currency),
    formattedTax: formatMoneyMinorExact(taxMinor, input.currency),
    formattedGross: formatMoneyMinorExact(grossMinor, input.currency),
    disclaimer: GLOBAL_TAX_DISCLAIMER,
  };
}

// -----------------------------------------------------------------------------
// US 2026 Indicative Federal Business Tax Estimator (USD Cents)
// -----------------------------------------------------------------------------

const US_CENTS_PER_USD = 100n;
export const US_2026_OASDI_WAGE_BASE_CENTS = 176_100n * US_CENTS_PER_USD;
export const US_2026_STD_DEDUCTION_SINGLE_CENTS = 15_750n * US_CENTS_PER_USD;
export const US_2026_C_CORP_FLAT_RATE_BPS = 2_100n;
const US_2026_SINGLE_BRACKETS: readonly ProgressiveBracket[] = [
  { upToMinor: 12_150n * US_CENTS_PER_USD, rateBps: 1_000n },
  { upToMinor: 49_450n * US_CENTS_PER_USD, rateBps: 1_200n },
  { upToMinor: 105_400n * US_CENTS_PER_USD, rateBps: 2_200n },
  { upToMinor: 201_200n * US_CENTS_PER_USD, rateBps: 2_400n },
  { upToMinor: 255_600n * US_CENTS_PER_USD, rateBps: 3_200n },
  { upToMinor: 639_000n * US_CENTS_PER_USD, rateBps: 3_500n },
  { upToMinor: null, rateBps: 3_700n },
];

export interface UsBusinessTaxInput {
  readonly netProfitCents: bigint;
  readonly reasonableSalaryCents?: bigint;
}

export interface UsEntityEstimate {
  readonly entity: "SOLE_PROP_LLC" | "S_CORP" | "C_CORP";
  readonly label: string;
  readonly federalIncomeTaxCents: bigint;
  readonly payrollOrSeTaxCents: bigint;
  readonly totalTaxCents: bigint;
  readonly netRetainedCents: bigint;
  readonly effectiveRateBps: bigint;
  readonly reasonableSalaryCents: bigint;
  readonly qbiDeductionCents: bigint;
}

export interface UsQuarterlyInstallment {
  readonly quarter: "Q1" | "Q2" | "Q3" | "Q4";
  readonly dueDateLabel: string;
  readonly amountCents: bigint;
}

export interface UsBusinessTaxResult {
  readonly jurisdiction: "US";
  readonly currency: "USD";
  readonly netProfitCents: bigint;
  readonly entities: readonly UsEntityEstimate[];
  readonly lowestTaxEntity: "SOLE_PROP_LLC" | "S_CORP" | "C_CORP";
  readonly quarterlyScheduleBestEntity: readonly UsQuarterlyInstallment[];
  readonly disclaimer: typeof GLOBAL_TAX_DISCLAIMER;
}

export function evaluateUsBusinessTax(input: UsBusinessTaxInput): UsBusinessTaxResult {
  const profit = nonNegativePaise(input.netProfitCents);

  const seTaxableBase = mulBpsHalfUp(profit, 9_235n);
  const oasdiBase = minBigInt(seTaxableBase, US_2026_OASDI_WAGE_BASE_CENTS);
  const seTax = mulBpsHalfUp(oasdiBase, 1_240n) + mulBpsHalfUp(seTaxableBase, 290n);
  const halfSeDeduction = divHalfUpPositive(seTax, 2n);
  const preQbi = maxBigInt(0n, profit - halfSeDeduction);
  const llcQbi = mulBpsHalfUp(preQbi, 2_000n);
  const llcFedTaxable = maxBigInt(0n, preQbi - llcQbi - US_2026_STD_DEDUCTION_SINGLE_CENTS);
  const llcFedTax = computeProgressiveMinor(llcFedTaxable, US_2026_SINGLE_BRACKETS);
  const llcTotal = llcFedTax + seTax;

  const defaultSalary = minBigInt(profit, maxBigInt(mulBpsHalfUp(profit, 4_000n), 60_000n * US_CENTS_PER_USD));
  const salary =
    input.reasonableSalaryCents !== undefined
      ? minBigInt(profit, nonNegativePaise(input.reasonableSalaryCents))
      : defaultSalary;
  const ficaOasdi = minBigInt(salary, US_2026_OASDI_WAGE_BASE_CENTS);
  const scorpPayrollTax = mulBpsHalfUp(ficaOasdi, 1_240n) + mulBpsHalfUp(salary, 290n);
  const employerHalfFica = divHalfUpPositive(scorpPayrollTax, 2n);
  const passThroughDist = maxBigInt(0n, profit - salary - employerHalfFica);
  const scorpQbi = mulBpsHalfUp(passThroughDist, 2_000n);
  const scorpFedTaxable = maxBigInt(
    0n,
    salary + passThroughDist - scorpQbi - US_2026_STD_DEDUCTION_SINGLE_CENTS
  );
  const scorpFedTax = computeProgressiveMinor(scorpFedTaxable, US_2026_SINGLE_BRACKETS);
  const scorpTotal = scorpFedTax + scorpPayrollTax;

  const ccorpTax = mulBpsHalfUp(profit, US_2026_C_CORP_FLAT_RATE_BPS);

  const entities: UsEntityEstimate[] = [
    {
      entity: "SOLE_PROP_LLC",
      label: "Sole Prop / Single-Member LLC",
      federalIncomeTaxCents: llcFedTax,
      payrollOrSeTaxCents: seTax,
      totalTaxCents: llcTotal,
      netRetainedCents: maxBigInt(0n, profit - llcTotal),
      effectiveRateBps: computeRateBpsHalfUp(llcTotal, profit),
      reasonableSalaryCents: 0n,
      qbiDeductionCents: llcQbi,
    },
    {
      entity: "S_CORP",
      label: "S-Corp Election (Salary + K-1)",
      federalIncomeTaxCents: scorpFedTax,
      payrollOrSeTaxCents: scorpPayrollTax,
      totalTaxCents: scorpTotal,
      netRetainedCents: maxBigInt(0n, profit - scorpTotal),
      effectiveRateBps: computeRateBpsHalfUp(scorpTotal, profit),
      reasonableSalaryCents: salary,
      qbiDeductionCents: scorpQbi,
    },
    {
      entity: "C_CORP",
      label: "C-Corp (21% Federal Corp Rate)",
      federalIncomeTaxCents: ccorpTax,
      payrollOrSeTaxCents: 0n,
      totalTaxCents: ccorpTax,
      netRetainedCents: maxBigInt(0n, profit - ccorpTax),
      effectiveRateBps: computeRateBpsHalfUp(ccorpTax, profit),
      reasonableSalaryCents: 0n,
      qbiDeductionCents: 0n,
    },
  ];

  const sorted = [...entities].sort((a, b) =>
    a.totalTaxCents < b.totalTaxCents ? -1 : a.totalTaxCents > b.totalTaxCents ? 1 : 0
  );
  const best = sorted[0]!;
  const qBase = best.totalTaxCents / 4n;
  const q4 = best.totalTaxCents - qBase * 3n;

  return {
    jurisdiction: "US",
    currency: "USD",
    netProfitCents: profit,
    entities,
    lowestTaxEntity: best.entity,
    quarterlyScheduleBestEntity: [
      { quarter: "Q1", dueDateLabel: "Apr 15", amountCents: qBase },
      { quarter: "Q2", dueDateLabel: "Jun 15", amountCents: qBase },
      { quarter: "Q3", dueDateLabel: "Sep 15", amountCents: qBase },
      { quarter: "Q4", dueDateLabel: "Jan 15 (next yr)", amountCents: q4 },
    ],
    disclaimer: GLOBAL_TAX_DISCLAIMER,
  };
}

// -----------------------------------------------------------------------------
// UK 2026–27 Indicative Business Estimator (GBP Pence)
// -----------------------------------------------------------------------------

const UK_PENCE_PER_GBP = 100n;
export const UK_PERSONAL_ALLOWANCE_PENCE = 1_257_000n;
export const UK_PA_TAPER_START_PENCE = 10_000_000n;
export const UK_BASIC_BAND_WIDTH_PENCE = 3_770_000n;
export const UK_ADDITIONAL_THRESHOLD_PENCE = 12_514_000n;
export const UK_VAT_THRESHOLD_PENCE = 9_000_000n;
export const UK_CORP_SMALL_PROFITS_CAP_PENCE = 5_000_000n;
export const UK_CORP_MAIN_RATE_THRESHOLD_PENCE = 25_000_000n;

export interface UkBusinessTaxInput {
  readonly netProfitPence: bigint;
  readonly annualTurnoverPence?: bigint;
}

export interface UkBusinessTaxResult {
  readonly jurisdiction: "UK";
  readonly currency: "GBP";
  readonly netProfitPence: bigint;
  readonly soleTrader: {
    readonly personalAllowancePence: bigint;
    readonly incomeTaxPence: bigint;
    readonly class4NicPence: bigint;
    readonly totalTaxPence: bigint;
    readonly netRetainedPence: bigint;
    readonly effectiveRateBps: bigint;
  };
  readonly limitedCompany: {
    readonly corporationTaxPence: bigint;
    readonly regimeLabel: "SMALL_PROFITS_19" | "MARGINAL_RELIEF_19_TO_25" | "MAIN_RATE_25";
    readonly marginalReliefDeductionPence: bigint;
    readonly netRetainedPence: bigint;
    readonly effectiveRateBps: bigint;
  };
  readonly vatRegistrationRequired: boolean;
  readonly vatThresholdPence: bigint;
  readonly standardVatPreview: GlobalTaxSplitResult;
  readonly disclaimer: typeof GLOBAL_TAX_DISCLAIMER;
}

export function computeUkCorporationTaxPence(profitPence: bigint): {
  readonly taxPence: bigint;
  readonly marginalReliefPence: bigint;
  readonly regimeLabel: "SMALL_PROFITS_19" | "MARGINAL_RELIEF_19_TO_25" | "MAIN_RATE_25";
} {
  const p = nonNegativePaise(profitPence);
  if (p <= UK_CORP_SMALL_PROFITS_CAP_PENCE) {
    return {
      taxPence: mulBpsHalfUp(p, 1_900n),
      marginalReliefPence: 0n,
      regimeLabel: "SMALL_PROFITS_19",
    };
  }
  if (p >= UK_CORP_MAIN_RATE_THRESHOLD_PENCE) {
    return {
      taxPence: mulBpsHalfUp(p, 2_500n),
      marginalReliefPence: 0n,
      regimeLabel: "MAIN_RATE_25",
    };
  }
  const mainTax = mulBpsHalfUp(p, 2_500n);
  const gap = UK_CORP_MAIN_RATE_THRESHOLD_PENCE - p;
  const marginalRelief = divHalfUpPositive(gap * 3n, 200n);
  return {
    taxPence: maxBigInt(0n, mainTax - marginalRelief),
    marginalReliefPence: marginalRelief,
    regimeLabel: "MARGINAL_RELIEF_19_TO_25",
  };
}

export function evaluateUkBusinessTax(input: UkBusinessTaxInput): UkBusinessTaxResult {
  const profit = nonNegativePaise(input.netProfitPence);
  const turnover = nonNegativePaise(input.annualTurnoverPence ?? profit);

  const excessOver100k = maxBigInt(0n, profit - UK_PA_TAPER_START_PENCE);
  const paReduction = excessOver100k / 2n;
  const personalAllowance = maxBigInt(0n, UK_PERSONAL_ALLOWANCE_PENCE - paReduction);

  const taxableIncome = maxBigInt(0n, profit - personalAllowance);
  const basicSlice = minBigInt(taxableIncome, UK_BASIC_BAND_WIDTH_PENCE);
  const higherTop = maxBigInt(0n, UK_ADDITIONAL_THRESHOLD_PENCE - personalAllowance);
  const higherSlice = maxBigInt(0n, minBigInt(taxableIncome, higherTop) - basicSlice);
  const addlSlice = maxBigInt(0n, taxableIncome - basicSlice - higherSlice);
  const incomeTax =
    mulBpsHalfUp(basicSlice, 2_000n) +
    mulBpsHalfUp(higherSlice, 4_000n) +
    mulBpsHalfUp(addlSlice, 4_500n);

  const nicLower = UK_PERSONAL_ALLOWANCE_PENCE;
  const nicUpper = 5_027_000n;
  const nicMainSlice = maxBigInt(0n, minBigInt(profit, nicUpper) - nicLower);
  const nicUpperSlice = maxBigInt(0n, profit - nicUpper);
  const class4Nic = mulBpsHalfUp(nicMainSlice, 600n) + mulBpsHalfUp(nicUpperSlice, 200n);
  const soleTotal = incomeTax + class4Nic;

  const ltd = computeUkCorporationTaxPence(profit);
  const vatThresholdHit = turnover >= UK_VAT_THRESHOLD_PENCE;

  return {
    jurisdiction: "UK",
    currency: "GBP",
    netProfitPence: profit,
    soleTrader: {
      personalAllowancePence: personalAllowance,
      incomeTaxPence: incomeTax,
      class4NicPence: class4Nic,
      totalTaxPence: soleTotal,
      netRetainedPence: maxBigInt(0n, profit - soleTotal),
      effectiveRateBps: computeRateBpsHalfUp(soleTotal, profit),
    },
    limitedCompany: {
      corporationTaxPence: ltd.taxPence,
      regimeLabel: ltd.regimeLabel,
      marginalReliefDeductionPence: ltd.marginalReliefPence,
      netRetainedPence: maxBigInt(0n, profit - ltd.taxPence),
      effectiveRateBps: computeRateBpsHalfUp(ltd.taxPence, profit),
    },
    vatRegistrationRequired: vatThresholdHit,
    vatThresholdPence: UK_VAT_THRESHOLD_PENCE,
    standardVatPreview: splitTaxInclusiveOrExclusiveMinor({
      amountMinor: turnover,
      currency: "GBP",
      rateBps: 2_000n,
      taxMode: "EXCLUSIVE",
    }),
    disclaimer: GLOBAL_TAX_DISCLAIMER,
  };
}

// -----------------------------------------------------------------------------
// EU / Global Corporate Reserve & VAT/GST Estimator (UAE / SG / EU / Global)
// -----------------------------------------------------------------------------

export type GlobalCorporatePreset = "UAE_CT_9" | "SINGAPORE_CT_17" | "EU_CUSTOM";

export interface EuGlobalTaxInput {
  readonly preset: GlobalCorporatePreset;
  readonly currency: Exclude<GlobalCurrencyCode, "JPY">;
  readonly netProfitMinor: bigint;
  readonly monthlyBurnMinor?: bigint;
  readonly settledCashMinor?: bigint;
  readonly customCorpRateBps?: bigint;
  readonly vatRateBps?: bigint;
  readonly vatSampleGrossMinor?: bigint;
  readonly vatMode?: "EXCLUSIVE" | "INCLUSIVE";
}

export interface EuGlobalTaxResult {
  readonly jurisdiction: "EU_GLOBAL";
  readonly preset: GlobalCorporatePreset;
  readonly currency: Exclude<GlobalCurrencyCode, "JPY">;
  readonly netProfitMinor: bigint;
  readonly corporateTaxReserveMinor: bigint;
  readonly netRetainedMinor: bigint;
  readonly effectiveRateBps: bigint;
  readonly vatSplit: GlobalTaxSplitResult;
  readonly baseRunwayDays: bigint | null;
  readonly postReserveRunwayDays: bigint | null;
  readonly runwayImpactDays: bigint | null;
  readonly disclaimer: typeof GLOBAL_TAX_DISCLAIMER;
}

export const UAE_CT_THRESHOLD_FILS = 37_500_000n;
export const SG_PARTIAL_EXEMPTION_BAND1_CENTS = 1_000_000n;
export const SG_PARTIAL_EXEMPTION_BAND2_CENTS = 19_000_000n;

export function evaluateEuGlobalBusinessTax(input: EuGlobalTaxInput): EuGlobalTaxResult {
  const profit = nonNegativePaise(input.netProfitMinor);
  let corpTax = 0n;
  let defaultVatBps = 1_900n;

  if (input.preset === "UAE_CT_9") {
    defaultVatBps = 500n;
    const taxable = maxBigInt(0n, profit - UAE_CT_THRESHOLD_FILS);
    corpTax = mulBpsHalfUp(taxable, 900n);
  } else if (input.preset === "SINGAPORE_CT_17") {
    defaultVatBps = 900n;
    const band1 = minBigInt(profit, SG_PARTIAL_EXEMPTION_BAND1_CENTS);
    const band2 = minBigInt(
      maxBigInt(0n, profit - SG_PARTIAL_EXEMPTION_BAND1_CENTS),
      SG_PARTIAL_EXEMPTION_BAND2_CENTS
    );
    const exempt = mulBpsHalfUp(band1, 7_500n) + mulBpsHalfUp(band2, 5_000n);
    const taxable = maxBigInt(0n, profit - exempt);
    corpTax = mulBpsHalfUp(taxable, 1_700n);
  } else {
    const rate = input.customCorpRateBps ?? 1_900n;
    if (rate < 0n || rate > 5_000n) {
      throw new RangeError("customCorpRateBps must be between 0n and 5000n.");
    }
    corpTax = mulBpsHalfUp(profit, rate);
  }

  const vatSplit = splitTaxInclusiveOrExclusiveMinor({
    amountMinor: input.vatSampleGrossMinor ?? profit,
    currency: input.currency,
    rateBps: input.vatRateBps ?? defaultVatBps,
    taxMode: input.vatMode ?? "EXCLUSIVE",
  });

  const burn = nonNegativePaise(input.monthlyBurnMinor ?? 0n);
  let baseRunwayDays: bigint | null = null;
  let postReserveRunwayDays: bigint | null = null;
  let runwayImpactDays: bigint | null = null;

  if (input.settledCashMinor !== undefined && burn > 0n) {
    const cash = input.settledCashMinor;
    const postCash = cash - corpTax;
    baseRunwayDays = cash <= 0n ? 0n : (cash * 30n) / burn;
    postReserveRunwayDays = postCash <= 0n ? 0n : (postCash * 30n) / burn;
    runwayImpactDays = postReserveRunwayDays - baseRunwayDays;
  }

  return {
    jurisdiction: "EU_GLOBAL",
    preset: input.preset,
    currency: input.currency,
    netProfitMinor: profit,
    corporateTaxReserveMinor: corpTax,
    netRetainedMinor: maxBigInt(0n, profit - corpTax),
    effectiveRateBps: computeRateBpsHalfUp(corpTax, profit),
    vatSplit,
    baseRunwayDays,
    postReserveRunwayDays,
    runwayImpactDays,
    disclaimer: GLOBAL_TAX_DISCLAIMER,
  };
}

export type GlobalTaxScenarioInput =
  | { readonly jurisdiction: "IN"; readonly indiaInput: EntityOptimizerInput }
  | ({ readonly jurisdiction: "US" } & UsBusinessTaxInput)
  | ({ readonly jurisdiction: "UK" } & UkBusinessTaxInput)
  | ({ readonly jurisdiction: "EU_GLOBAL" } & EuGlobalTaxInput);

export type GlobalTaxScenarioResult =
  | { readonly jurisdiction: "IN"; readonly result: EntityStructureComparisonResult }
  | ({ readonly jurisdiction: "US" } & UsBusinessTaxResult)
  | ({ readonly jurisdiction: "UK" } & UkBusinessTaxResult)
  | ({ readonly jurisdiction: "EU_GLOBAL" } & EuGlobalTaxResult);

export function evaluateGlobalTaxScenario(
  input: GlobalTaxScenarioInput
): GlobalTaxScenarioResult {
  switch (input.jurisdiction) {
    case "IN":
      return {
        jurisdiction: "IN",
        result: compareEntityStructures(input.indiaInput),
      };
    case "US":
      return evaluateUsBusinessTax(input);
    case "UK":
      return evaluateUkBusinessTax(input);
    case "EU_GLOBAL":
      return evaluateEuGlobalBusinessTax(input);
  }
}

export { UK_PENCE_PER_GBP, US_CENTS_PER_USD };
