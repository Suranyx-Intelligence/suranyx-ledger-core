/**
 * @suranyx/ledger-core — Tax Year 2026–27 Statutory Rules & Pure-BigInt Math Kernel
 *
 * Strictly zero external dependencies (zero DB, auth, React, Next.js, or npm imports).
 * Every monetary constant is stored in exact BigInt paise (100n = ₹1.00) and rates in
 * basis points (100n = 1%, 10_000n = 100%). Zero floating-point currency math.
 *
 * Verified for Tax Year 2026–27 (Income-tax Act, 2025, effective April 1, 2026)
 * incorporating Finance Act, 2026 updates.
 */

export const TAX_YEAR_2026_LABEL = "Tax Year 2026–27 · Income-tax Act, 2025" as const;
export const TAX_STATUTORY_DISCLAIMER =
  "Indicative — Needs CA Review (Tax Year 2026–27 · Income-tax Act, 2025)" as const;

export const PAISE_PER_RUPEE = 100n;
export const ONE_LAKH_PAISE = 100_000n * PAISE_PER_RUPEE;
export const ONE_CRORE_PAISE = 10_000_000n * PAISE_PER_RUPEE;
export const BPS_DENOMINATOR = 10_000n;

export interface TaxSlabRule {
  readonly upToPaise: bigint | null; // null represents unbounded upper slab
  readonly rateBps: bigint;
  readonly label: string;
}

export interface SurchargeBandRule {
  readonly thresholdPaise: bigint;
  readonly rateBps: bigint;
  readonly label: string;
}

/** Individual New Regime (Default) — Tax Year 2026–27 */
export const NEW_REGIME_SLABS_2026: readonly TaxSlabRule[] = [
  { upToPaise: 4n * ONE_LAKH_PAISE, rateBps: 0n, label: "₹0 – ₹4L" },
  { upToPaise: 8n * ONE_LAKH_PAISE, rateBps: 500n, label: "₹4L – ₹8L" },
  { upToPaise: 12n * ONE_LAKH_PAISE, rateBps: 1000n, label: "₹8L – ₹12L" },
  { upToPaise: 16n * ONE_LAKH_PAISE, rateBps: 1500n, label: "₹12L – ₹16L" },
  { upToPaise: 20n * ONE_LAKH_PAISE, rateBps: 2000n, label: "₹16L – ₹20L" },
  { upToPaise: 24n * ONE_LAKH_PAISE, rateBps: 2500n, label: "₹20L – ₹24L" },
  { upToPaise: null, rateBps: 3000n, label: "Above ₹24L" },
] as const;

export const NEW_REGIME_STANDARD_DEDUCTION_PAISE = 75_000n * PAISE_PER_RUPEE;
export const NEW_REGIME_FAMILY_PENSION_CAP_PAISE = 25_000n * PAISE_PER_RUPEE;
export const NEW_REGIME_EMPLOYER_NPS_MAX_BPS = 1_400n; // 14%
export const NEW_REGIME_REBATE_LIMIT_PAISE = 12n * ONE_LAKH_PAISE; // Sec 157 (formerly 87A)
export const NEW_REGIME_REBATE_MAX_PAISE = 60_000n * PAISE_PER_RUPEE;
export const NEW_REGIME_MAX_SURCHARGE_BPS = 2_500n; // 25% cap
export const SPECIAL_INCOME_MAX_SURCHARGE_BPS = 1_500n; // 15% cap on special-rate CG / dividends

export const NEW_REGIME_SURCHARGE_BANDS: readonly SurchargeBandRule[] = [
  { thresholdPaise: 50n * ONE_LAKH_PAISE, rateBps: 1_000n, label: "Above ₹50L – ₹1Cr (10%)" },
  { thresholdPaise: 1n * ONE_CRORE_PAISE, rateBps: 1_500n, label: "Above ₹1Cr – ₹2Cr (15%)" },
  { thresholdPaise: 2n * ONE_CRORE_PAISE, rateBps: 2_500n, label: "Above ₹2Cr (25%)" },
] as const;

/** Individual Old Regime — Side-by-Side Comparison */
export type TaxAgeBand = "BELOW_60" | "SENIOR_60_79" | "SUPER_SENIOR_80_PLUS";

export const OLD_REGIME_EXEMPT_LIMIT_PAISE: Readonly<Record<TaxAgeBand, bigint>> = {
  BELOW_60: 250_000n * PAISE_PER_RUPEE,
  SENIOR_60_79: 300_000n * PAISE_PER_RUPEE,
  SUPER_SENIOR_80_PLUS: 500_000n * PAISE_PER_RUPEE,
};

export function getOldRegimeSlabs(ageBand: TaxAgeBand): readonly TaxSlabRule[] {
  const exempt = OLD_REGIME_EXEMPT_LIMIT_PAISE[ageBand];
  if (ageBand === "SUPER_SENIOR_80_PLUS") {
    return [
      { upToPaise: 5n * ONE_LAKH_PAISE, rateBps: 0n, label: "₹0 – ₹5L" },
      { upToPaise: 10n * ONE_LAKH_PAISE, rateBps: 2_000n, label: "₹5L – ₹10L" },
      { upToPaise: null, rateBps: 3_000n, label: "Above ₹10L" },
    ];
  }
  const exemptLabel = ageBand === "SENIOR_60_79" ? "₹3L" : "₹2.5L";
  return [
    { upToPaise: exempt, rateBps: 0n, label: `₹0 – ${exemptLabel}` },
    { upToPaise: 5n * ONE_LAKH_PAISE, rateBps: 500n, label: `${exemptLabel} – ₹5L` },
    { upToPaise: 10n * ONE_LAKH_PAISE, rateBps: 2_000n, label: "₹5L – ₹10L" },
    { upToPaise: null, rateBps: 3_000n, label: "Above ₹10L" },
  ];
}

export const OLD_REGIME_STANDARD_DEDUCTION_PAISE = 50_000n * PAISE_PER_RUPEE;
export const OLD_REGIME_80C_CAP_PAISE = 150_000n * PAISE_PER_RUPEE;
export const OLD_REGIME_80CCD1B_CAP_PAISE = 50_000n * PAISE_PER_RUPEE;
export const OLD_REGIME_80D_CAP_PAISE = 100_000n * PAISE_PER_RUPEE;
export const OLD_REGIME_24B_CAP_PAISE = 200_000n * PAISE_PER_RUPEE;
export const OLD_REGIME_EMPLOYER_NPS_MAX_BPS = 1_000n; // 10%
export const OLD_REGIME_REBATE_LIMIT_PAISE = 5n * ONE_LAKH_PAISE;
export const OLD_REGIME_REBATE_MAX_PAISE = 12_500n * PAISE_PER_RUPEE;

export const OLD_REGIME_SURCHARGE_BANDS: readonly SurchargeBandRule[] = [
  { thresholdPaise: 50n * ONE_LAKH_PAISE, rateBps: 1_000n, label: "Above ₹50L – ₹1Cr (10%)" },
  { thresholdPaise: 1n * ONE_CRORE_PAISE, rateBps: 1_500n, label: "Above ₹1Cr – ₹2Cr (15%)" },
  { thresholdPaise: 2n * ONE_CRORE_PAISE, rateBps: 2_500n, label: "Above ₹2Cr – ₹5Cr (25%)" },
  { thresholdPaise: 5n * ONE_CRORE_PAISE, rateBps: 3_700n, label: "Above ₹5Cr (37%)" },
] as const;

/** Health & Education Cess */
export const HEALTH_EDUCATION_CESS_BPS = 400n; // 4%

/** Special-Rate Capital Gains (excluded from Sec 157 / 87A rebate) */
export const STCG_LISTED_EQUITY_RATE_BPS = 2_000n; // 20% (Sec 111A equiv)
export const LTCG_LISTED_EQUITY_RATE_BPS = 1_250n; // 12.5% (Sec 112A equiv)
export const LTCG_LISTED_EQUITY_EXEMPTION_PAISE = 125_000n * PAISE_PER_RUPEE; // ₹1,25,000
export const LTCG_OTHER_RATE_BPS = 1_250n; // 12.5%

/** Presumptive Taxation — Section 58, Income-tax Act, 2025 (formerly 44AD / 44ADA) */
export const SEC58_BUSINESS_DIGITAL_RATE_BPS = 600n; // 6%
export const SEC58_BUSINESS_CASH_RATE_BPS = 800n; // 8%
export const SEC58_BUSINESS_BASE_CAP_PAISE = 2n * ONE_CRORE_PAISE;
export const SEC58_BUSINESS_ENHANCED_CAP_PAISE = 3n * ONE_CRORE_PAISE; // if cash <= 5%

export const SEC58_PROFESSION_RATE_BPS = 5_000n; // 50%
export const SEC58_PROFESSION_BASE_CAP_PAISE = 50n * ONE_LAKH_PAISE;
export const SEC58_PROFESSION_ENHANCED_CAP_PAISE = 75n * ONE_LAKH_PAISE; // if cash <= 5%
export const SEC58_ENHANCED_CASH_LIMIT_PERCENT = 5n; // <= 5% cash receipts

/** Domestic Companies — Tax Year 2026–27 & Finance Act, 2026 */
export const CORP_SEC200_RATE_BPS = 2_200n; // 22% (formerly 115BAA)
export const CORP_SEC201_RATE_BPS = 1_500n; // 15% (formerly 115BAB)
export const CORP_CONCESSIONAL_SURCHARGE_BPS = 1_000n; // flat 10%
export const CORP_SEC200_MAT_CREDIT_CAP_BPS = 2_500n; // up to 25% of tax liability

export const CORP_NORMAL_LOW_TURNOVER_RATE_BPS = 2_500n; // 25% (<= ₹400Cr)
export const CORP_NORMAL_HIGH_TURNOVER_RATE_BPS = 3_000n; // 30% (> ₹400Cr)
export const CORP_NORMAL_TURNOVER_THRESHOLD_PAISE = 400n * ONE_CRORE_PAISE;
export const CORP_MAT_SEC206_RATE_BPS = 1_400n; // 14% final tax from Tax Year 2026–27

export const CORP_NORMAL_SURCHARGE_BANDS: readonly SurchargeBandRule[] = [
  { thresholdPaise: 1n * ONE_CRORE_PAISE, rateBps: 700n, label: "Above ₹1Cr – ₹10Cr (7%)" },
  { thresholdPaise: 10n * ONE_CRORE_PAISE, rateBps: 1_200n, label: "Above ₹10Cr (12%)" },
] as const;

/** LLP / Partnership Firms */
export const LLP_BASE_RATE_BPS = 3_000n; // 30%
export const LLP_SURCHARGE_THRESHOLD_PAISE = 1n * ONE_CRORE_PAISE;
export const LLP_SURCHARGE_BPS = 1_200n; // 12%
export const LLP_PARTNER_CAPITAL_INTEREST_MAX_BPS = 1_200n; // 12%
export const LLP_SEC40B_FIRST_PROFIT_BAND_PAISE = 6n * ONE_LAKH_PAISE;
export const LLP_SEC40B_MIN_FIRST_BAND_PAISE = 3n * ONE_LAKH_PAISE;
export const LLP_SEC40B_FIRST_BAND_BPS = 9_000n; // 90%
export const LLP_SEC40B_BALANCE_BPS = 6_000n; // 60%
export const LLP_SEC194T_THRESHOLD_PAISE = 20_000n * PAISE_PER_RUPEE; // ₹20,000/yr
export const LLP_SEC194T_TDS_BPS = 1_000n; // 10%
export const LLP_AMT_RATE_BPS = 1_850n; // 18.5%

/** Advance Tax & Interest */
export const ADVANCE_TAX_EXEMPTION_LIMIT_PAISE = 10_000n * PAISE_PER_RUPEE; // < ₹10,000
export const ADVANCE_TAX_SHORTFALL_RATE_PER_MONTH_BPS = 100n; // 1% per month
export const RULE_119A_ROUNDING_PAISE = 100n * PAISE_PER_RUPEE; // ₹100 rounding unit

/** Pure-BigInt Math Primitives (Zero Float) */
export function maxBigInt(a: bigint, b: bigint): bigint {
  return a >= b ? a : b;
}

export function minBigInt(a: bigint, b: bigint): bigint {
  return a <= b ? a : b;
}

export function nonNegativePaise(value: bigint): bigint {
  return value < 0n ? 0n : value;
}

/** Round((amountPaise * bps) / 10_000) half-up in pure BigInt. */
export function mulBpsHalfUp(amountPaise: bigint, bps: bigint): bigint {
  const product = amountPaise * bps;
  return product >= 0n
    ? (product + 5_000n) / BPS_DENOMINATOR
    : (product - 5_000n) / BPS_DENOMINATOR;
}

/** Round((amountPaise * ratePercent) / 100) half-up in pure BigInt. */
export function mulPercentHalfUp(amountPaise: bigint, ratePercent: bigint): bigint {
  const product = amountPaise * ratePercent;
  return product >= 0n ? (product + 50n) / 100n : (product - 50n) / 100n;
}

/** Effective rate in basis points rounded half-up: round((numerator * 10_000) / denominator). */
export function computeRateBpsHalfUp(numeratorPaise: bigint, denominatorPaise: bigint): bigint {
  if (denominatorPaise <= 0n || numeratorPaise <= 0n) return 0n;
  return (numeratorPaise * BPS_DENOMINATOR + denominatorPaise / 2n) / denominatorPaise;
}

/** Truncate to nearest lower multiple of ₹100 (Income-tax Rule 119A for 234B/234C base). */
export function truncateRule119APaise(amountPaise: bigint): bigint {
  if (amountPaise <= 0n) return 0n;
  return (amountPaise / RULE_119A_ROUNDING_PAISE) * RULE_119A_ROUNDING_PAISE;
}

/**
 * Pure string-to-BigInt rupee parser (handles ₹, commas, spaces, optional .XX paise).
 * Zero floating-point parsing. Returns 0n on empty or negative input.
 */
export function parseRupeeStringToPaise(raw: string): bigint {
  const cleaned = raw.replace(/[₹,\s_]/g, "").trim();
  if (!cleaned || cleaned === "-") return 0n;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return 0n;
  const whole = match[1] ?? "0";
  const fracRaw = match[2] ?? "";
  const frac = fracRaw.slice(0, 2).padEnd(2, "0");
  return BigInt(whole) * PAISE_PER_RUPEE + BigInt(frac);
}

/** Pure-BigInt Indian lakh/crore grouping formatter (e.g. ₹12,58,400.00). */
export function formatInrPaise(
  paise: bigint,
  options?: { readonly showPaise?: boolean; readonly showSign?: boolean }
): string {
  const isNeg = paise < 0n;
  const abs = isNeg ? -paise : paise;
  const rupees = abs / PAISE_PER_RUPEE;
  const rem = abs % PAISE_PER_RUPEE;
  const digits = rupees.toString();
  const grouped =
    digits.length <= 3
      ? digits
      : `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${digits.slice(-3)}`;
  const showPaise = options?.showPaise ?? true;
  const suffix = showPaise ? `.${rem.toString().padStart(2, "0")}` : "";
  const sign = isNeg ? "-" : options?.showSign && paise > 0n ? "+" : "";
  return `${sign}₹${grouped}${suffix}`;
}

/** Format basis points as percentage string (e.g. 2517n -> "25.17%", 3120n -> "31.20%"). */
export function formatBpsAsPercent(bps: bigint, decimals: 1 | 2 = 2): string {
  const isNeg = bps < 0n;
  const abs = isNeg ? -bps : bps;
  const whole = abs / 100n;
  const frac = abs % 100n;
  if (decimals === 1) {
    const tenths = (frac + 5n) / 10n;
    const carry = tenths === 10n ? 1n : 0n;
    return `${isNeg ? "-" : ""}${(whole + carry).toString()}.${(tenths % 10n).toString()}%`;
  }
  return `${isNeg ? "-" : ""}${whole.toString()}.${frac.toString().padStart(2, "0")}%`;
}
