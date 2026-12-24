/**
 * @suranyx/ledger-core/global — Pure-BigInt Multi-Currency Registry & Conservation Helpers
 *
 * Strictly browser-safe: zero Node built-ins, zero floating-point math helpers,
 * zero wall-clock reads, zero external npm dependencies.
 */

import { CurrencyMismatchError } from "../cfir/moneyMinor.js";

export { CurrencyMismatchError };

export type GlobalCurrencyCode = "USD" | "EUR" | "GBP" | "INR" | "AED" | "SGD" | "JPY";
export type GlobalCurrencyExponent = 0 | 2;

export interface GlobalCurrencySpec {
  readonly code: GlobalCurrencyCode;
  readonly symbol: string;
  readonly exponent: GlobalCurrencyExponent;
  readonly minorUnitName: string;
  readonly groupingStyle: "INDIAN" | "INTERNATIONAL";
  readonly symbolPrefixSpace: boolean;
}

export const GLOBAL_CURRENCY_REGISTRY: Readonly<Record<GlobalCurrencyCode, GlobalCurrencySpec>> = {
  USD: {
    code: "USD",
    symbol: "$",
    exponent: 2,
    minorUnitName: "cents",
    groupingStyle: "INTERNATIONAL",
    symbolPrefixSpace: false,
  },
  EUR: {
    code: "EUR",
    symbol: "€",
    exponent: 2,
    minorUnitName: "cents",
    groupingStyle: "INTERNATIONAL",
    symbolPrefixSpace: false,
  },
  GBP: {
    code: "GBP",
    symbol: "£",
    exponent: 2,
    minorUnitName: "pence",
    groupingStyle: "INTERNATIONAL",
    symbolPrefixSpace: false,
  },
  INR: {
    code: "INR",
    symbol: "₹",
    exponent: 2,
    minorUnitName: "paise",
    groupingStyle: "INDIAN",
    symbolPrefixSpace: false,
  },
  AED: {
    code: "AED",
    symbol: "AED",
    exponent: 2,
    minorUnitName: "fils",
    groupingStyle: "INTERNATIONAL",
    symbolPrefixSpace: true,
  },
  SGD: {
    code: "SGD",
    symbol: "S$",
    exponent: 2,
    minorUnitName: "cents",
    groupingStyle: "INTERNATIONAL",
    symbolPrefixSpace: false,
  },
  JPY: {
    code: "JPY",
    symbol: "¥",
    exponent: 0,
    minorUnitName: "yen",
    groupingStyle: "INTERNATIONAL",
    symbolPrefixSpace: false,
  },
} as const;

export const SUPPORTED_GLOBAL_CURRENCIES: readonly GlobalCurrencyCode[] = [
  "USD",
  "EUR",
  "GBP",
  "INR",
  "AED",
  "SGD",
  "JPY",
] as const;

export interface GlobalMoneyAmount {
  readonly amountMinor: bigint;
  readonly currency: GlobalCurrencyCode;
}

export interface FormatMoneyExactOptions {
  readonly showMinor?: boolean;
  readonly showSign?: boolean;
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${lastThree}`;
}

function groupInternationalDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Pure-BigInt exact formatter supporting Indian lakh/crore grouping (INR),
 * international 3-digit grouping (USD/EUR/GBP/AED/SGD), and zero-decimal JPY.
 * Never converts BigInt amounts through JS Number.
 */
export function formatMoneyMinorExact(
  amountMinor: bigint,
  currency: GlobalCurrencyCode,
  options?: FormatMoneyExactOptions
): string {
  const spec = GLOBAL_CURRENCY_REGISTRY[currency];
  const isNeg = amountMinor < 0n;
  const abs = isNeg ? -amountMinor : amountMinor;
  const divisor = spec.exponent === 0 ? 1n : 100n;
  const whole = abs / divisor;
  const rem = abs % divisor;
  const rawWhole = whole.toString();
  const grouped =
    spec.groupingStyle === "INDIAN"
      ? groupIndianDigits(rawWhole)
      : groupInternationalDigits(rawWhole);
  const showMinor = options?.showMinor ?? spec.exponent > 0;
  const minorPart =
    spec.exponent === 0 || !showMinor ? "" : `.${rem.toString().padStart(spec.exponent, "0")}`;
  const sign = isNeg ? "-" : options?.showSign && amountMinor > 0n ? "+" : "";
  const sep = spec.symbolPrefixSpace ? " " : "";
  return `${sign}${spec.symbol}${sep}${grouped}${minorPart}`;
}

/**
 * Adds two GlobalMoneyAmount entries strictly within one ISO-4217 currency.
 * Throws CurrencyMismatchError if callers attempt to mix currencies directly.
 */
export function addSameCurrencyMinor(
  a: GlobalMoneyAmount,
  b: GlobalMoneyAmount
): GlobalMoneyAmount {
  if (a.currency !== b.currency) {
    throw new CurrencyMismatchError(a.currency, b.currency);
  }
  return {
    currency: a.currency,
    amountMinor: a.amountMinor + b.amountMinor,
  };
}

/**
 * Pure-BigInt FX conversion using an explicit positive integer rate scaled by 1e6
 * (`targetMajor = sourceMajor * fxRateScaled1e6 / 1_000_000`), rounded half-up.
 * Handles 0-decimal (JPY) <-> 2-decimal (USD/INR/etc.) exponents cleanly.
 */
export function convertCurrencyMinorScaled1e6(
  amountMinor: bigint,
  fromCurrency: GlobalCurrencyCode,
  toCurrency: GlobalCurrencyCode,
  fxRateScaled1e6: bigint
): bigint {
  if (fxRateScaled1e6 <= 0n) {
    throw new RangeError("FX rate (scaled 1e6) must be strictly positive.");
  }
  const fromSpec = GLOBAL_CURRENCY_REGISTRY[fromCurrency];
  const toSpec = GLOBAL_CURRENCY_REGISTRY[toCurrency];
  if (fromCurrency === toCurrency && fxRateScaled1e6 === 1_000_000n) {
    return amountMinor;
  }
  const toScale = toSpec.exponent === 0 ? 1n : 100n;
  const fromScale = fromSpec.exponent === 0 ? 1n : 100n;
  const numerator = amountMinor * fxRateScaled1e6 * toScale;
  const denominator = fromScale * 1_000_000n;
  const half = denominator / 2n;
  return numerator >= 0n ? (numerator + half) / denominator : (numerator - half) / denominator;
}

export interface LedgerCurrencyEntry {
  readonly amountMinor: bigint;
  readonly currency: GlobalCurrencyCode;
  readonly direction?: "CREDIT" | "DEBIT";
}

export interface LedgerByCurrencySummary {
  readonly totalsByCurrency: Partial<Record<GlobalCurrencyCode, bigint>>;
  readonly currencyCount: number;
  readonly currencies: readonly GlobalCurrencyCode[];
}

/**
 * Aggregates ledger entries strictly per ISO-4217 bucket (never mixing raw USD cents
 * with INR paise). When `strictSingleCurrency` is true, throws `CurrencyMismatchError`
 * immediately upon encountering a second currency without explicit FX conversion.
 */
export function sumLedgerByCurrency(
  entries: readonly LedgerCurrencyEntry[],
  options?: { readonly strictSingleCurrency?: boolean }
): LedgerByCurrencySummary {
  const totals: Partial<Record<GlobalCurrencyCode, bigint>> = {};
  const seen: GlobalCurrencyCode[] = [];
  let firstCurrency: GlobalCurrencyCode | null = null;

  for (const entry of entries) {
    if (firstCurrency === null) {
      firstCurrency = entry.currency;
    } else if (options?.strictSingleCurrency && entry.currency !== firstCurrency) {
      throw new CurrencyMismatchError(firstCurrency, entry.currency);
    }
    const delta = entry.direction === "DEBIT" ? -entry.amountMinor : entry.amountMinor;
    if (totals[entry.currency] === undefined) {
      totals[entry.currency] = delta;
      seen.push(entry.currency);
    } else {
      totals[entry.currency] = (totals[entry.currency] ?? 0n) + delta;
    }
  }

  return {
    totalsByCurrency: totals,
    currencyCount: seen.length,
    currencies: seen,
  };
}
