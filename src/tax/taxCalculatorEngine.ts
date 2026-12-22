/**
 * @suranyx/ledger-core — Pure-BigInt Tax Year 2026–27 Calculation Engine
 *
 * Strictly zero external dependencies (zero DB, auth, React, Next.js, or npm imports).
 * Every monetary output is exact BigInt paise (100n = ₹1.00) with half-up integer math.
 */

import {
  ADVANCE_TAX_EXEMPTION_LIMIT_PAISE,
  ADVANCE_TAX_SHORTFALL_RATE_PER_MONTH_BPS,
  CORP_CONCESSIONAL_SURCHARGE_BPS,
  CORP_MAT_SEC206_RATE_BPS,
  CORP_NORMAL_HIGH_TURNOVER_RATE_BPS,
  CORP_NORMAL_LOW_TURNOVER_RATE_BPS,
  CORP_NORMAL_SURCHARGE_BANDS,
  CORP_NORMAL_TURNOVER_THRESHOLD_PAISE,
  CORP_SEC200_MAT_CREDIT_CAP_BPS,
  CORP_SEC200_RATE_BPS,
  CORP_SEC201_RATE_BPS,
  HEALTH_EDUCATION_CESS_BPS,
  LLP_AMT_RATE_BPS,
  LLP_BASE_RATE_BPS,
  LLP_PARTNER_CAPITAL_INTEREST_MAX_BPS,
  LLP_SEC194T_TDS_BPS,
  LLP_SEC194T_THRESHOLD_PAISE,
  LLP_SEC40B_BALANCE_BPS,
  LLP_SEC40B_FIRST_BAND_BPS,
  LLP_SEC40B_FIRST_PROFIT_BAND_PAISE,
  LLP_SEC40B_MIN_FIRST_BAND_PAISE,
  LLP_SURCHARGE_BPS,
  LLP_SURCHARGE_THRESHOLD_PAISE,
  LTCG_LISTED_EQUITY_EXEMPTION_PAISE,
  LTCG_LISTED_EQUITY_RATE_BPS,
  LTCG_OTHER_RATE_BPS,
  NEW_REGIME_EMPLOYER_NPS_MAX_BPS,
  NEW_REGIME_FAMILY_PENSION_CAP_PAISE,
  NEW_REGIME_REBATE_LIMIT_PAISE,
  NEW_REGIME_REBATE_MAX_PAISE,
  NEW_REGIME_SLABS_2026,
  NEW_REGIME_STANDARD_DEDUCTION_PAISE,
  NEW_REGIME_SURCHARGE_BANDS,
  OLD_REGIME_24B_CAP_PAISE,
  OLD_REGIME_80C_CAP_PAISE,
  OLD_REGIME_80CCD1B_CAP_PAISE,
  OLD_REGIME_80D_CAP_PAISE,
  OLD_REGIME_EMPLOYER_NPS_MAX_BPS,
  OLD_REGIME_REBATE_LIMIT_PAISE,
  OLD_REGIME_REBATE_MAX_PAISE,
  OLD_REGIME_STANDARD_DEDUCTION_PAISE,
  OLD_REGIME_SURCHARGE_BANDS,
  ONE_LAKH_PAISE,
  SEC58_BUSINESS_BASE_CAP_PAISE,
  SEC58_BUSINESS_CASH_RATE_BPS,
  SEC58_BUSINESS_DIGITAL_RATE_BPS,
  SEC58_BUSINESS_ENHANCED_CAP_PAISE,
  SEC58_ENHANCED_CASH_LIMIT_PERCENT,
  SEC58_PROFESSION_BASE_CAP_PAISE,
  SEC58_PROFESSION_ENHANCED_CAP_PAISE,
  SEC58_PROFESSION_RATE_BPS,
  SPECIAL_INCOME_MAX_SURCHARGE_BPS,
  STCG_LISTED_EQUITY_RATE_BPS,
  TAX_STATUTORY_DISCLAIMER,
  TAX_YEAR_2026_LABEL,
  computeRateBpsHalfUp,
  formatBpsAsPercent,
  formatInrPaise,
  getOldRegimeSlabs,
  maxBigInt,
  minBigInt,
  mulBpsHalfUp,
  nonNegativePaise,
  truncateRule119APaise,
  type SurchargeBandRule,
  type TaxAgeBand,
  type TaxSlabRule,
} from "./taxYear2026Rules.js";

// ============================================================================
// 1. INDIVIDUAL INCOME TAX — NEW vs OLD REGIME COMPARISON
// ============================================================================

export interface IndividualTaxInput {
  readonly salaryIncomePaise?: bigint;
  readonly businessIncomePaise?: bigint;
  readonly otherIncomePaise?: bigint;
  readonly familyPensionIncomePaise?: bigint;
  readonly dividendIncomePaise?: bigint;
  readonly basicSalaryPaise?: bigint;
  readonly employerNpsPaise?: bigint;
  readonly stcgEquityPaise?: bigint;
  readonly ltcgEquityPaise?: bigint;
  readonly ltcgOtherPaise?: bigint;
  readonly isResident?: boolean;
  readonly isSalaried?: boolean;
  readonly ageBand?: TaxAgeBand;
  readonly deduction80CPaise?: bigint;
  readonly deduction80CCD1BPaise?: bigint;
  readonly deduction80DPaise?: bigint;
  readonly hraExemptionPaise?: bigint;
  readonly homeLoanInterest24bPaise?: bigint;
  readonly deduction80EPaise?: bigint;
  readonly deduction80GPaise?: bigint;
}

export interface SlabLineResult {
  readonly label: string;
  readonly rateBps: bigint;
  readonly taxableInSlabPaise: bigint;
  readonly taxPaise: bigint;
}

export interface CapitalGainsBreakdown {
  readonly stcgEquityPaise: bigint;
  readonly stcgEquityTaxPaise: bigint;
  readonly ltcgEquityGrossPaise: bigint;
  readonly ltcgEquityExemptionPaise: bigint;
  readonly ltcgEquityTaxablePaise: bigint;
  readonly ltcgEquityTaxPaise: bigint;
  readonly ltcgOtherPaise: bigint;
  readonly ltcgOtherTaxPaise: bigint;
  readonly totalSpecialRateTaxPaise: bigint;
}

export interface IndividualRegimeResult {
  readonly regime: "NEW" | "OLD";
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly grossNormalIncomePaise: bigint;
  readonly standardDeductionPaise: bigint;
  readonly otherDeductionsPaise: bigint;
  readonly totalDeductionsPaise: bigint;
  readonly normalTaxableIncomePaise: bigint;
  readonly totalTaxableIncomePaise: bigint;
  readonly slabBreakdown: readonly SlabLineResult[];
  readonly normalSlabTaxPaise: bigint;
  readonly rebateSec157Paise: bigint;
  readonly rebateMarginalReliefPaise: bigint;
  readonly normalTaxAfterRebatePaise: bigint;
  readonly capitalGains: CapitalGainsBreakdown;
  readonly specialRateTaxPaise: bigint;
  readonly taxBeforeSurchargePaise: bigint;
  readonly surchargeBandLabel: string;
  readonly surchargeRateBps: bigint;
  readonly rawSurchargePaise: bigint;
  readonly surchargeMarginalReliefPaise: bigint;
  readonly surchargeAfterReliefPaise: bigint;
  readonly taxPlusSurchargePaise: bigint;
  readonly cessPaise: bigint;
  readonly totalTaxPaise: bigint;
  readonly effectiveRateBps: bigint;
  readonly marginalRateBps: bigint;
}

export interface IndividualTaxComparisonResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly isResident: boolean;
  readonly ageBand: TaxAgeBand;
  readonly newRegime: IndividualRegimeResult;
  readonly oldRegime: IndividualRegimeResult;
  readonly recommendedRegime: "NEW" | "OLD" | "TIE";
  readonly deltaPaise: bigint; // positive when NEW saves money over OLD; negative when OLD saves
  readonly absoluteSavingsPaise: bigint;
  readonly savingsSummary: string;
}

function computeSlabTax(
  taxableIncomePaise: bigint,
  slabs: readonly TaxSlabRule[]
): {
  readonly slabTaxPaise: bigint;
  readonly slabBreakdown: readonly SlabLineResult[];
  readonly marginalRateBps: bigint;
} {
  const safeIncome = nonNegativePaise(taxableIncomePaise);
  let lowerBound = 0n;
  let totalTax = 0n;
  let marginalRateBps = 0n;
  const lines: SlabLineResult[] = [];

  for (const slab of slabs) {
    const upperBound = slab.upToPaise;
    let slice = 0n;
    if (safeIncome > lowerBound) {
      if (upperBound === null) {
        slice = safeIncome - lowerBound;
      } else {
        slice = minBigInt(safeIncome, upperBound) - lowerBound;
      }
    }
    const taxPaise = mulBpsHalfUp(slice, slab.rateBps);
    totalTax += taxPaise;
    if (slice > 0n) {
      marginalRateBps = slab.rateBps;
    }
    lines.push({
      label: slab.label,
      rateBps: slab.rateBps,
      taxableInSlabPaise: slice,
      taxPaise,
    });
    if (upperBound === null) break;
    lowerBound = upperBound;
  }

  return {
    slabTaxPaise: totalTax,
    slabBreakdown: lines,
    marginalRateBps,
  };
}

function computeCapitalGains(input: IndividualTaxInput): CapitalGainsBreakdown {
  const stcgEquityPaise = nonNegativePaise(input.stcgEquityPaise ?? 0n);
  const stcgEquityTaxPaise = mulBpsHalfUp(stcgEquityPaise, STCG_LISTED_EQUITY_RATE_BPS);

  const ltcgEquityGrossPaise = nonNegativePaise(input.ltcgEquityPaise ?? 0n);
  const ltcgEquityExemptionPaise = minBigInt(
    ltcgEquityGrossPaise,
    LTCG_LISTED_EQUITY_EXEMPTION_PAISE
  );
  const ltcgEquityTaxablePaise = nonNegativePaise(ltcgEquityGrossPaise - ltcgEquityExemptionPaise);
  const ltcgEquityTaxPaise = mulBpsHalfUp(ltcgEquityTaxablePaise, LTCG_LISTED_EQUITY_RATE_BPS);

  const ltcgOtherPaise = nonNegativePaise(input.ltcgOtherPaise ?? 0n);
  const ltcgOtherTaxPaise = mulBpsHalfUp(ltcgOtherPaise, LTCG_OTHER_RATE_BPS);

  return {
    stcgEquityPaise,
    stcgEquityTaxPaise,
    ltcgEquityGrossPaise,
    ltcgEquityExemptionPaise,
    ltcgEquityTaxablePaise,
    ltcgEquityTaxPaise,
    ltcgOtherPaise,
    ltcgOtherTaxPaise,
    totalSpecialRateTaxPaise: stcgEquityTaxPaise + ltcgEquityTaxPaise + ltcgOtherTaxPaise,
  };
}

function findSurchargeBand(
  incomePaise: bigint,
  bands: readonly SurchargeBandRule[]
): { readonly thresholdPaise: bigint; readonly rateBps: bigint; readonly label: string } {
  let matched: { thresholdPaise: bigint; rateBps: bigint; label: string } = {
    thresholdPaise: 0n,
    rateBps: 0n,
    label: "None (0%)",
  };
  for (const band of bands) {
    if (incomePaise > band.thresholdPaise) {
      matched = {
        thresholdPaise: band.thresholdPaise,
        rateBps: band.rateBps,
        label: band.label,
      };
    }
  }
  return matched;
}

function computeNormalTaxAfterRebate(
  normalTaxablePaise: bigint,
  slabs: readonly TaxSlabRule[],
  regime: "NEW" | "OLD",
  isResident: boolean
): {
  readonly normalSlabTaxPaise: bigint;
  readonly slabBreakdown: readonly SlabLineResult[];
  readonly marginalRateBps: bigint;
  readonly rebatePaise: bigint;
  readonly rebateMarginalReliefPaise: bigint;
  readonly normalTaxAfterRebatePaise: bigint;
} {
  const slabRes = computeSlabTax(normalTaxablePaise, slabs);
  if (!isResident) {
    return {
      normalSlabTaxPaise: slabRes.slabTaxPaise,
      slabBreakdown: slabRes.slabBreakdown,
      marginalRateBps: slabRes.marginalRateBps,
      rebatePaise: 0n,
      rebateMarginalReliefPaise: 0n,
      normalTaxAfterRebatePaise: slabRes.slabTaxPaise,
    };
  }

  if (regime === "NEW") {
    if (normalTaxablePaise <= NEW_REGIME_REBATE_LIMIT_PAISE) {
      const rebatePaise = minBigInt(slabRes.slabTaxPaise, NEW_REGIME_REBATE_MAX_PAISE);
      return {
        normalSlabTaxPaise: slabRes.slabTaxPaise,
        slabBreakdown: slabRes.slabBreakdown,
        marginalRateBps: slabRes.marginalRateBps,
        rebatePaise,
        rebateMarginalReliefPaise: 0n,
        normalTaxAfterRebatePaise: nonNegativePaise(slabRes.slabTaxPaise - rebatePaise),
      };
    }
    const excessOverLimit = normalTaxablePaise - NEW_REGIME_REBATE_LIMIT_PAISE;
    if (slabRes.slabTaxPaise > excessOverLimit) {
      const relief = slabRes.slabTaxPaise - excessOverLimit;
      return {
        normalSlabTaxPaise: slabRes.slabTaxPaise,
        slabBreakdown: slabRes.slabBreakdown,
        marginalRateBps: slabRes.marginalRateBps,
        rebatePaise: 0n,
        rebateMarginalReliefPaise: relief,
        normalTaxAfterRebatePaise: excessOverLimit,
      };
    }
    return {
      normalSlabTaxPaise: slabRes.slabTaxPaise,
      slabBreakdown: slabRes.slabBreakdown,
      marginalRateBps: slabRes.marginalRateBps,
      rebatePaise: 0n,
      rebateMarginalReliefPaise: 0n,
      normalTaxAfterRebatePaise: slabRes.slabTaxPaise,
    };
  }

  // Old Regime resident rebate: up to ₹12,500 when normal taxable income <= ₹5,00,000
  if (normalTaxablePaise <= OLD_REGIME_REBATE_LIMIT_PAISE) {
    const rebatePaise = minBigInt(slabRes.slabTaxPaise, OLD_REGIME_REBATE_MAX_PAISE);
    return {
      normalSlabTaxPaise: slabRes.slabTaxPaise,
      slabBreakdown: slabRes.slabBreakdown,
      marginalRateBps: slabRes.marginalRateBps,
      rebatePaise,
      rebateMarginalReliefPaise: 0n,
      normalTaxAfterRebatePaise: nonNegativePaise(slabRes.slabTaxPaise - rebatePaise),
    };
  }

  return {
    normalSlabTaxPaise: slabRes.slabTaxPaise,
    slabBreakdown: slabRes.slabBreakdown,
    marginalRateBps: slabRes.marginalRateBps,
    rebatePaise: 0n,
    rebateMarginalReliefPaise: 0n,
    normalTaxAfterRebatePaise: slabRes.slabTaxPaise,
  };
}

function computeIndividualSurchargeWithRelief(params: {
  readonly normalTaxablePaise: bigint;
  readonly dividendTaxablePaise: bigint;
  readonly normalTaxAfterRebatePaise: bigint;
  readonly stcgEquityPaise: bigint;
  readonly ltcgEquityTaxablePaise: bigint;
  readonly ltcgOtherPaise: bigint;
  readonly specialRateTaxPaise: bigint;
  readonly slabs: readonly TaxSlabRule[];
  readonly bands: readonly SurchargeBandRule[];
  readonly regime: "NEW" | "OLD";
  readonly isResident: boolean;
}): {
  readonly bandLabel: string;
  readonly rateBps: bigint;
  readonly rawSurchargePaise: bigint;
  readonly marginalReliefPaise: bigint;
  readonly surchargeAfterReliefPaise: bigint;
} {
  const totalTaxableIncome =
    params.normalTaxablePaise +
    params.stcgEquityPaise +
    params.ltcgEquityTaxablePaise +
    params.ltcgOtherPaise;

  const band = findSurchargeBand(totalTaxableIncome, params.bands);
  if (band.rateBps === 0n) {
    return {
      bandLabel: band.label,
      rateBps: 0n,
      rawSurchargePaise: 0n,
      marginalReliefPaise: 0n,
      surchargeAfterReliefPaise: 0n,
    };
  }

  const cappedRateBps = minBigInt(band.rateBps, SPECIAL_INCOME_MAX_SURCHARGE_BPS);
  const dividendShareTaxPaise =
    params.normalTaxablePaise > 0n && params.dividendTaxablePaise > 0n
      ? (params.normalTaxAfterRebatePaise *
          minBigInt(params.dividendTaxablePaise, params.normalTaxablePaise)) /
        params.normalTaxablePaise
      : 0n;
  const nonDividendNormalTaxPaise = nonNegativePaise(
    params.normalTaxAfterRebatePaise - dividendShareTaxPaise
  );

  const rawNormalSurcharge = mulBpsHalfUp(nonDividendNormalTaxPaise, band.rateBps);
  const rawDividendSurcharge = mulBpsHalfUp(dividendShareTaxPaise, cappedRateBps);
  const rawSpecialSurcharge = mulBpsHalfUp(params.specialRateTaxPaise, cappedRateBps);
  const rawSurchargePaise = rawNormalSurcharge + rawDividendSurcharge + rawSpecialSurcharge;

  const totalBaseTax = params.normalTaxAfterRebatePaise + params.specialRateTaxPaise;
  const rawTotalTaxWithSurcharge = totalBaseTax + rawSurchargePaise;

  // Statutory marginal relief at band threshold T: reduce excess income from highest-rate buckets first.
  const threshold = band.thresholdPaise;
  let remainingToTrim = totalTaxableIncome - threshold;

  const nonDivNormal = nonNegativePaise(
    params.normalTaxablePaise - minBigInt(params.dividendTaxablePaise, params.normalTaxablePaise)
  );
  const trimNonDiv = minBigInt(nonDivNormal, remainingToTrim);
  remainingToTrim -= trimNonDiv;

  const trimDiv = minBigInt(minBigInt(params.dividendTaxablePaise, params.normalTaxablePaise), remainingToTrim);
  remainingToTrim -= trimDiv;

  const trimStcg = minBigInt(params.stcgEquityPaise, remainingToTrim);
  remainingToTrim -= trimStcg;

  const trimLtcgOther = minBigInt(params.ltcgOtherPaise, remainingToTrim);
  remainingToTrim -= trimLtcgOther;

  const trimLtcgEq = minBigInt(params.ltcgEquityTaxablePaise, remainingToTrim);

  const normalAtThreshold = (nonDivNormal - trimNonDiv) + (minBigInt(params.dividendTaxablePaise, params.normalTaxablePaise) - trimDiv);
  const divAtThreshold = minBigInt(params.dividendTaxablePaise, params.normalTaxablePaise) - trimDiv;
  const stcgAtThreshold = params.stcgEquityPaise - trimStcg;
  const ltcgOtherAtThreshold = params.ltcgOtherPaise - trimLtcgOther;
  const ltcgEqAtThreshold = params.ltcgEquityTaxablePaise - trimLtcgEq;

  const thresholdNormalTaxRes = computeNormalTaxAfterRebate(
    normalAtThreshold,
    params.slabs,
    params.regime,
    params.isResident
  );
  const thresholdSpecialTax =
    mulBpsHalfUp(stcgAtThreshold, STCG_LISTED_EQUITY_RATE_BPS) +
    mulBpsHalfUp(ltcgOtherAtThreshold, LTCG_OTHER_RATE_BPS) +
    mulBpsHalfUp(ltcgEqAtThreshold, LTCG_LISTED_EQUITY_RATE_BPS);

  const prevBand = findSurchargeBand(threshold, params.bands);
  const prevCappedBps = minBigInt(prevBand.rateBps, SPECIAL_INCOME_MAX_SURCHARGE_BPS);
  const thDivTax =
    normalAtThreshold > 0n && divAtThreshold > 0n
      ? (thresholdNormalTaxRes.normalTaxAfterRebatePaise * divAtThreshold) / normalAtThreshold
      : 0n;
  const thNonDivTax = nonNegativePaise(thresholdNormalTaxRes.normalTaxAfterRebatePaise - thDivTax);

  const taxAtThresholdWithSurcharge =
    thresholdNormalTaxRes.normalTaxAfterRebatePaise +
    thresholdSpecialTax +
    mulBpsHalfUp(thNonDivTax, prevBand.rateBps) +
    mulBpsHalfUp(thDivTax, prevCappedBps) +
    mulBpsHalfUp(thresholdSpecialTax, prevCappedBps);

  const maxAllowedTax = taxAtThresholdWithSurcharge + (totalTaxableIncome - threshold);
  if (rawTotalTaxWithSurcharge > maxAllowedTax) {
    const marginalReliefPaise = rawTotalTaxWithSurcharge - maxAllowedTax;
    const surchargeAfterReliefPaise = nonNegativePaise(rawSurchargePaise - marginalReliefPaise);
    return {
      bandLabel: band.label,
      rateBps: band.rateBps,
      rawSurchargePaise,
      marginalReliefPaise,
      surchargeAfterReliefPaise,
    };
  }

  return {
    bandLabel: band.label,
    rateBps: band.rateBps,
    rawSurchargePaise,
    marginalReliefPaise: 0n,
    surchargeAfterReliefPaise: rawSurchargePaise,
  };
}

function evaluateIndividualRegime(
  input: IndividualTaxInput,
  regime: "NEW" | "OLD"
): IndividualRegimeResult {
  const isResident = input.isResident ?? true;
  const ageBand: TaxAgeBand = input.ageBand ?? "BELOW_60";
  const salary = nonNegativePaise(input.salaryIncomePaise ?? 0n);
  const business = nonNegativePaise(input.businessIncomePaise ?? 0n);
  const other = nonNegativePaise(input.otherIncomePaise ?? 0n);
  const familyPension = nonNegativePaise(input.familyPensionIncomePaise ?? 0n);
  const dividend = nonNegativePaise(input.dividendIncomePaise ?? 0n);
  const isSalaried = input.isSalaried ?? salary > 0n;

  const grossNormalIncomePaise = salary + business + other + familyPension + dividend;

  const standardDeductionCap =
    regime === "NEW" ? NEW_REGIME_STANDARD_DEDUCTION_PAISE : OLD_REGIME_STANDARD_DEDUCTION_PAISE;
  const standardDeductionPaise = isSalaried ? minBigInt(salary, standardDeductionCap) : 0n;

  const npsBaseSalary = nonNegativePaise(input.basicSalaryPaise ?? salary);
  const npsCapBps = regime === "NEW" ? NEW_REGIME_EMPLOYER_NPS_MAX_BPS : OLD_REGIME_EMPLOYER_NPS_MAX_BPS;
  const allowableEmployerNps = minBigInt(
    nonNegativePaise(input.employerNpsPaise ?? 0n),
    mulBpsHalfUp(npsBaseSalary, npsCapBps)
  );

  let otherDeductionsPaise = allowableEmployerNps;
  if (regime === "NEW") {
    const familyPensionDed = minBigInt(
      familyPension / 3n,
      minBigInt(familyPension, NEW_REGIME_FAMILY_PENSION_CAP_PAISE)
    );
    otherDeductionsPaise += familyPensionDed;
  } else {
    const d80C = minBigInt(nonNegativePaise(input.deduction80CPaise ?? 0n), OLD_REGIME_80C_CAP_PAISE);
    const d80CCD1B = minBigInt(
      nonNegativePaise(input.deduction80CCD1BPaise ?? 0n),
      OLD_REGIME_80CCD1B_CAP_PAISE
    );
    const d80D = minBigInt(nonNegativePaise(input.deduction80DPaise ?? 0n), OLD_REGIME_80D_CAP_PAISE);
    const hra = nonNegativePaise(input.hraExemptionPaise ?? 0n);
    const d24b = minBigInt(
      nonNegativePaise(input.homeLoanInterest24bPaise ?? 0n),
      OLD_REGIME_24B_CAP_PAISE
    );
    const d80E = nonNegativePaise(input.deduction80EPaise ?? 0n);
    const d80G = nonNegativePaise(input.deduction80GPaise ?? 0n);
    otherDeductionsPaise += d80C + d80CCD1B + d80D + hra + d24b + d80E + d80G;
  }

  const totalDeductionsPaise = minBigInt(
    grossNormalIncomePaise,
    standardDeductionPaise + otherDeductionsPaise
  );
  const normalTaxableIncomePaise = nonNegativePaise(grossNormalIncomePaise - totalDeductionsPaise);

  const slabs = regime === "NEW" ? NEW_REGIME_SLABS_2026 : getOldRegimeSlabs(ageBand);
  const surchargeBands =
    regime === "NEW" ? NEW_REGIME_SURCHARGE_BANDS : OLD_REGIME_SURCHARGE_BANDS;

  const normalTaxRes = computeNormalTaxAfterRebate(
    normalTaxableIncomePaise,
    slabs,
    regime,
    isResident
  );

  const capitalGains = computeCapitalGains(input);
  const totalTaxableIncomePaise =
    normalTaxableIncomePaise +
    capitalGains.stcgEquityPaise +
    capitalGains.ltcgEquityTaxablePaise +
    capitalGains.ltcgOtherPaise;

  const taxBeforeSurchargePaise =
    normalTaxRes.normalTaxAfterRebatePaise + capitalGains.totalSpecialRateTaxPaise;

  const surchargeRes = computeIndividualSurchargeWithRelief({
    normalTaxablePaise: normalTaxableIncomePaise,
    dividendTaxablePaise: dividend,
    normalTaxAfterRebatePaise: normalTaxRes.normalTaxAfterRebatePaise,
    stcgEquityPaise: capitalGains.stcgEquityPaise,
    ltcgEquityTaxablePaise: capitalGains.ltcgEquityTaxablePaise,
    ltcgOtherPaise: capitalGains.ltcgOtherPaise,
    specialRateTaxPaise: capitalGains.totalSpecialRateTaxPaise,
    slabs,
    bands: surchargeBands,
    regime,
    isResident,
  });

  const taxPlusSurchargePaise = taxBeforeSurchargePaise + surchargeRes.surchargeAfterReliefPaise;
  const cessPaise = mulBpsHalfUp(taxPlusSurchargePaise, HEALTH_EDUCATION_CESS_BPS);
  const totalTaxPaise = taxPlusSurchargePaise + cessPaise;

  const grossAllIncome =
    grossNormalIncomePaise +
    capitalGains.stcgEquityPaise +
    capitalGains.ltcgEquityGrossPaise +
    capitalGains.ltcgOtherPaise;

  const effectiveRateBps = computeRateBpsHalfUp(totalTaxPaise, grossAllIncome);

  return {
    regime,
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    grossNormalIncomePaise,
    standardDeductionPaise,
    otherDeductionsPaise,
    totalDeductionsPaise,
    normalTaxableIncomePaise,
    totalTaxableIncomePaise,
    slabBreakdown: normalTaxRes.slabBreakdown,
    normalSlabTaxPaise: normalTaxRes.normalSlabTaxPaise,
    rebateSec157Paise: normalTaxRes.rebatePaise,
    rebateMarginalReliefPaise: normalTaxRes.rebateMarginalReliefPaise,
    normalTaxAfterRebatePaise: normalTaxRes.normalTaxAfterRebatePaise,
    capitalGains,
    specialRateTaxPaise: capitalGains.totalSpecialRateTaxPaise,
    taxBeforeSurchargePaise,
    surchargeBandLabel: surchargeRes.bandLabel,
    surchargeRateBps: surchargeRes.rateBps,
    rawSurchargePaise: surchargeRes.rawSurchargePaise,
    surchargeMarginalReliefPaise: surchargeRes.marginalReliefPaise,
    surchargeAfterReliefPaise: surchargeRes.surchargeAfterReliefPaise,
    taxPlusSurchargePaise,
    cessPaise,
    totalTaxPaise,
    effectiveRateBps,
    marginalRateBps: normalTaxRes.marginalRateBps,
  };
}

export function calculateIndividualTaxComparison(
  input: IndividualTaxInput
): IndividualTaxComparisonResult {
  const isResident = input.isResident ?? true;
  const ageBand: TaxAgeBand = input.ageBand ?? "BELOW_60";
  const newRegime = evaluateIndividualRegime(input, "NEW");
  const oldRegime = evaluateIndividualRegime(input, "OLD");

  const deltaPaise = oldRegime.totalTaxPaise - newRegime.totalTaxPaise;
  const recommendedRegime: "NEW" | "OLD" | "TIE" =
    deltaPaise > 0n ? "NEW" : deltaPaise < 0n ? "OLD" : "TIE";
  const absoluteSavingsPaise = deltaPaise < 0n ? -deltaPaise : deltaPaise;

  const savingsSummary =
    recommendedRegime === "NEW"
      ? `New Regime saves ${formatInrPaise(absoluteSavingsPaise)} over Old Regime.`
      : recommendedRegime === "OLD"
        ? `Old Regime saves ${formatInrPaise(absoluteSavingsPaise)} over New Regime.`
        : "Both regimes result in identical tax liability.";

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    isResident,
    ageBand,
    newRegime,
    oldRegime,
    recommendedRegime,
    deltaPaise,
    absoluteSavingsPaise,
    savingsSummary,
  };
}

// ============================================================================
// 2. PRESUMPTIVE TAXATION — SECTION 58, INCOME-TAX ACT, 2025 (44AD / 44ADA)
// ============================================================================

export type PresumptiveEntityType =
  | "INDIVIDUAL"
  | "HUF"
  | "PARTNERSHIP_FIRM"
  | "LLP"
  | "PRIVATE_LIMITED"
  | "COMPANY";

export interface PresumptiveTaxInput {
  readonly category: "BUSINESS" | "PROFESSION";
  readonly entityType?: PresumptiveEntityType;
  readonly grossReceiptsPaise: bigint;
  readonly digitalReceiptsPaise?: bigint;
  readonly cashReceiptsPaise?: bigint;
  readonly declaredProfitPaise?: bigint;
  readonly isCommissionOrAgencyBusiness?: boolean;
  readonly isResident?: boolean;
  readonly ageBand?: TaxAgeBand;
  readonly otherIncomePaise?: bigint;
  readonly oldRegimeDeductions?: Pick<
    IndividualTaxInput,
    | "deduction80CPaise"
    | "deduction80CCD1BPaise"
    | "deduction80DPaise"
    | "hraExemptionPaise"
    | "homeLoanInterest24bPaise"
    | "deduction80EPaise"
    | "deduction80GPaise"
  >;
}

export interface PresumptiveTaxResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly sectionCitation: string;
  readonly category: "BUSINESS" | "PROFESSION";
  readonly entityType: PresumptiveEntityType;
  readonly eligible: boolean;
  readonly ineligibilityReasons: readonly string[];
  readonly grossReceiptsPaise: bigint;
  readonly digitalReceiptsPaise: bigint;
  readonly cashReceiptsPaise: bigint;
  readonly cashShareBps: bigint;
  readonly isCashWithin5Percent: boolean;
  readonly applicableTurnoverCapPaise: bigint;
  readonly minimumDeemedProfitPaise: bigint;
  readonly taxableDeemedProfitPaise: bigint;
  readonly deemedProfitMarginBps: bigint;
  readonly advanceTaxRule: "SINGLE_INSTALLMENT_MARCH_15";
  readonly individualComparison: IndividualTaxComparisonResult | null;
  readonly bestRegimeTaxPaise: bigint;
}

export function calculatePresumptiveTax(input: PresumptiveTaxInput): PresumptiveTaxResult {
  const entityType: PresumptiveEntityType = input.entityType ?? "INDIVIDUAL";
  const gross = nonNegativePaise(input.grossReceiptsPaise);

  let digitalReceiptsPaise: bigint;
  let cashReceiptsPaise: bigint;
  if (input.digitalReceiptsPaise !== undefined && input.cashReceiptsPaise !== undefined) {
    digitalReceiptsPaise = nonNegativePaise(input.digitalReceiptsPaise);
    cashReceiptsPaise = nonNegativePaise(input.cashReceiptsPaise);
  } else if (input.digitalReceiptsPaise !== undefined) {
    digitalReceiptsPaise = minBigInt(gross, nonNegativePaise(input.digitalReceiptsPaise));
    cashReceiptsPaise = nonNegativePaise(gross - digitalReceiptsPaise);
  } else if (input.cashReceiptsPaise !== undefined) {
    cashReceiptsPaise = minBigInt(gross, nonNegativePaise(input.cashReceiptsPaise));
    digitalReceiptsPaise = nonNegativePaise(gross - cashReceiptsPaise);
  } else {
    digitalReceiptsPaise = gross;
    cashReceiptsPaise = 0n;
  }

  const normalizedGross = maxBigInt(gross, digitalReceiptsPaise + cashReceiptsPaise);
  const cashShareBps = computeRateBpsHalfUp(cashReceiptsPaise, normalizedGross);
  const isCashWithin5Percent =
    normalizedGross === 0n || cashReceiptsPaise * 100n <= normalizedGross * SEC58_ENHANCED_CASH_LIMIT_PERCENT;

  const applicableTurnoverCapPaise =
    input.category === "BUSINESS"
      ? isCashWithin5Percent
        ? SEC58_BUSINESS_ENHANCED_CAP_PAISE
        : SEC58_BUSINESS_BASE_CAP_PAISE
      : isCashWithin5Percent
        ? SEC58_PROFESSION_ENHANCED_CAP_PAISE
        : SEC58_PROFESSION_BASE_CAP_PAISE;

  const ineligibilityReasons: string[] = [];
  if (entityType === "LLP" || entityType === "PRIVATE_LIMITED" || entityType === "COMPANY") {
    ineligibilityReasons.push(
      `Entity type ${entityType.replaceAll("_", " ")} is ineligible for presumptive taxation under Section 58.`
    );
  }
  if (input.category === "BUSINESS" && input.isCommissionOrAgencyBusiness) {
    ineligibilityReasons.push(
      "Commission, brokerage, and agency businesses are ineligible for Section 58 presumptive business scheme."
    );
  }
  if (normalizedGross > applicableTurnoverCapPaise) {
    ineligibilityReasons.push(
      `Gross receipts (${formatInrPaise(normalizedGross, { showPaise: false })}) exceed the Section 58 limit of ${formatInrPaise(applicableTurnoverCapPaise, { showPaise: false })} (cash share ${formatBpsAsPercent(cashShareBps)}).`
    );
  }

  const minimumDeemedProfitPaise =
    input.category === "BUSINESS"
      ? mulBpsHalfUp(digitalReceiptsPaise, SEC58_BUSINESS_DIGITAL_RATE_BPS) +
        mulBpsHalfUp(cashReceiptsPaise, SEC58_BUSINESS_CASH_RATE_BPS)
      : mulBpsHalfUp(normalizedGross, SEC58_PROFESSION_RATE_BPS);

  const taxableDeemedProfitPaise = maxBigInt(
    minimumDeemedProfitPaise,
    nonNegativePaise(input.declaredProfitPaise ?? 0n)
  );
  const deemedProfitMarginBps = computeRateBpsHalfUp(taxableDeemedProfitPaise, normalizedGross);
  const eligible = ineligibilityReasons.length === 0;

  let individualComparison: IndividualTaxComparisonResult | null = null;
  let bestRegimeTaxPaise = 0n;
  if (eligible && (entityType === "INDIVIDUAL" || entityType === "HUF")) {
    individualComparison = calculateIndividualTaxComparison({
      businessIncomePaise: taxableDeemedProfitPaise,
      otherIncomePaise: input.otherIncomePaise ?? 0n,
      isSalaried: false,
      isResident: input.isResident ?? true,
      ageBand: input.ageBand ?? "BELOW_60",
      ...input.oldRegimeDeductions,
    });
    bestRegimeTaxPaise = minBigInt(
      individualComparison.newRegime.totalTaxPaise,
      individualComparison.oldRegime.totalTaxPaise
    );
  }

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    sectionCitation:
      input.category === "BUSINESS"
        ? "Section 58 (Business — erstwhile 44AD), Income-tax Act, 2025"
        : "Section 58 (Profession — erstwhile 44ADA), Income-tax Act, 2025",
    category: input.category,
    entityType,
    eligible,
    ineligibilityReasons,
    grossReceiptsPaise: normalizedGross,
    digitalReceiptsPaise,
    cashReceiptsPaise,
    cashShareBps,
    isCashWithin5Percent,
    applicableTurnoverCapPaise,
    minimumDeemedProfitPaise,
    taxableDeemedProfitPaise,
    deemedProfitMarginBps,
    advanceTaxRule: "SINGLE_INSTALLMENT_MARCH_15",
    individualComparison,
    bestRegimeTaxPaise,
  };
}

// ============================================================================
// 3. FLAT-RATE ENTITY SURCHARGE HELPER (CORPORATE NORMAL, MAT & LLP)
// ============================================================================

function computeFlatRateTaxWithMarginalRelief(
  taxableIncomePaise: bigint,
  baseRateBps: bigint,
  bands: readonly SurchargeBandRule[]
): {
  readonly baseTaxPaise: bigint;
  readonly surchargeBandLabel: string;
  readonly surchargeRateBps: bigint;
  readonly rawSurchargePaise: bigint;
  readonly surchargeMarginalReliefPaise: bigint;
  readonly surchargeAfterReliefPaise: bigint;
  readonly taxPlusSurchargePaise: bigint;
  readonly cessPaise: bigint;
  readonly totalTaxPaise: bigint;
  readonly effectiveRateBps: bigint;
} {
  const income = nonNegativePaise(taxableIncomePaise);
  const baseTaxPaise = mulBpsHalfUp(income, baseRateBps);
  const band = findSurchargeBand(income, bands);
  const rawSurchargePaise = mulBpsHalfUp(baseTaxPaise, band.rateBps);
  let surchargeMarginalReliefPaise = 0n;
  let surchargeAfterReliefPaise = rawSurchargePaise;

  if (band.rateBps > 0n) {
    const prevBand = findSurchargeBand(band.thresholdPaise, bands);
    const baseAtThreshold = mulBpsHalfUp(band.thresholdPaise, baseRateBps);
    const surchargeAtThreshold = mulBpsHalfUp(baseAtThreshold, prevBand.rateBps);
    const maxAllowedTax = baseAtThreshold + surchargeAtThreshold + (income - band.thresholdPaise);
    const rawTotal = baseTaxPaise + rawSurchargePaise;
    if (rawTotal > maxAllowedTax) {
      surchargeMarginalReliefPaise = rawTotal - maxAllowedTax;
      surchargeAfterReliefPaise = nonNegativePaise(rawSurchargePaise - surchargeMarginalReliefPaise);
    }
  }

  const taxPlusSurchargePaise = baseTaxPaise + surchargeAfterReliefPaise;
  const cessPaise = mulBpsHalfUp(taxPlusSurchargePaise, HEALTH_EDUCATION_CESS_BPS);
  const totalTaxPaise = taxPlusSurchargePaise + cessPaise;

  return {
    baseTaxPaise,
    surchargeBandLabel: band.label,
    surchargeRateBps: band.rateBps,
    rawSurchargePaise,
    surchargeMarginalReliefPaise,
    surchargeAfterReliefPaise,
    taxPlusSurchargePaise,
    cessPaise,
    totalTaxPaise,
    effectiveRateBps: computeRateBpsHalfUp(totalTaxPaise, income),
  };
}

// ============================================================================
// 4. DOMESTIC COMPANIES — SECTION 200 (22%), SEC 201 (15%) & NORMAL + 14% MAT
// ============================================================================

export interface CorporateTaxInput {
  readonly taxableIncomePaise: bigint;
  readonly bookProfitPaise?: bigint;
  readonly baseYearTurnoverPaise?: bigint;
  readonly broughtForwardMatCreditPaise?: bigint;
}

export interface CorporateRegimeBreakdown {
  readonly regime: "SECTION_200" | "SECTION_201" | "NORMAL";
  readonly sectionCitation: string;
  readonly baseRateBps: bigint;
  readonly baseTaxPaise: bigint;
  readonly surchargeRateBps: bigint;
  readonly rawSurchargePaise: bigint;
  readonly surchargeMarginalReliefPaise: bigint;
  readonly surchargeAfterReliefPaise: bigint;
  readonly cessPaise: bigint;
  readonly grossTotalTaxPaise: bigint;
  readonly matTaxPaise: bigint;
  readonly isMatTriggered: boolean;
  readonly matCreditAvailablePaise: bigint;
  readonly matCreditCapPaise: bigint;
  readonly matCreditUsedPaise: bigint;
  readonly netPayableTaxPaise: bigint;
  readonly effectiveRateBps: bigint;
}

export interface CorporateTaxComparisonResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly taxableIncomePaise: bigint;
  readonly bookProfitPaise: bigint;
  readonly baseYearTurnoverPaise: bigint;
  readonly section200: CorporateRegimeBreakdown;
  readonly section201: CorporateRegimeBreakdown;
  readonly normalRegime: CorporateRegimeBreakdown;
  readonly recommendedBetween200AndNormal: "SECTION_200" | "NORMAL" | "TIE";
  readonly savingsWithSection200Paise: bigint;
}

export function calculateCorporateTaxComparison(
  input: CorporateTaxInput
): CorporateTaxComparisonResult {
  const taxableIncome = nonNegativePaise(input.taxableIncomePaise);
  const bookProfit = nonNegativePaise(input.bookProfitPaise ?? taxableIncome);
  const turnover = nonNegativePaise(input.baseYearTurnoverPaise ?? 0n);
  const bfMatCredit = nonNegativePaise(input.broughtForwardMatCreditPaise ?? 0n);

  // Section 200 (formerly 115BAA): 22% + flat 10% surcharge + 4% cess, zero MAT, up to 25% MAT credit set-off
  const sec200Base = mulBpsHalfUp(taxableIncome, CORP_SEC200_RATE_BPS);
  const sec200Surcharge = mulBpsHalfUp(sec200Base, CORP_CONCESSIONAL_SURCHARGE_BPS);
  const sec200Cess = mulBpsHalfUp(sec200Base + sec200Surcharge, HEALTH_EDUCATION_CESS_BPS);
  const sec200GrossTotal = sec200Base + sec200Surcharge + sec200Cess;
  const sec200MatCreditCap = mulBpsHalfUp(sec200GrossTotal, CORP_SEC200_MAT_CREDIT_CAP_BPS);
  const sec200MatCreditUsed = minBigInt(bfMatCredit, sec200MatCreditCap);
  const sec200Net = nonNegativePaise(sec200GrossTotal - sec200MatCreditUsed);

  const section200: CorporateRegimeBreakdown = {
    regime: "SECTION_200",
    sectionCitation: "Section 200 (formerly 115BAA) · 22% + 10% surcharge + 4% cess (Zero MAT)",
    baseRateBps: CORP_SEC200_RATE_BPS,
    baseTaxPaise: sec200Base,
    surchargeRateBps: CORP_CONCESSIONAL_SURCHARGE_BPS,
    rawSurchargePaise: sec200Surcharge,
    surchargeMarginalReliefPaise: 0n,
    surchargeAfterReliefPaise: sec200Surcharge,
    cessPaise: sec200Cess,
    grossTotalTaxPaise: sec200GrossTotal,
    matTaxPaise: 0n,
    isMatTriggered: false,
    matCreditAvailablePaise: bfMatCredit,
    matCreditCapPaise: sec200MatCreditCap,
    matCreditUsedPaise: sec200MatCreditUsed,
    netPayableTaxPaise: sec200Net,
    effectiveRateBps: computeRateBpsHalfUp(sec200Net, taxableIncome),
  };

  // Section 201 (formerly 115BAB): 15% + flat 10% surcharge + 4% cess, zero MAT
  const sec201Base = mulBpsHalfUp(taxableIncome, CORP_SEC201_RATE_BPS);
  const sec201Surcharge = mulBpsHalfUp(sec201Base, CORP_CONCESSIONAL_SURCHARGE_BPS);
  const sec201Cess = mulBpsHalfUp(sec201Base + sec201Surcharge, HEALTH_EDUCATION_CESS_BPS);
  const sec201Total = sec201Base + sec201Surcharge + sec201Cess;

  const section201: CorporateRegimeBreakdown = {
    regime: "SECTION_201",
    sectionCitation: "Section 201 (formerly 115BAB) · 15% + 10% surcharge + 4% cess (New Mfg.)",
    baseRateBps: CORP_SEC201_RATE_BPS,
    baseTaxPaise: sec201Base,
    surchargeRateBps: CORP_CONCESSIONAL_SURCHARGE_BPS,
    rawSurchargePaise: sec201Surcharge,
    surchargeMarginalReliefPaise: 0n,
    surchargeAfterReliefPaise: sec201Surcharge,
    cessPaise: sec201Cess,
    grossTotalTaxPaise: sec201Total,
    matTaxPaise: 0n,
    isMatTriggered: false,
    matCreditAvailablePaise: 0n,
    matCreditCapPaise: 0n,
    matCreditUsedPaise: 0n,
    netPayableTaxPaise: sec201Total,
    effectiveRateBps: computeRateBpsHalfUp(sec201Total, taxableIncome),
  };

  // Normal Corporate Regime: 25% (<= ₹400Cr) or 30% (> ₹400Cr) + 7%/12% surcharge w/ marginal relief + 4% cess vs Sec 206 14% MAT
  const normalRateBps =
    turnover <= CORP_NORMAL_TURNOVER_THRESHOLD_PAISE
      ? CORP_NORMAL_LOW_TURNOVER_RATE_BPS
      : CORP_NORMAL_HIGH_TURNOVER_RATE_BPS;

  const normalCalc = computeFlatRateTaxWithMarginalRelief(
    taxableIncome,
    normalRateBps,
    CORP_NORMAL_SURCHARGE_BANDS
  );
  const matCalc = computeFlatRateTaxWithMarginalRelief(
    bookProfit,
    CORP_MAT_SEC206_RATE_BPS,
    CORP_NORMAL_SURCHARGE_BANDS
  );
  const isMatTriggered = matCalc.totalTaxPaise > normalCalc.totalTaxPaise;
  const normalPayable = isMatTriggered ? matCalc.totalTaxPaise : normalCalc.totalTaxPaise;

  const normalRegime: CorporateRegimeBreakdown = {
    regime: "NORMAL",
    sectionCitation: `Normal (${formatBpsAsPercent(normalRateBps, 1).replace(".0%", "%")}) vs Sec 206 MAT (14% final tax, Finance Act 2026)`,
    baseRateBps: normalRateBps,
    baseTaxPaise: normalCalc.baseTaxPaise,
    surchargeRateBps: normalCalc.surchargeRateBps,
    rawSurchargePaise: normalCalc.rawSurchargePaise,
    surchargeMarginalReliefPaise: normalCalc.surchargeMarginalReliefPaise,
    surchargeAfterReliefPaise: normalCalc.surchargeAfterReliefPaise,
    cessPaise: normalCalc.cessPaise,
    grossTotalTaxPaise: normalCalc.totalTaxPaise,
    matTaxPaise: matCalc.totalTaxPaise,
    isMatTriggered,
    matCreditAvailablePaise: 0n,
    matCreditCapPaise: 0n,
    matCreditUsedPaise: 0n,
    netPayableTaxPaise: normalPayable,
    effectiveRateBps: computeRateBpsHalfUp(normalPayable, maxBigInt(taxableIncome, bookProfit)),
  };

  const diff = normalRegime.netPayableTaxPaise - section200.netPayableTaxPaise;
  const recommendedBetween200AndNormal: "SECTION_200" | "NORMAL" | "TIE" =
    diff > 0n ? "SECTION_200" : diff < 0n ? "NORMAL" : "TIE";

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    taxableIncomePaise: taxableIncome,
    bookProfitPaise: bookProfit,
    baseYearTurnoverPaise: turnover,
    section200,
    section201,
    normalRegime,
    recommendedBetween200AndNormal,
    savingsWithSection200Paise: diff,
  };
}

// ============================================================================
// 5. LLP / PARTNERSHIP FIRMS — SEC 40(b), SEC 194T & 18.5% AMT CHECK
// ============================================================================

export interface LlpTaxInput {
  readonly bookProfitBeforeRemunerationPaise: bigint;
  readonly partnerRemunerationPaidPaise?: bigint;
  readonly partnerCapitalPaise?: bigint;
  readonly partnerInterestRateBps?: bigint; // capped at 1200n (12%)
  readonly specifiedAmtDeductionsPaise?: bigint;
}

export interface LlpTaxResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly bookProfitBeforeRemunerationPaise: bigint;
  readonly allowableCapitalInterestPaise: bigint;
  readonly bookProfitForSec40bPaise: bigint;
  readonly sec40bCeilingPaise: bigint;
  readonly partnerRemunerationPaidPaise: bigint;
  readonly allowableRemunerationPaise: bigint;
  readonly disallowedRemunerationPaise: bigint;
  readonly totalPartnerPayoutPaise: bigint;
  readonly isSec194TApplicable: boolean;
  readonly sec194TTdsPaise: bigint;
  readonly firmTaxableIncomePaise: bigint;
  readonly baseTaxPaise: bigint;
  readonly surchargeRateBps: bigint;
  readonly rawSurchargePaise: bigint;
  readonly surchargeMarginalReliefPaise: bigint;
  readonly surchargeAfterReliefPaise: bigint;
  readonly cessPaise: bigint;
  readonly normalTotalTaxPaise: bigint;
  readonly adjustedTotalIncomeForAmtPaise: bigint;
  readonly amtTotalTaxPaise: bigint;
  readonly isAmtTriggered: boolean;
  readonly finalTaxPayablePaise: bigint;
  readonly effectiveRateBps: bigint;
}

const LLP_SURCHARGE_BANDS: readonly SurchargeBandRule[] = [
  { thresholdPaise: LLP_SURCHARGE_THRESHOLD_PAISE, rateBps: LLP_SURCHARGE_BPS, label: "Above ₹1Cr (12%)" },
];

export function computeSec40bRemunerationCeilingPaise(bookProfitPaise: bigint): bigint {
  if (bookProfitPaise <= 0n) return 0n;
  const firstBand = minBigInt(bookProfitPaise, LLP_SEC40B_FIRST_PROFIT_BAND_PAISE);
  const firstAllowable = maxBigInt(
    LLP_SEC40B_MIN_FIRST_BAND_PAISE,
    mulBpsHalfUp(firstBand, LLP_SEC40B_FIRST_BAND_BPS)
  );
  const balance = nonNegativePaise(bookProfitPaise - LLP_SEC40B_FIRST_PROFIT_BAND_PAISE);
  const balanceAllowable = mulBpsHalfUp(balance, LLP_SEC40B_BALANCE_BPS);
  return firstAllowable + balanceAllowable;
}

export function calculateLlpTax(input: LlpTaxInput): LlpTaxResult {
  const grossBookProfit = nonNegativePaise(input.bookProfitBeforeRemunerationPaise);
  const capital = nonNegativePaise(input.partnerCapitalPaise ?? 0n);
  const requestedInterestBps = minBigInt(
    nonNegativePaise(input.partnerInterestRateBps ?? LLP_PARTNER_CAPITAL_INTEREST_MAX_BPS),
    LLP_PARTNER_CAPITAL_INTEREST_MAX_BPS
  );
  const allowableCapitalInterestPaise = minBigInt(
    grossBookProfit,
    mulBpsHalfUp(capital, requestedInterestBps)
  );

  const bookProfitForSec40bPaise = nonNegativePaise(grossBookProfit - allowableCapitalInterestPaise);
  const sec40bCeilingPaise = computeSec40bRemunerationCeilingPaise(bookProfitForSec40bPaise);

  const partnerRemunerationPaidPaise = nonNegativePaise(input.partnerRemunerationPaidPaise ?? 0n);
  const allowableRemunerationPaise = minBigInt(
    minBigInt(partnerRemunerationPaidPaise, sec40bCeilingPaise),
    bookProfitForSec40bPaise
  );
  const disallowedRemunerationPaise = nonNegativePaise(
    partnerRemunerationPaidPaise - allowableRemunerationPaise
  );

  const totalPartnerPayoutPaise = partnerRemunerationPaidPaise + allowableCapitalInterestPaise;
  const isSec194TApplicable = totalPartnerPayoutPaise > LLP_SEC194T_THRESHOLD_PAISE;
  const sec194TTdsPaise = isSec194TApplicable
    ? mulBpsHalfUp(totalPartnerPayoutPaise, LLP_SEC194T_TDS_BPS)
    : 0n;

  const firmTaxableIncomePaise = nonNegativePaise(
    bookProfitForSec40bPaise - allowableRemunerationPaise
  );

  const normalCalc = computeFlatRateTaxWithMarginalRelief(
    firmTaxableIncomePaise,
    LLP_BASE_RATE_BPS,
    LLP_SURCHARGE_BANDS
  );

  const specifiedAmtDeductions = nonNegativePaise(input.specifiedAmtDeductionsPaise ?? 0n);
  const adjustedTotalIncomeForAmtPaise = firmTaxableIncomePaise + specifiedAmtDeductions;
  const amtCalc = computeFlatRateTaxWithMarginalRelief(
    adjustedTotalIncomeForAmtPaise,
    LLP_AMT_RATE_BPS,
    LLP_SURCHARGE_BANDS
  );
  const isAmtTriggered =
    specifiedAmtDeductions > 0n && amtCalc.totalTaxPaise > normalCalc.totalTaxPaise;
  const finalTaxPayablePaise = isAmtTriggered ? amtCalc.totalTaxPaise : normalCalc.totalTaxPaise;

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    bookProfitBeforeRemunerationPaise: grossBookProfit,
    allowableCapitalInterestPaise,
    bookProfitForSec40bPaise,
    sec40bCeilingPaise,
    partnerRemunerationPaidPaise,
    allowableRemunerationPaise,
    disallowedRemunerationPaise,
    totalPartnerPayoutPaise,
    isSec194TApplicable,
    sec194TTdsPaise,
    firmTaxableIncomePaise,
    baseTaxPaise: normalCalc.baseTaxPaise,
    surchargeRateBps: normalCalc.surchargeRateBps,
    rawSurchargePaise: normalCalc.rawSurchargePaise,
    surchargeMarginalReliefPaise: normalCalc.surchargeMarginalReliefPaise,
    surchargeAfterReliefPaise: normalCalc.surchargeAfterReliefPaise,
    cessPaise: normalCalc.cessPaise,
    normalTotalTaxPaise: normalCalc.totalTaxPaise,
    adjustedTotalIncomeForAmtPaise,
    amtTotalTaxPaise: amtCalc.totalTaxPaise,
    isAmtTriggered,
    finalTaxPayablePaise,
    effectiveRateBps: computeRateBpsHalfUp(finalTaxPayablePaise, grossBookProfit),
  };
}

// ============================================================================
// 6. ENTITY STRUCTURE OPTIMIZER (4 LEGAL STRUCTURES SIDE-BY-SIDE)
// ============================================================================

export type EntityStructureId =
  | "PROP_PRESUMPTIVE_SEC58"
  | "PROP_BOOKS_NEW_REGIME"
  | "LLP_OPTIMAL_SPLIT"
  | "PVT_LTD_SEC200";

export interface EntityOptimizerInput {
  readonly annualGrossRevenuePaise: bigint;
  readonly annualBusinessExpensesPaise: bigint;
  readonly digitalReceiptsPercentBps?: bigint; // 0..10000n (default 10000n = 100% digital)
  readonly category?: "BUSINESS" | "PROFESSION";
  readonly founderCount?: number; // clamped 1..10
  readonly founderSalaryDrawPaise?: bigint; // optional explicit draw for Pvt Ltd
  readonly partnerCapitalPaise?: bigint;
  readonly isCommissionOrAgencyBusiness?: boolean;
}

export interface EntityStructureOption {
  readonly id: EntityStructureId;
  readonly label: string;
  readonly subtitle: string;
  readonly eligible: boolean;
  readonly ineligibilityReason: string | null;
  readonly entityTaxPaise: bigint;
  readonly personalTaxPaise: bigint;
  readonly totalCombinedTaxPaise: bigint;
  readonly effectiveRateBps: bigint;
  readonly netTakeHomeCashPaise: bigint;
  readonly partnerOrFounderDrawPaise: bigint;
  readonly rank: number | null; // 1 = best eligible
  readonly note: string;
}

export interface EntityStructureComparisonResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly annualGrossRevenuePaise: bigint;
  readonly annualBusinessExpensesPaise: bigint;
  readonly actualNetProfitPaise: bigint;
  readonly founderCount: number;
  readonly structures: readonly EntityStructureOption[];
  readonly bestStructureId: EntityStructureId;
  readonly savingsVsWorstEligiblePaise: bigint;
  readonly recommendationSummary: string;
}

function clampFounderCount(count?: number): number {
  if (!count || !Number.isFinite(count)) return 1;
  const intVal = count | 0;
  if (intVal < 1) return 1;
  if (intVal > 10) return 10;
  return intVal;
}

export function compareEntityStructures(
  input: EntityOptimizerInput
): EntityStructureComparisonResult {
  const revenue = nonNegativePaise(input.annualGrossRevenuePaise);
  const expenses = nonNegativePaise(input.annualBusinessExpensesPaise);
  const actualNetProfit = nonNegativePaise(revenue - expenses);
  const digitalBps = minBigInt(nonNegativePaise(input.digitalReceiptsPercentBps ?? 10_000n), 10_000n);
  const digitalReceipts = mulBpsHalfUp(revenue, digitalBps);
  const cashReceipts = nonNegativePaise(revenue - digitalReceipts);
  const category = input.category ?? "PROFESSION";
  const founderCount = clampFounderCount(input.founderCount);
  const founderCountBig = BigInt(founderCount);

  // 1. Sole Proprietorship — Presumptive (Section 58)
  const presumptive = calculatePresumptiveTax({
    category,
    entityType: "INDIVIDUAL",
    grossReceiptsPaise: revenue,
    digitalReceiptsPaise: digitalReceipts,
    cashReceiptsPaise: cashReceipts,
    isCommissionOrAgencyBusiness: input.isCommissionOrAgencyBusiness,
  });
  const propPresumptivePersonalTax = presumptive.eligible
    ? (presumptive.individualComparison?.newRegime.totalTaxPaise ?? 0n)
    : 0n;

  const optionPresumptive: EntityStructureOption = {
    id: "PROP_PRESUMPTIVE_SEC58",
    label: `Sole Prop — Presumptive (Sec 58 ${category === "PROFESSION" ? "44ADA" : "44AD"})`,
    subtitle: "Simplified deemed-profit filing · Single Mar 15 advance tax",
    eligible: presumptive.eligible,
    ineligibilityReason: presumptive.eligible ? null : presumptive.ineligibilityReasons.join(" "),
    entityTaxPaise: 0n,
    personalTaxPaise: propPresumptivePersonalTax,
    totalCombinedTaxPaise: propPresumptivePersonalTax,
    effectiveRateBps: computeRateBpsHalfUp(propPresumptivePersonalTax, actualNetProfit),
    netTakeHomeCashPaise: presumptive.eligible ? actualNetProfit - propPresumptivePersonalTax : 0n,
    partnerOrFounderDrawPaise: actualNetProfit,
    rank: null,
    note: presumptive.eligible
      ? `Deemed taxable profit: ${formatInrPaise(presumptive.taxableDeemedProfitPaise, { showPaise: false })}.`
      : "Not eligible under Section 58 thresholds/rules.",
  };

  // 2. Sole Proprietorship — Books of Account (New Regime)
  const booksInd = calculateIndividualTaxComparison({
    businessIncomePaise: actualNetProfit,
    isSalaried: false,
  });
  const booksTax = booksInd.newRegime.totalTaxPaise;
  const optionBooks: EntityStructureOption = {
    id: "PROP_BOOKS_NEW_REGIME",
    label: "Sole Prop — Books of Account (New Regime)",
    subtitle: "Actual net profit taxed at individual slab rates",
    eligible: true,
    ineligibilityReason: null,
    entityTaxPaise: 0n,
    personalTaxPaise: booksTax,
    totalCombinedTaxPaise: booksTax,
    effectiveRateBps: computeRateBpsHalfUp(booksTax, actualNetProfit),
    netTakeHomeCashPaise: actualNetProfit - booksTax,
    partnerOrFounderDrawPaise: actualNetProfit,
    rank: null,
    note: "Full expense deduction supported; tax audit applies above statutory limits.",
  };

  // 3. LLP (Optimal Working Partner Remuneration Split)
  const partnerCapital = nonNegativePaise(input.partnerCapitalPaise ?? 0n);
  const capitalInterest = minBigInt(
    actualNetProfit,
    mulBpsHalfUp(partnerCapital, LLP_PARTNER_CAPITAL_INTEREST_MAX_BPS)
  );
  const sec40bCeiling = computeSec40bRemunerationCeilingPaise(
    nonNegativePaise(actualNetProfit - capitalInterest)
  );
  const llpGrid = [
    0n,
    12n * ONE_LAKH_PAISE * founderCountBig,
    16n * ONE_LAKH_PAISE * founderCountBig,
    20n * ONE_LAKH_PAISE * founderCountBig,
    24n * ONE_LAKH_PAISE * founderCountBig,
    sec40bCeiling,
  ];
  let bestLlpTotal = -1n;
  let bestLlpEntityTax = 0n;
  let bestLlpPersonalTax = 0n;
  let bestLlpDraw = 0n;
  for (const rawRem of llpGrid) {
    const rem = minBigInt(rawRem, sec40bCeiling);
    const llpRes = calculateLlpTax({
      bookProfitBeforeRemunerationPaise: actualNetProfit,
      partnerRemunerationPaidPaise: rem,
      partnerCapitalPaise: partnerCapital,
    });
    const perPartnerIncome = llpRes.totalPartnerPayoutPaise / founderCountBig;
    const perPartnerRemRemainder = llpRes.totalPartnerPayoutPaise % founderCountBig;
    const basePartnerTax = calculateIndividualTaxComparison({
      businessIncomePaise: perPartnerIncome,
      isSalaried: false,
    }).newRegime.totalTaxPaise;
    const lastPartnerTax =
      perPartnerRemRemainder > 0n
        ? calculateIndividualTaxComparison({
            businessIncomePaise: perPartnerIncome + perPartnerRemRemainder,
            isSalaried: false,
          }).newRegime.totalTaxPaise
        : basePartnerTax;
    const totalPartnerTax = basePartnerTax * (founderCountBig - 1n) + lastPartnerTax;
    const combined = llpRes.finalTaxPayablePaise + totalPartnerTax;
    if (bestLlpTotal < 0n || combined < bestLlpTotal) {
      bestLlpTotal = combined;
      bestLlpEntityTax = llpRes.finalTaxPayablePaise;
      bestLlpPersonalTax = totalPartnerTax;
      bestLlpDraw = llpRes.totalPartnerPayoutPaise;
    }
  }
  const optionLlp: EntityStructureOption = {
    id: "LLP_OPTIMAL_SPLIT",
    label: "LLP (Optimal Partner Remuneration)",
    subtitle: "30% firm tax + Sec 40(b) split · Tax-free profit share",
    eligible: true,
    ineligibilityReason: null,
    entityTaxPaise: bestLlpEntityTax,
    personalTaxPaise: bestLlpPersonalTax,
    totalCombinedTaxPaise: bestLlpTotal < 0n ? 0n : bestLlpTotal,
    effectiveRateBps: computeRateBpsHalfUp(bestLlpTotal < 0n ? 0n : bestLlpTotal, actualNetProfit),
    netTakeHomeCashPaise: actualNetProfit - (bestLlpTotal < 0n ? 0n : bestLlpTotal),
    partnerOrFounderDrawPaise: bestLlpDraw,
    rank: null,
    note: `Sec 40(b) optimal split across ${founderCount} partner${founderCount > 1 ? "s" : ""}. Sec 194T 10% TDS applies above ₹20k.`,
  };

  // 4. Private Limited Company (Section 200 22% + Founder Salary Draw)
  const salaryGrid =
    input.founderSalaryDrawPaise !== undefined
      ? [minBigInt(nonNegativePaise(input.founderSalaryDrawPaise), actualNetProfit)]
      : [
          0n,
          12_75_000n * 100n * founderCountBig,
          16_75_000n * 100n * founderCountBig,
          20_75_000n * 100n * founderCountBig,
          24_75_000n * 100n * founderCountBig,
        ];
  let bestCorpTotal = -1n;
  let bestCorpEntityTax = 0n;
  let bestCorpPersonalTax = 0n;
  let bestCorpDraw = 0n;
  for (const rawSalary of salaryGrid) {
    const draw = minBigInt(rawSalary, actualNetProfit);
    const companyProfit = nonNegativePaise(actualNetProfit - draw);
    const corpRes = calculateCorporateTaxComparison({
      taxableIncomePaise: companyProfit,
    });
    const perFounderSalary = draw / founderCountBig;
    const remSalary = draw % founderCountBig;
    const baseFounderTax = calculateIndividualTaxComparison({
      salaryIncomePaise: perFounderSalary,
      isSalaried: true,
    }).newRegime.totalTaxPaise;
    const lastFounderTax =
      remSalary > 0n
        ? calculateIndividualTaxComparison({
            salaryIncomePaise: perFounderSalary + remSalary,
            isSalaried: true,
          }).newRegime.totalTaxPaise
        : baseFounderTax;
    const totalFounderTax = baseFounderTax * (founderCountBig - 1n) + lastFounderTax;
    const combined = corpRes.section200.netPayableTaxPaise + totalFounderTax;
    if (bestCorpTotal < 0n || combined < bestCorpTotal) {
      bestCorpTotal = combined;
      bestCorpEntityTax = corpRes.section200.netPayableTaxPaise;
      bestCorpPersonalTax = totalFounderTax;
      bestCorpDraw = draw;
    }
  }
  const optionCorp: EntityStructureOption = {
    id: "PVT_LTD_SEC200",
    label: "Private Limited (Sec 200 · 22%)",
    subtitle: "25.168% flat corporate tax + founder salary draw",
    eligible: true,
    ineligibilityReason: null,
    entityTaxPaise: bestCorpEntityTax,
    personalTaxPaise: bestCorpPersonalTax,
    totalCombinedTaxPaise: bestCorpTotal < 0n ? 0n : bestCorpTotal,
    effectiveRateBps: computeRateBpsHalfUp(bestCorpTotal < 0n ? 0n : bestCorpTotal, actualNetProfit),
    netTakeHomeCashPaise: actualNetProfit - (bestCorpTotal < 0n ? 0n : bestCorpTotal),
    partnerOrFounderDrawPaise: bestCorpDraw,
    rank: null,
    note: "Assumes retained corporate profit stays in company (excludes dividend distribution tax at personal slab).",
  };

  const rawOptions = [optionPresumptive, optionBooks, optionLlp, optionCorp];
  const eligibleSorted = rawOptions
    .filter((o) => o.eligible)
    .sort((a, b) => {
      if (a.totalCombinedTaxPaise < b.totalCombinedTaxPaise) return -1;
      if (a.totalCombinedTaxPaise > b.totalCombinedTaxPaise) return 1;
      return 0;
    });

  const rankMap = new Map<EntityStructureId, number>();
  eligibleSorted.forEach((opt, idx) => {
    rankMap.set(opt.id, idx + 1);
  });

  const structures = [
    ...eligibleSorted.map((opt) => ({ ...opt, rank: rankMap.get(opt.id) ?? null })),
    ...rawOptions.filter((o) => !o.eligible),
  ];

  const best = eligibleSorted[0] ?? optionBooks;
  const worst = eligibleSorted[eligibleSorted.length - 1] ?? best;
  const savingsVsWorstEligiblePaise = nonNegativePaise(
    worst.totalCombinedTaxPaise - best.totalCombinedTaxPaise
  );

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    annualGrossRevenuePaise: revenue,
    annualBusinessExpensesPaise: expenses,
    actualNetProfitPaise: actualNetProfit,
    founderCount,
    structures,
    bestStructureId: best.id,
    savingsVsWorstEligiblePaise,
    recommendationSummary: `${best.label} leaves the highest cash (${formatInrPaise(best.netTakeHomeCashPaise, { showPaise: false })}) with ${formatBpsAsPercent(best.effectiveRateBps)} effective tax — saving ${formatInrPaise(savingsVsWorstEligiblePaise, { showPaise: false })} vs ${worst.label}.`,
  };
}

// ============================================================================
// 7. ADVANCE TAX SCHEDULE & SEC 234B / 234C SHORTFALL INTEREST
// ============================================================================

export interface AdvanceTaxInput {
  readonly estimatedAnnualTaxPaise: bigint;
  readonly tdsCreditPaise?: bigint;
  readonly isPresumptiveSec58?: boolean;
  readonly installmentsPaidPaise?: {
    readonly jun15?: bigint;
    readonly sep15?: bigint;
    readonly dec15?: bigint;
    readonly mar15?: bigint;
  };
  readonly monthsDelayed234B?: number;
}

export interface AdvanceTaxInstallment {
  readonly key: "jun15" | "sep15" | "dec15" | "mar15";
  readonly dueDateLabel: string;
  readonly cumulativeTargetBps: bigint;
  readonly safeHarborBps: bigint;
  readonly cumulativeDuePaise: bigint;
  readonly periodDuePaise: bigint;
  readonly cumulativePaidPaise: bigint;
  readonly shortfallPaise: bigint;
  readonly interest234CPaise: bigint;
}

export interface AdvanceTaxScheduleResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly estimatedAnnualTaxPaise: bigint;
  readonly tdsCreditPaise: bigint;
  readonly netTaxPayablePaise: bigint;
  readonly isPresumptiveSec58: boolean;
  readonly isExempt: boolean;
  readonly installments: readonly AdvanceTaxInstallment[];
  readonly totalPaidPaise: bigint;
  readonly interest234CPaise: bigint;
  readonly is234BTriggered: boolean;
  readonly monthsDelayed234B: number;
  readonly interest234BPaise: bigint;
  readonly totalInterestPaise: bigint;
}

export function calculateAdvanceTaxSchedule(
  input: AdvanceTaxInput
): AdvanceTaxScheduleResult {
  const estimated = nonNegativePaise(input.estimatedAnnualTaxPaise);
  const tds = nonNegativePaise(input.tdsCreditPaise ?? 0n);
  const netTax = nonNegativePaise(estimated - tds);
  const isPresumptive = input.isPresumptiveSec58 ?? false;
  const isExempt = netTax < ADVANCE_TAX_EXEMPTION_LIMIT_PAISE;

  const paidJun = nonNegativePaise(input.installmentsPaidPaise?.jun15 ?? 0n);
  const paidSep = nonNegativePaise(input.installmentsPaidPaise?.sep15 ?? 0n);
  const paidDec = nonNegativePaise(input.installmentsPaidPaise?.dec15 ?? 0n);
  const paidMar = nonNegativePaise(input.installmentsPaidPaise?.mar15 ?? 0n);
  const totalPaid = paidJun + paidSep + paidDec + paidMar;

  const rawMonths = input.monthsDelayed234B ?? 1;
  const intMonths = Number.isFinite(rawMonths) ? (rawMonths | 0) : 1;
  const monthsDelayed234B = intMonths < 0 ? 0 : intMonths > 12 ? 12 : intMonths;

  const specs: ReadonlyArray<{
    readonly key: "jun15" | "sep15" | "dec15" | "mar15";
    readonly dueDateLabel: string;
    readonly cumulativeTargetBps: bigint;
    readonly safeHarborBps: bigint;
    readonly months: bigint;
    readonly cumPaid: bigint;
  }> = isPresumptive
    ? [
        {
          key: "mar15",
          dueDateLabel: "March 15, 2027",
          cumulativeTargetBps: 10_000n,
          safeHarborBps: 10_000n,
          months: 1n,
          cumPaid: totalPaid,
        },
      ]
    : [
        {
          key: "jun15",
          dueDateLabel: "June 15, 2026",
          cumulativeTargetBps: 1_500n,
          safeHarborBps: 1_200n,
          months: 3n,
          cumPaid: paidJun,
        },
        {
          key: "sep15",
          dueDateLabel: "September 15, 2026",
          cumulativeTargetBps: 4_500n,
          safeHarborBps: 3_600n,
          months: 3n,
          cumPaid: paidJun + paidSep,
        },
        {
          key: "dec15",
          dueDateLabel: "December 15, 2026",
          cumulativeTargetBps: 7_500n,
          safeHarborBps: 7_500n,
          months: 3n,
          cumPaid: paidJun + paidSep + paidDec,
        },
        {
          key: "mar15",
          dueDateLabel: "March 15, 2027",
          cumulativeTargetBps: 10_000n,
          safeHarborBps: 10_000n,
          months: 1n,
          cumPaid: totalPaid,
        },
      ];

  let prevCumDue = 0n;
  let total234C = 0n;
  const installments: AdvanceTaxInstallment[] = specs.map((spec) => {
    const cumDue = isExempt ? 0n : mulBpsHalfUp(netTax, spec.cumulativeTargetBps);
    const periodDue = nonNegativePaise(cumDue - prevCumDue);
    prevCumDue = cumDue;

    const safeThreshold = isExempt ? 0n : mulBpsHalfUp(netTax, spec.safeHarborBps);
    const shortfall = isExempt ? 0n : nonNegativePaise(cumDue - spec.cumPaid);
    const triggered234C = !isExempt && spec.cumPaid < safeThreshold && shortfall > 0n;
    const roundedBase = truncateRule119APaise(shortfall);
    const interest234C = triggered234C
      ? mulBpsHalfUp(roundedBase, ADVANCE_TAX_SHORTFALL_RATE_PER_MONTH_BPS) * spec.months
      : 0n;
    total234C += interest234C;

    return {
      key: spec.key,
      dueDateLabel: spec.dueDateLabel,
      cumulativeTargetBps: spec.cumulativeTargetBps,
      safeHarborBps: spec.safeHarborBps,
      cumulativeDuePaise: cumDue,
      periodDuePaise: periodDue,
      cumulativePaidPaise: spec.cumPaid,
      shortfallPaise: shortfall,
      interest234CPaise: interest234C,
    };
  });

  const ninetyPercentTarget = mulBpsHalfUp(netTax, 9_000n);
  const is234BTriggered = !isExempt && totalPaid < ninetyPercentTarget;
  const shortfall234B = is234BTriggered ? nonNegativePaise(netTax - totalPaid) : 0n;
  const interest234BPaise = is234BTriggered
    ? mulBpsHalfUp(truncateRule119APaise(shortfall234B), ADVANCE_TAX_SHORTFALL_RATE_PER_MONTH_BPS) *
      BigInt(monthsDelayed234B)
    : 0n;

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    estimatedAnnualTaxPaise: estimated,
    tdsCreditPaise: tds,
    netTaxPayablePaise: netTax,
    isPresumptiveSec58: isPresumptive,
    isExempt,
    installments,
    totalPaidPaise: totalPaid,
    interest234CPaise: total234C,
    is234BTriggered,
    monthsDelayed234B: is234BTriggered ? monthsDelayed234B : 0,
    interest234BPaise,
    totalInterestPaise: total234C + interest234BPaise,
  };
}

// ============================================================================
// 8. GST NET CASH LIABILITY & RULE 88A ITC UTILIZATION
// ============================================================================

export interface GstTaxHeadsPaise {
  readonly cgstPaise?: bigint;
  readonly sgstPaise?: bigint;
  readonly igstPaise?: bigint;
}

export interface GstNetLiabilityInput {
  readonly outputGst: GstTaxHeadsPaise;
  readonly eligibleGstr2bItc: GstTaxHeadsPaise;
  readonly blockedSec175ItcPaise?: bigint;
  readonly creditNoteReversalPaise?: bigint;
  readonly rcmPayable?: GstTaxHeadsPaise;
}

export interface GstNetLiabilityResult {
  readonly taxYearLabel: typeof TAX_YEAR_2026_LABEL;
  readonly disclaimer: typeof TAX_STATUTORY_DISCLAIMER;
  readonly outputGstTotalPaise: bigint;
  readonly grossEligibleItcPaise: bigint;
  readonly blockedSec175ItcPaise: bigint;
  readonly creditNoteReversalPaise: bigint;
  readonly netAvailableItcPaise: bigint;
  readonly itcUtilizedPaise: bigint;
  readonly excessItcCarryForwardPaise: bigint;
  readonly forwardCashPayablePaise: bigint;
  readonly forwardCashHeadsPaise: {
    readonly cgstPaise: bigint;
    readonly sgstPaise: bigint;
    readonly igstPaise: bigint;
  };
  readonly rcmCashPayablePaise: bigint;
  readonly totalNetCashPayablePaise: bigint;
}

export function calculateGstNetLiability(input: GstNetLiabilityInput): GstNetLiabilityResult {
  let outCgst = nonNegativePaise(input.outputGst.cgstPaise ?? 0n);
  let outSgst = nonNegativePaise(input.outputGst.sgstPaise ?? 0n);
  let outIgst = nonNegativePaise(input.outputGst.igstPaise ?? 0n);
  const outputGstTotalPaise = outCgst + outSgst + outIgst;

  let itcCgst = nonNegativePaise(input.eligibleGstr2bItc.cgstPaise ?? 0n);
  let itcSgst = nonNegativePaise(input.eligibleGstr2bItc.sgstPaise ?? 0n);
  let itcIgst = nonNegativePaise(input.eligibleGstr2bItc.igstPaise ?? 0n);
  const grossEligibleItcPaise = itcCgst + itcSgst + itcIgst;

  // Blocked Sec 17(5) is strictly ineligible — tracked separately, NEVER offsets output GST.
  const blockedSec175ItcPaise = nonNegativePaise(input.blockedSec175ItcPaise ?? 0n);

  // Deduct credit-note reversals from available eligible ITC (IGST -> CGST -> SGST).
  let remReversal = nonNegativePaise(input.creditNoteReversalPaise ?? 0n);
  const revIgst = minBigInt(itcIgst, remReversal);
  itcIgst -= revIgst;
  remReversal -= revIgst;
  const revCgst = minBigInt(itcCgst, remReversal);
  itcCgst -= revCgst;
  remReversal -= revCgst;
  const revSgst = minBigInt(itcSgst, remReversal);
  itcSgst -= revSgst;
  const actualReversalApplied = revIgst + revCgst + revSgst;

  const netAvailableItcPaise = itcIgst + itcCgst + itcSgst;

  // Rule 88A / Sec 49(5) strict statutory utilization order:
  // 1) IGST ITC -> Output IGST -> Output CGST -> Output SGST
  const igstToIgst = minBigInt(itcIgst, outIgst);
  itcIgst -= igstToIgst;
  outIgst -= igstToIgst;

  const igstToCgst = minBigInt(itcIgst, outCgst);
  itcIgst -= igstToCgst;
  outCgst -= igstToCgst;

  const igstToSgst = minBigInt(itcIgst, outSgst);
  itcIgst -= igstToSgst;
  outSgst -= igstToSgst;

  // 2) CGST ITC -> Output CGST -> Output IGST (NEVER to Output SGST)
  const cgstToCgst = minBigInt(itcCgst, outCgst);
  itcCgst -= cgstToCgst;
  outCgst -= cgstToCgst;

  const cgstToIgst = minBigInt(itcCgst, outIgst);
  itcCgst -= cgstToIgst;
  outIgst -= cgstToIgst;

  // 3) SGST ITC -> Output SGST -> Output IGST (NEVER to Output CGST)
  const sgstToSgst = minBigInt(itcSgst, outSgst);
  itcSgst -= sgstToSgst;
  outSgst -= sgstToSgst;

  const sgstToIgst = minBigInt(itcSgst, outIgst);
  itcSgst -= sgstToIgst;
  outIgst -= sgstToIgst;

  const itcUtilizedPaise =
    igstToIgst + igstToCgst + igstToSgst + cgstToCgst + cgstToIgst + sgstToSgst + sgstToIgst;
  const excessItcCarryForwardPaise = itcIgst + itcCgst + itcSgst;
  const forwardCashPayablePaise = outCgst + outSgst + outIgst;

  // Reverse Charge Mechanism (RCM) must ALWAYS be discharged via Electronic Cash Ledger.
  const rcmCashPayablePaise =
    nonNegativePaise(input.rcmPayable?.cgstPaise ?? 0n) +
    nonNegativePaise(input.rcmPayable?.sgstPaise ?? 0n) +
    nonNegativePaise(input.rcmPayable?.igstPaise ?? 0n);

  return {
    taxYearLabel: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    outputGstTotalPaise,
    grossEligibleItcPaise,
    blockedSec175ItcPaise,
    creditNoteReversalPaise: actualReversalApplied,
    netAvailableItcPaise,
    itcUtilizedPaise,
    excessItcCarryForwardPaise,
    forwardCashPayablePaise,
    forwardCashHeadsPaise: {
      cgstPaise: outCgst,
      sgstPaise: outSgst,
      igstPaise: outIgst,
    },
    rcmCashPayablePaise,
    totalNetCashPayablePaise: forwardCashPayablePaise + rcmCashPayablePaise,
  };
}
