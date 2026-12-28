/**
 * @suranyx/ledger-core — Pure BigInt Multi-Currency Minor-Unit Money Math
 *
 * Strictly zero floating-point arithmetic (pure BigInt integer parsing and scaling only).
 * Supports ISO-4217 minor-unit exponents: 0 (JPY/KRW/VND...), 2 (INR/USD/EUR/GBP...), 3 (KWD/BHD/OMR/JOD...).
 */

export type MinorExponent = 0 | 2 | 3;

export interface MoneyMinor {
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly exponent: MinorExponent;
}

export class MoneyParseError extends Error {
  readonly code = "MONEY_PARSE_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "MoneyParseError";
  }
}

export class CurrencyMismatchError extends Error {
  readonly code = "CURRENCY_MISMATCH";
  constructor(expected: string, actual: string) {
    super(`Currency mismatch: cannot combine ${expected} with ${actual}`);
    this.name = "CurrencyMismatchError";
  }
}

const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW",
  "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

const THREE_DECIMAL_CURRENCIES = new Set<string>([
  "BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND",
]);

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  AED: "AED ",
  SGD: "S$",
  AUD: "A$",
  CAD: "C$",
  CHF: "CHF ",
  KWD: "KD ",
  BHD: "BD ",
  OMR: "OMR ",
};

export function normalizeCurrencyCode(code?: string | null): string {
  const cleaned = (code ?? "INR").trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(cleaned)) {
    return cleaned;
  }
  if (cleaned === "₹" || cleaned === "RS" || cleaned === "RS.") return "INR";
  if (cleaned === "$" || cleaned === "US$") return "USD";
  if (cleaned === "S$" || cleaned === "SG$") return "SGD";
  if (cleaned === "A$" || cleaned === "AU$") return "AUD";
  if (cleaned === "C$" || cleaned === "CA$") return "CAD";
  if (cleaned === "€") return "EUR";
  if (cleaned === "£") return "GBP";
  if (cleaned === "¥") return "JPY";
  throw new MoneyParseError(`Invalid ISO-4217 currency code: "${code ?? ""}"`);
}

export function getCurrencyExponent(currency: string): MinorExponent {
  const iso = normalizeCurrencyCode(currency);
  if (ZERO_DECIMAL_CURRENCIES.has(iso)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(iso)) return 3;
  return 2;
}

export function zeroMoneyMinor(currency = "INR"): MoneyMinor {
  const iso = normalizeCurrencyCode(currency);
  return {
    amountMinor: 0n,
    currency: iso,
    exponent: getCurrencyExponent(iso),
  };
}

export function createMoneyMinor(amountMinor: bigint, currency = "INR"): MoneyMinor {
  const iso = normalizeCurrencyCode(currency);
  return {
    amountMinor,
    currency: iso,
    exponent: getCurrencyExponent(iso),
  };
}

export interface ParseDecimalOptions {
  readonly decimalSeparator?: "." | ",";
  readonly subMinorHandling?: "REJECT" | "HALF_EVEN";
  readonly allowEmptyAsZero?: boolean;
}

function divideBigIntHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new MoneyParseError("Division denominator must be positive");
  }
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const twiceRem = remainder * 2n;

  if (twiceRem > denominator) {
    return sign * (quotient + 1n);
  }
  if (twiceRem < denominator) {
    return sign * quotient;
  }
  // Exact .5 tie -> round to even
  const rounded = quotient % 2n === 0n ? quotient : quotient + 1n;
  return sign * rounded;
}

/**
 * Pure-BigInt sign-safe half-up percentage calculation: round((amountMinor * ratePercent) / 100).
 * Matches statutory half-up rounding in indianGstBilling.ts with zero floating-point math.
 */
export function mulPercentHalfUp(amountMinor: bigint, ratePercent: bigint): bigint {
  const product = amountMinor * ratePercent;
  return product >= 0n ? (product + 50n) / 100n : (product - 50n) / 100n;
}

const MAX_SCIENTIFIC_ABS_EXPONENT = 18;

/**
 * Expands finite scientific notation strings (e.g. "1e-2", "1.5e4", "2.5e-7")
 * via pure string decimal-point shifting — zero floating-point arithmetic.
 * Rejects malformed exponents and |exp| > 18 to prevent memory/precision bombs.
 */
function expandScientificNotation(value: string, raw: string): string {
  if (!/[eE]/.test(value)) return value;
  const match = value.match(/^(\d+(?:\.\d*)?|\.\d+)[eE]([+-]?\d+)$/);
  if (!match) {
    throw new MoneyParseError(`Malformed scientific notation in monetary value: "${raw}"`);
  }
  const mantissa = match[1];
  const expNum = Number.parseInt(match[2], 10);
  const absExp = expNum < 0 ? -expNum : expNum;
  if (!Number.isSafeInteger(expNum) || absExp > MAX_SCIENTIFIC_ABS_EXPONENT) {
    throw new MoneyParseError(
      `Scientific notation exponent out of safe range (±${MAX_SCIENTIFIC_ABS_EXPONENT}): "${raw}"`
    );
  }

  const dotIdx = mantissa.indexOf(".");
  const intDigits = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx);
  const fracDigits = dotIdx === -1 ? "" : mantissa.slice(dotIdx + 1);
  const allDigits = `${intDigits}${fracDigits}`;
  const decimalPos = intDigits.length + expNum;

  if (decimalPos <= 0) {
    return `0.${"0".repeat(-decimalPos)}${allDigits}`;
  }
  if (decimalPos >= allDigits.length) {
    return `${allDigits}${"0".repeat(decimalPos - allDigits.length)}`;
  }
  return `${allDigits.slice(0, decimalPos)}.${allDigits.slice(decimalPos)}`;
}

export function parseDecimalToMinorUnits(
  raw: string | bigint,
  currency = "INR",
  options: ParseDecimalOptions = {}
): MoneyMinor {
  const iso = normalizeCurrencyCode(currency);
  const exponent = getCurrencyExponent(iso);

  if (typeof raw === "bigint") {
    return { amountMinor: raw, currency: iso, exponent };
  }
  if (typeof raw !== "string") {
    throw new MoneyParseError(`Unsupported monetary input type: ${typeof raw}`);
  }

  let working = raw.trim();
  if (!working || working === "-" || working === "--") {
    if (options.allowEmptyAsZero) {
      return { amountMinor: 0n, currency: iso, exponent };
    }
    throw new MoneyParseError(`Empty or placeholder monetary value: "${raw}"`);
  }

  // Normalize Unicode minus (U+2212) to ASCII hyphen-minus
  working = working.replace(/\u2212/g, "-");

  let negativeCount = 0;
  let positiveCount = 0;

  // Strip leading currency symbol/ISO token if placed outside accounting parens (e.g. "₹(45,000.00)", "S$(120.00)")
  working = working
    .replace(/^(?:INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR|RS\.?|SG\$|AU\$|CA\$|HK\$|NZ\$|US\$|S\$|A\$|C\$|₹|\$|€|£|¥)\s*/i, "")
    .trim();

  // Accounting parens: (1,250.00) -> negative
  if (working.startsWith("(") && working.endsWith(")")) {
    negativeCount += 1;
    working = working.slice(1, -1).trim();
  }

  // Indian trailing cheque marker: 1,250/- -> 1,250
  working = working.replace(/(?<=\d)\s*\/-\s*$/, "").trim();

  // Leading/trailing explicit signs
  if (working.startsWith("-")) {
    negativeCount += 1;
    working = working.slice(1).trim();
  } else if (working.startsWith("+")) {
    positiveCount += 1;
    working = working.slice(1).trim();
  }
  if (working.endsWith("-")) {
    negativeCount += 1;
    working = working.slice(0, -1).trim();
  } else if (working.endsWith("+")) {
    positiveCount += 1;
    working = working.slice(0, -1).trim();
  }

  // Strip currency glyphs & leading/trailing ISO tokens (longest multi-char prefixes first)
  working = working
    .replace(/^(?:INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR|RS\.?|SG\$|AU\$|CA\$|HK\$|NZ\$|US\$|S\$|A\$|C\$|₹|\$|€|£|¥)\s*/i, "")
    .replace(/\s*(?:INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR|RS\.?|SG\$|AU\$|CA\$|HK\$|NZ\$|US\$|S\$|A\$|C\$|₹|\$|€|£|¥)$/i, "")
    .trim();

  // Handle second leading minus after symbol strip (e.g., "$-125.00" or "₹ -500.00")
  if (working.startsWith("-")) {
    negativeCount += 1;
    working = working.slice(1).trim();
  } else if (working.startsWith("+")) {
    positiveCount += 1;
    working = working.slice(1).trim();
  }

  // Reject conflicting or double signs (e.g., "-100-", "--50", "(-100)")
  if (negativeCount > 1 || positiveCount > 1 || (negativeCount > 0 && positiveCount > 0)) {
    throw new MoneyParseError(`Conflicting or double sign in monetary value: "${raw}"`);
  }

  // Normalize grouping & decimal separators
  const sep = options.decimalSeparator ?? ".";
  if (sep === ",") {
    working = working.replace(/[.\s]/g, "").replace(",", ".");
  } else {
    working = working.replace(/[,\s]/g, "");
  }

  working = expandScientificNotation(working, raw);

  if (!/^\d*(?:\.\d*)?$/.test(working) || working === "." || working === "") {
    throw new MoneyParseError(`Malformed numeric monetary value: "${raw}"`);
  }

  const dotIdx = working.indexOf(".");
  const intPartRaw = dotIdx === -1 ? working : working.slice(0, dotIdx);
  const fracPartRaw = dotIdx === -1 ? "" : working.slice(dotIdx + 1);

  const intPart = intPartRaw === "" ? 0n : BigInt(intPartRaw);
  const scaleFactor = 10n ** BigInt(exponent);

  let minorMagnitude = intPart * scaleFactor;

  if (fracPartRaw.length <= exponent) {
    const padded = fracPartRaw.padEnd(exponent, "0");
    if (padded.length > 0) {
      minorMagnitude += BigInt(padded);
    }
  } else {
    const keptFrac = exponent === 0 ? "" : fracPartRaw.slice(0, exponent);
    const extraFrac = fracPartRaw.slice(exponent);
    const nonZeroExtra = /[1-9]/.test(extraFrac);

    if (nonZeroExtra && options.subMinorHandling !== "HALF_EVEN") {
      throw new MoneyParseError(
        `Sub-minor precision overflow for ${iso} (exponent ${exponent}): "${raw}"`
      );
    }

    const baseFrac = keptFrac.length > 0 ? BigInt(keptFrac) : 0n;
    const baseTotal = minorMagnitude + baseFrac;

    if (!nonZeroExtra) {
      minorMagnitude = baseTotal;
    } else {
      const extraDenom = 10n ** BigInt(extraFrac.length);
      const extraNum = baseTotal * extraDenom + BigInt(extraFrac);
      minorMagnitude = divideBigIntHalfEven(extraNum, extraDenom);
    }
  }

  const signedMinor = negativeCount % 2 === 1 && minorMagnitude !== 0n ? -minorMagnitude : minorMagnitude;
  return {
    amountMinor: signedMinor,
    currency: iso,
    exponent,
  };
}

export interface ParsedMoneyWithDrCr {
  readonly money: MoneyMinor;
  readonly side: "DR" | "CR" | null;
}

export function parseDecimalWithDrCr(
  raw: string,
  currency = "INR",
  options: ParseDecimalOptions = {}
): ParsedMoneyWithDrCr {
  let working = raw.trim();
  let side: "DR" | "CR" | null = null;
  const sideMatch = working.match(/\s*\b(CR|DR)\b\.?\s*$/i);
  if (sideMatch && sideMatch[1]) {
    side = sideMatch[1].toUpperCase() as "DR" | "CR";
    working = working.slice(0, sideMatch.index).trim();
  }
  const money = parseDecimalToMinorUnits(working, currency, options);
  return { money, side };
}

export function assertSameCurrency(a: MoneyMinor, b: MoneyMinor): void {
  if (a.currency !== b.currency || a.exponent !== b.exponent) {
    throw new CurrencyMismatchError(a.currency, b.currency);
  }
}

export function addMoneyMinor(a: MoneyMinor, b: MoneyMinor): MoneyMinor {
  assertSameCurrency(a, b);
  return {
    amountMinor: a.amountMinor + b.amountMinor,
    currency: a.currency,
    exponent: a.exponent,
  };
}

export function subMoneyMinor(a: MoneyMinor, b: MoneyMinor): MoneyMinor {
  assertSameCurrency(a, b);
  return {
    amountMinor: a.amountMinor - b.amountMinor,
    currency: a.currency,
    exponent: a.exponent,
  };
}

export function absMoneyMinor(m: MoneyMinor): MoneyMinor {
  return m.amountMinor < 0n
    ? { amountMinor: -m.amountMinor, currency: m.currency, exponent: m.exponent }
    : m;
}

export function negateMoneyMinor(m: MoneyMinor): MoneyMinor {
  return m.amountMinor === 0n
    ? m
    : { amountMinor: -m.amountMinor, currency: m.currency, exponent: m.exponent };
}

export function sumMoneyMinor(items: readonly MoneyMinor[], fallbackCurrency = "INR"): MoneyMinor {
  if (items.length === 0) {
    return zeroMoneyMinor(fallbackCurrency);
  }
  const first = items[0]!;
  let acc = first.amountMinor;
  for (let i = 1; i < items.length; i++) {
    const cur = items[i]!;
    if (cur.currency !== first.currency || cur.exponent !== first.exponent) {
      throw new CurrencyMismatchError(first.currency, cur.currency);
    }
    acc += cur.amountMinor;
  }
  return {
    amountMinor: acc,
    currency: first.currency,
    exponent: first.exponent,
  };
}

/**
 * Parses an FX exchange rate decimal string into integer scaled by `10^scaleDecimals`
 * without touching floating-point numbers.
 */
export function parseFxRateScaled(rateStr: string, scaleDecimals = 6): bigint {
  if (scaleDecimals < 0 || scaleDecimals > 12 || !Number.isInteger(scaleDecimals)) {
    throw new MoneyParseError(`Invalid FX scaleDecimals: ${scaleDecimals}`);
  }
  const cleaned = rateStr.trim().replace(/[,\s]/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    throw new MoneyParseError(`Malformed positive FX rate: "${rateStr}"`);
  }
  const dotIdx = cleaned.indexOf(".");
  const intPart = dotIdx === -1 ? cleaned : cleaned.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? "" : cleaned.slice(dotIdx + 1);
  if (fracPart.length > scaleDecimals) {
    const truncated = fracPart.slice(0, scaleDecimals);
    const extra = fracPart.slice(scaleDecimals);
    const base = BigInt(intPart || "0") * 10n ** BigInt(scaleDecimals) + BigInt(truncated || "0");
    const extraDenom = 10n ** BigInt(extra.length);
    return divideBigIntHalfEven(base * extraDenom + BigInt(extra), extraDenom);
  }
  return (
    BigInt(intPart || "0") * 10n ** BigInt(scaleDecimals) +
    BigInt(fracPart.padEnd(scaleDecimals, "0") || "0")
  );
}

/**
 * Converts a MoneyMinor in `source.currency` into `targetCurrency` using an integer scaled FX rate
 * (`targetMajor = sourceMajor * (fxRateScaled / 10^fxScaleDecimals)`) and half-to-even rounding.
 */
export function convertMinorWithScaledFx(
  source: MoneyMinor,
  targetCurrency: string,
  fxRateScaled: bigint,
  fxScaleDecimals = 6
): MoneyMinor {
  if (fxScaleDecimals < 0 || fxScaleDecimals > 12 || !Number.isInteger(fxScaleDecimals)) {
    throw new MoneyParseError(`Invalid FX scaleDecimals: ${fxScaleDecimals}`);
  }
  if (fxRateScaled <= 0n) {
    throw new MoneyParseError("FX rate must be strictly positive");
  }
  const targetIso = normalizeCurrencyCode(targetCurrency);
  const targetExp = getCurrencyExponent(targetIso);
  if (source.currency === targetIso && fxRateScaled === 10n ** BigInt(fxScaleDecimals)) {
    return source;
  }

  const numerator = source.amountMinor * fxRateScaled * 10n ** BigInt(targetExp);
  const denominator = 10n ** BigInt(source.exponent + fxScaleDecimals);
  const amountMinor = divideBigIntHalfEven(numerator, denominator);

  return {
    amountMinor,
    currency: targetIso,
    exponent: targetExp,
  };
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const parts: string[] = [];
  for (let idx = rest.length; idx > 0; idx -= 2) {
    const start = idx - 2 > 0 ? idx - 2 : 0;
    parts.unshift(rest.slice(start, idx));
  }
  return `${parts.join(",")},${lastThree}`;
}

function groupWesternDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const parts: string[] = [];
  for (let idx = digits.length; idx > 0; idx -= 3) {
    const start = idx - 3 > 0 ? idx - 3 : 0;
    parts.unshift(digits.slice(start, idx));
  }
  return parts.join(",");
}

export function formatMoneyMinorDisplay(money: MoneyMinor): string {
  const isNeg = money.amountMinor < 0n;
  const absVal = isNeg ? -money.amountMinor : money.amountMinor;
  const divisor = 10n ** BigInt(money.exponent);
  const wholeStr = (absVal / divisor).toString();
  const fracStr = money.exponent === 0
    ? ""
    : `.${(absVal % divisor).toString().padStart(money.exponent, "0")}`;

  const grouped = money.currency === "INR" ? groupIndianDigits(wholeStr) : groupWesternDigits(wholeStr);
  const symbol = CURRENCY_SYMBOLS[money.currency] ?? `${money.currency} `;
  return `${isNeg ? "-" : ""}${symbol}${grouped}${fracStr}`;
}

export function formatMoneyMinorPlain(money: MoneyMinor): string {
  const isNeg = money.amountMinor < 0n;
  const absVal = isNeg ? -money.amountMinor : money.amountMinor;
  if (money.exponent === 0) {
    return `${isNeg ? "-" : ""}${absVal.toString()}`;
  }
  const divisor = 10n ** BigInt(money.exponent);
  const wholeStr = (absVal / divisor).toString();
  const fracStr = (absVal % divisor).toString().padStart(money.exponent, "0");
  return `${isNeg ? "-" : ""}${wholeStr}.${fracStr}`;
}
