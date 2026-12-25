/**
 * @suranyx/ledger-core/money — Fluent Pure-BigInt Value Object
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero runtime dependencies.
 *
 * Every arithmetic operation stays strictly inside integer BigInt minor units and
 * rejects cross-currency mixing via `CurrencyMismatchError`.
 */

import { MoneyParseError, parseDecimalToMinorUnits } from "../cfir/moneyMinor.js";
import {
  CurrencyMismatchError,
  GLOBAL_CURRENCY_REGISTRY,
  convertCurrencyMinorScaled1e6,
  formatMoneyMinorExact,
  type FormatMoneyExactOptions,
  type GlobalCurrencyCode,
  type GlobalCurrencyExponent,
} from "../global/currencyRegistry.js";

export { CurrencyMismatchError };

export class MoneyAllocationError extends Error {
  readonly code = "MONEY_ALLOCATION_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "MoneyAllocationError";
  }
}

export interface MoneyJson {
  readonly amountMinor: string;
  readonly currency: GlobalCurrencyCode;
  readonly formatted: string;
}

const BPS_SCALE = 10_000n;

function assertSupportedCurrency(raw: string): GlobalCurrencyCode {
  const upper = raw.trim().toUpperCase();
  if (upper in GLOBAL_CURRENCY_REGISTRY) {
    return upper as GlobalCurrencyCode;
  }
  throw new MoneyParseError(
    `Unsupported global currency code: "${raw}". Expected one of USD, EUR, GBP, INR, AED, SGD, JPY.`
  );
}

const UNSUPPORTED_CURRENCY_PREFIX_RE =
  /(?:(?:^|[\s+-])(AU\$|CA\$|HK\$|NZ\$|MX\$|NT\$|A\$|C\$|R\$|Z\$)|\b(AUD|CAD|HKD|NZD|MXN|BRL|TWD)\b)/i;

function detectGlobalCurrency(raw: string): GlobalCurrencyCode | undefined {
  const trimmed = raw.trim();
  const unsupported = UNSUPPORTED_CURRENCY_PREFIX_RE.exec(trimmed);
  if (unsupported) {
    const token = (unsupported[1] ?? unsupported[2] ?? "").trim();
    throw new MoneyParseError(
      `Unsupported currency prefix "${token}": supported currencies are USD, EUR, GBP, INR, AED, SGD, JPY.`
    );
  }
  if (/^[+-]?\s*(?:S\$|SG\$)/i.test(trimmed) || /\bSGD\b/i.test(trimmed)) return "SGD";
  if (/^(?:[+-]?\s*)?AED\b/i.test(trimmed) || /\bAED$/i.test(trimmed)) return "AED";
  if (/^[+-]?\s*USD\b/i.test(trimmed) || /\bUSD$/i.test(trimmed) || /US\$/i.test(trimmed)) return "USD";
  if (/^[+-]?\s*INR\b/i.test(trimmed) || /\bINR$/i.test(trimmed)) return "INR";
  if (/^[+-]?\s*EUR\b/i.test(trimmed) || /\bEUR$/i.test(trimmed)) return "EUR";
  if (/^[+-]?\s*GBP\b/i.test(trimmed) || /\bGBP$/i.test(trimmed)) return "GBP";
  if (/^[+-]?\s*JPY\b/i.test(trimmed) || /\bJPY$/i.test(trimmed)) return "JPY";
  if (trimmed.includes("₹") || /\bRS\.?/i.test(trimmed)) return "INR";
  if (trimmed.includes("€")) return "EUR";
  if (trimmed.includes("£")) return "GBP";
  if (trimmed.includes("¥")) return "JPY";
  if (trimmed.includes("$")) return "USD";
  return undefined;
}

function mulDivHalfUp(amountMinor: bigint, numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new MoneyAllocationError("Denominator must be strictly positive.");
  }
  const product = amountMinor * numerator;
  const half = denominator / 2n;
  return product >= 0n ? (product + half) / denominator : (product - half) / denominator;
}

function parsePercentToBps(ratePercent: bigint | number | string): bigint {
  if (typeof ratePercent === "bigint") {
    return ratePercent * 100n;
  }
  if (typeof ratePercent === "number") {
    if (!Number.isFinite(ratePercent)) {
      throw new MoneyParseError(`Invalid percentage rate: ${String(ratePercent)}`);
    }
    return parsePercentToBps(String(ratePercent));
  }
  const trimmed = ratePercent.trim().replace(/%$/, "").trim();
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    throw new MoneyParseError(
      `Invalid percentage "${ratePercent}". Supply an integer or decimal with at most 2 fractional digits (basis-point precision).`
    );
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]!);
  const frac = BigInt((match[3] ?? "").padEnd(2, "0"));
  return sign * (whole * 100n + frac);
}

function toRatioBigInt(ratio: bigint | number): bigint {
  if (typeof ratio === "bigint") {
    if (ratio < 0n) {
      throw new MoneyAllocationError("Allocation ratios cannot be negative.");
    }
    return ratio;
  }
  if (typeof ratio !== "number" || !Number.isInteger(ratio) || !Number.isSafeInteger(ratio) || ratio < 0) {
    throw new MoneyAllocationError(
      `Allocation ratio must be a non-negative safe integer or BigInt (received ${String(ratio)}).`
    );
  }
  return BigInt(ratio);
}

/**
 * Immutable pure-BigInt monetary value object isolated per ISO-4217 currency.
 */
export class Money {
  readonly minor: bigint;
  readonly currency: GlobalCurrencyCode;
  readonly exponent: GlobalCurrencyExponent;

  constructor(amountMinor: bigint, currency: GlobalCurrencyCode) {
    if (typeof amountMinor !== "bigint") {
      throw new MoneyParseError("Money minor units must be a BigInt.");
    }
    const iso = assertSupportedCurrency(currency);
    this.minor = amountMinor;
    this.currency = iso;
    this.exponent = GLOBAL_CURRENCY_REGISTRY[iso].exponent;
    Object.freeze(this);
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency);
    }
  }

  static zero(currency: GlobalCurrencyCode): Money {
    return new Money(0n, currency);
  }

  static sum(items: readonly Money[], currency?: GlobalCurrencyCode): Money {
    if (items.length === 0) {
      if (currency === undefined) {
        throw new MoneyParseError("Money.sum requires an explicit currency when summing an empty array.");
      }
      return Money.zero(currency);
    }
    const baseCurrency = currency !== undefined ? assertSupportedCurrency(currency) : items[0]!.currency;
    let total = 0n;
    for (const item of items) {
      if (item.currency !== baseCurrency) {
        throw new CurrencyMismatchError(baseCurrency, item.currency);
      }
      total += item.minor;
    }
    return new Money(total, baseCurrency);
  }

  static min(items: readonly Money[]): Money {
    if (items.length === 0) {
      throw new MoneyParseError("Money.min requires at least one Money value.");
    }
    let best = items[0]!;
    for (let i = 1; i < items.length; i += 1) {
      const next = items[i]!;
      best.assertSameCurrency(next);
      if (next.minor < best.minor) best = next;
    }
    return best;
  }

  static max(items: readonly Money[]): Money {
    if (items.length === 0) {
      throw new MoneyParseError("Money.max requires at least one Money value.");
    }
    let best = items[0]!;
    for (let i = 1; i < items.length; i += 1) {
      const next = items[i]!;
      best.assertSameCurrency(next);
      if (next.minor > best.minor) best = next;
    }
    return best;
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.minor + other.minor, this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.minor - other.minor, this.currency);
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.minor === other.minor;
  }

  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    if (this.minor < other.minor) return -1;
    if (this.minor > other.minor) return 1;
    return 0;
  }

  greaterThan(other: Money): boolean {
    return this.compare(other) === 1;
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.compare(other) >= 0;
  }

  lessThan(other: Money): boolean {
    return this.compare(other) === -1;
  }

  lessThanOrEqual(other: Money): boolean {
    return this.compare(other) <= 0;
  }

  isZero(): boolean {
    return this.minor === 0n;
  }

  isPositive(): boolean {
    return this.minor > 0n;
  }

  isNegative(): boolean {
    return this.minor < 0n;
  }

  abs(): Money {
    return this.minor < 0n ? new Money(-this.minor, this.currency) : this;
  }

  negate(): Money {
    return this.minor === 0n ? this : new Money(-this.minor, this.currency);
  }

  /**
   * Multiplies by basis points (10,000 bps = 100%) using pure-BigInt half-up rounding.
   */
  multiplyBps(bps: bigint): Money {
    return new Money(mulDivHalfUp(this.minor, bps, BPS_SCALE), this.currency);
  }

  /**
   * Computes an exact percentage using basis-point precision (e.g. `18` or `"12.5"`).
   */
  percentage(ratePercent: bigint | number | string): Money {
    return this.multiplyBps(parsePercentToBps(ratePercent));
  }

  /**
   * Allocates this Money value across integer/BigInt ratios with exact 0n conservation.
   * Remainder minor units go to the earliest positive-ratio shares; negative amounts
   * preserve exact symmetric magnitude and sign conservation.
   */
  allocate(ratios: readonly (bigint | number)[]): Money[] {
    if (ratios.length === 0) {
      throw new MoneyAllocationError("allocate() requires at least one ratio.");
    }
    const normalized = ratios.map(toRatioBigInt);
    const totalRatio = normalized.reduce((acc, r) => acc + r, 0n);
    if (totalRatio <= 0n) {
      throw new MoneyAllocationError("allocate() ratios must sum to a strictly positive value.");
    }

    const sign = this.minor < 0n ? -1n : 1n;
    const absTotal = this.minor < 0n ? -this.minor : this.minor;

    const baseShares: bigint[] = [];
    let allocatedAbs = 0n;
    for (const r of normalized) {
      const share = (absTotal * r) / totalRatio;
      baseShares.push(share);
      allocatedAbs += share;
    }

    let remainder = absTotal - allocatedAbs;
    for (let i = 0; i < normalized.length && remainder > 0n; i += 1) {
      if (normalized[i]! > 0n) {
        baseShares[i] = baseShares[i]! + 1n;
        remainder -= 1n;
      }
    }

    return baseShares.map((s) => new Money(sign * s, this.currency));
  }

  /**
   * Splits this Money value evenly into `parts` shares with exact 0n remainder conservation.
   */
  split(parts: number | bigint): Money[] {
    let count: number;
    if (typeof parts === "bigint") {
      if (parts <= 0n || parts > 100_000n) {
        throw new MoneyAllocationError("split() parts must be between 1 and 100000.");
      }
      count = Number(parts);
    } else if (typeof parts === "number" && Number.isInteger(parts) && parts > 0 && parts <= 100_000) {
      count = parts;
    } else {
      throw new MoneyAllocationError(`split() parts must be a positive integer (received ${String(parts)}).`);
    }
    const ratios = new Array<bigint>(count).fill(1n);
    return this.allocate(ratios);
  }

  /**
   * Converts to `targetCurrency` using an integer FX rate scaled by 1,000,000 (`1e6`).
   */
  convert(targetCurrency: GlobalCurrencyCode, fxRateScaled1e6: bigint): Money {
    const dest = assertSupportedCurrency(targetCurrency);
    const converted = convertCurrencyMinorScaled1e6(this.minor, this.currency, dest, fxRateScaled1e6);
    return new Money(converted, dest);
  }

  format(options?: FormatMoneyExactOptions): string {
    return formatMoneyMinorExact(this.minor, this.currency, options);
  }

  toJSON(): MoneyJson {
    return {
      amountMinor: this.minor.toString(),
      currency: this.currency,
      formatted: this.format(),
    };
  }

  toString(): string {
    return this.format();
  }
}

/**
 * Fluent factory for constructing immutable pure-BigInt `Money` values:
 * - `money(1999n, "USD")`
 * - `money("$19.99")`
 * - `money("19.99", "USD")`
 */
export function money(amountMinor: bigint, currency: GlobalCurrencyCode): Money;
export function money(raw: string, currency?: GlobalCurrencyCode): Money;
export function money(
  amountOrRaw: bigint | string,
  currency?: GlobalCurrencyCode
): Money {
  if (typeof amountOrRaw === "bigint") {
    if (currency === undefined) {
      throw new MoneyParseError("Currency code is required when constructing Money from a BigInt.");
    }
    return new Money(amountOrRaw, currency);
  }
  if (typeof amountOrRaw !== "string" || !amountOrRaw.trim()) {
    throw new MoneyParseError("Monetary string must be non-empty.");
  }
  const detected = detectGlobalCurrency(amountOrRaw);
  const resolved = currency !== undefined ? assertSupportedCurrency(currency) : detected;
  if (resolved === undefined) {
    throw new MoneyParseError(
      `Cannot infer currency from "${amountOrRaw}". Pass an explicit ISO-4217 currency code or include a currency symbol.`
    );
  }
  if (currency !== undefined && detected !== undefined && detected !== resolved) {
    throw new CurrencyMismatchError(resolved, detected);
  }
  const parsed = parseDecimalToMinorUnits(amountOrRaw, resolved, {
    subMinorHandling: "REJECT",
  });
  return new Money(parsed.amountMinor, resolved);
}
