/**
 * @suranyx/ledger-core/metrics — Browser-Safe Pure-BigInt SaaS Metrics & Cash Runway Engine
 *
 * Strictly zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero runtime dependencies. Every monetary total, basis point, ratio, and
 * runway projection is computed with exact BigInt integer arithmetic.
 */

import { CurrencyMismatchError } from "../cfir/moneyMinor.js";
import {
  GLOBAL_CURRENCY_REGISTRY,
  formatMoneyMinorExact,
  type GlobalCurrencyCode,
} from "../global/currencyRegistry.js";

export type MetricsCurrencyCode = GlobalCurrencyCode;

export type SubscriptionStatus = "active" | "canceled" | "paused" | "trialing";
export type BillingInterval = "monthly" | "quarterly" | "annual" | "weekly" | "custom";

export interface SubscriptionMetricInput {
  readonly id: string;
  readonly status: SubscriptionStatus;
  readonly amountMinor: bigint;
  readonly billingInterval: BillingInterval;
  readonly intervalMonths?: number;
  readonly currency: MetricsCurrencyCode;
  readonly customerId?: string;
}

export interface MrrCalculationResult {
  readonly currency: MetricsCurrencyCode;
  readonly activeSubscriptionCount: number;
  readonly activeCustomerCount: number;
  readonly excludedCount: number;
  readonly mrrMinor: bigint;
  readonly arrMinor: bigint;
  readonly arpuMinor: bigint;
  readonly formatted: {
    readonly mrr: string;
    readonly arr: string;
    readonly arpu: string;
  };
}

export interface SaasGrowthMetricsInput {
  readonly currency: MetricsCurrencyCode;
  readonly startingMrrMinor: bigint;
  readonly newMrrMinor: bigint;
  readonly expansionMrrMinor: bigint;
  readonly contractionMrrMinor: bigint;
  readonly churnedMrrMinor: bigint;
  readonly startingCustomers?: number;
  readonly churnedCustomers?: number;
}

export interface SaasGrowthMetricsResult {
  readonly currency: MetricsCurrencyCode;
  readonly startingMrrMinor: bigint;
  readonly newMrrMinor: bigint;
  readonly expansionMrrMinor: bigint;
  readonly contractionMrrMinor: bigint;
  readonly churnedMrrMinor: bigint;
  readonly endingMrrMinor: bigint;
  readonly netNewMrrMinor: bigint;
  readonly endingArrMinor: bigint;
  readonly netNewArrMinor: bigint;
  readonly nrrBps: bigint | null;
  readonly grrBps: bigint | null;
  readonly grossMrrChurnBps: bigint | null;
  readonly logoChurnBps: bigint | null;
  readonly quickRatioScaled100: bigint | null;
  readonly quickRatioLabel: string;
  readonly formatted: {
    readonly startingMrr: string;
    readonly endingMrr: string;
    readonly netNewMrr: string;
    readonly endingArr: string;
    readonly netNewArr: string;
    readonly nrr: string | null;
    readonly grr: string | null;
    readonly grossMrrChurn: string | null;
    readonly logoChurn: string | null;
    readonly quickRatio: string;
  };
}

export type RunwayHealthStatus =
  | "DEFAULT_ALIVE"
  | "DEPLETED"
  | "CRITICAL"
  | "CAUTION"
  | "HEALTHY";

export interface CashRunwayInput {
  readonly currency: MetricsCurrencyCode;
  readonly cashBalanceMinor: bigint;
  readonly monthlyGrossBurnMinor: bigint;
  readonly monthlyRevenueMinor?: bigint;
  readonly netNewArrMinor?: bigint;
}

export interface CashRunwayResult {
  readonly currency: MetricsCurrencyCode;
  readonly cashBalanceMinor: bigint;
  readonly monthlyGrossBurnMinor: bigint;
  readonly monthlyRevenueMinor: bigint;
  readonly monthlyNetBurnMinor: bigint;
  readonly monthlyNetSurplusMinor: bigint;
  readonly status: RunwayHealthStatus;
  readonly isProfitable: boolean;
  readonly runwayMonthsScaled10: bigint | null;
  readonly runwayDays: bigint | null;
  readonly runwayLabel: string;
  readonly burnMultipleScaled100: bigint | null;
  readonly burnMultipleLabel: string | null;
  readonly formatted: {
    readonly cashBalance: string;
    readonly monthlyGrossBurn: string;
    readonly monthlyRevenue: string;
    readonly monthlyNetBurn: string;
    readonly monthlyNetSurplus: string;
  };
}

const BPS_ONE_HUNDRED_PERCENT = 10_000n;

function assertCurrency(currency: string): asserts currency is MetricsCurrencyCode {
  if (!(currency in GLOBAL_CURRENCY_REGISTRY)) {
    throw new Error(`Unsupported ISO-4217 currency code: "${currency}"`);
  }
}

function assertNonNegativeBigInt(value: bigint, label: string): void {
  if (typeof value !== "bigint") {
    throw new TypeError(`${label} must be a BigInt.`);
  }
  if (value < 0n) {
    throw new RangeError(`${label} cannot be negative (got ${value.toString()}n).`);
  }
}

function assertNonNegativeSafeInt(value: number | undefined, label: string): void {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer (got ${String(value)}).`);
  }
}

/**
 * Exact pure-BigInt half-away-from-zero division for arbitrary positive denominators.
 */
function roundDivHalfAwayFromZero(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError("Division denominator must be strictly positive.");
  }
  if (numerator >= 0n) {
    return (numerator * 2n + denominator) / (denominator * 2n);
  }
  return -((-numerator * 2n + denominator) / (denominator * 2n));
}

function minBigInt(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function maxBigInt(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

export function formatMetricsBpsPercent(bps: bigint): string {
  const isNeg = bps < 0n;
  const abs = isNeg ? -bps : bps;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${isNeg ? "-" : ""}${whole.toString()}.${frac}%`;
}

export function formatScaledRatio100(scaled: bigint): string {
  const isNeg = scaled < 0n;
  const abs = isNeg ? -scaled : scaled;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${isNeg ? "-" : ""}${whole.toString()}.${frac}x`;
}

function formatScaledTenths(scaled: bigint): string {
  const isNeg = scaled < 0n;
  const abs = isNeg ? -scaled : scaled;
  const whole = abs / 10n;
  const frac = abs % 10n;
  return `${isNeg ? "-" : ""}${whole.toString()}.${frac.toString()}`;
}

function normalizeSubscriptionToMonthlyMinor(sub: SubscriptionMetricInput): bigint {
  switch (sub.billingInterval) {
    case "monthly":
      return sub.amountMinor;
    case "quarterly":
      return roundDivHalfAwayFromZero(sub.amountMinor, 3n);
    case "annual":
      return roundDivHalfAwayFromZero(sub.amountMinor, 12n);
    case "weekly":
      return roundDivHalfAwayFromZero(sub.amountMinor * 52n, 12n);
    case "custom": {
      if (
        typeof sub.intervalMonths !== "number" ||
        !Number.isSafeInteger(sub.intervalMonths) ||
        sub.intervalMonths <= 0
      ) {
        throw new RangeError(
          `Subscription "${sub.id}" with billingInterval="custom" requires positive integer intervalMonths.`
        );
      }
      return roundDivHalfAwayFromZero(sub.amountMinor, BigInt(sub.intervalMonths));
    }
    default:
      throw new Error(`Unsupported billingInterval "${String(sub.billingInterval)}" on subscription "${sub.id}".`);
  }
}

/**
 * Compute exact single-currency MRR, ARR, and ARPU from normalized subscription records.
 * Throws CurrencyMismatchError if any active subscription uses a different currency.
 */
export function calculateMrrFromSubscriptions(
  subscriptions: readonly SubscriptionMetricInput[],
  currency: MetricsCurrencyCode
): MrrCalculationResult {
  assertCurrency(currency);
  if (!Array.isArray(subscriptions)) {
    throw new TypeError("subscriptions must be an array.");
  }

  let activeSubscriptionCount = 0;
  let excludedCount = 0;
  let mrrMinor = 0n;
  const activeCustomers = new Set<string>();

  for (const sub of subscriptions) {
    assertNonNegativeBigInt(sub.amountMinor, `subscription "${sub.id}" amountMinor`);
    if (sub.status !== "active") {
      excludedCount += 1;
      continue;
    }
    if (sub.currency !== currency) {
      throw new CurrencyMismatchError(currency, sub.currency);
    }
    mrrMinor += normalizeSubscriptionToMonthlyMinor(sub);
    activeSubscriptionCount += 1;
    const customerKey = sub.customerId?.trim() || sub.id;
    activeCustomers.add(customerKey);
  }

  const activeCustomerCount = activeCustomers.size;
  const arrMinor = mrrMinor * 12n;
  const arpuMinor =
    activeCustomerCount > 0 ? roundDivHalfAwayFromZero(mrrMinor, BigInt(activeCustomerCount)) : 0n;

  return {
    currency,
    activeSubscriptionCount,
    activeCustomerCount,
    excludedCount,
    mrrMinor,
    arrMinor,
    arpuMinor,
    formatted: {
      mrr: formatMoneyMinorExact(mrrMinor, currency),
      arr: formatMoneyMinorExact(arrMinor, currency),
      arpu: formatMoneyMinorExact(arpuMinor, currency),
    },
  };
}

/**
 * Compute exact SaaS growth metrics (Ending/Net New MRR & ARR, NRR, GRR, Churn, Quick Ratio)
 * strictly in BigInt minor units and basis points (10000n = 100.00%).
 */
export function calculateSaasGrowthMetrics(
  input: SaasGrowthMetricsInput
): SaasGrowthMetricsResult {
  assertCurrency(input.currency);
  assertNonNegativeBigInt(input.startingMrrMinor, "startingMrrMinor");
  assertNonNegativeBigInt(input.newMrrMinor, "newMrrMinor");
  assertNonNegativeBigInt(input.expansionMrrMinor, "expansionMrrMinor");
  assertNonNegativeBigInt(input.contractionMrrMinor, "contractionMrrMinor");
  assertNonNegativeBigInt(input.churnedMrrMinor, "churnedMrrMinor");
  assertNonNegativeSafeInt(input.startingCustomers, "startingCustomers");
  assertNonNegativeSafeInt(input.churnedCustomers, "churnedCustomers");

  const endingMrrMinor =
    input.startingMrrMinor +
    input.newMrrMinor +
    input.expansionMrrMinor -
    input.contractionMrrMinor -
    input.churnedMrrMinor;
  const netNewMrrMinor = endingMrrMinor - input.startingMrrMinor;
  const endingArrMinor = endingMrrMinor * 12n;
  const netNewArrMinor = netNewMrrMinor * 12n;

  const hasStarting = input.startingMrrMinor > 0n;
  const nrrBps = hasStarting
    ? roundDivHalfAwayFromZero(
        (input.startingMrrMinor +
          input.expansionMrrMinor -
          input.contractionMrrMinor -
          input.churnedMrrMinor) *
          BPS_ONE_HUNDRED_PERCENT,
        input.startingMrrMinor
      )
    : null;
  const grrBps = hasStarting
    ? minBigInt(
        BPS_ONE_HUNDRED_PERCENT,
        maxBigInt(
          0n,
          roundDivHalfAwayFromZero(
            (input.startingMrrMinor - input.contractionMrrMinor - input.churnedMrrMinor) *
              BPS_ONE_HUNDRED_PERCENT,
            input.startingMrrMinor
          )
        )
      )
    : null;
  const grossMrrChurnBps = hasStarting
    ? roundDivHalfAwayFromZero(input.churnedMrrMinor * BPS_ONE_HUNDRED_PERCENT, input.startingMrrMinor)
    : null;

  const logoChurnBps =
    input.startingCustomers !== undefined && input.startingCustomers > 0
      ? roundDivHalfAwayFromZero(
          BigInt(input.churnedCustomers ?? 0) * BPS_ONE_HUNDRED_PERCENT,
          BigInt(input.startingCustomers)
        )
      : null;

  const growthMinor = input.newMrrMinor + input.expansionMrrMinor;
  const lossMinor = input.contractionMrrMinor + input.churnedMrrMinor;

  let quickRatioScaled100: bigint | null = null;
  let quickRatioLabel = "N/A";
  if (lossMinor > 0n) {
    quickRatioScaled100 = roundDivHalfAwayFromZero(growthMinor * 100n, lossMinor);
    quickRatioLabel = formatScaledRatio100(quickRatioScaled100);
  } else if (growthMinor > 0n) {
    quickRatioScaled100 = null;
    quickRatioLabel = "INFINITE";
  }

  return {
    currency: input.currency,
    startingMrrMinor: input.startingMrrMinor,
    newMrrMinor: input.newMrrMinor,
    expansionMrrMinor: input.expansionMrrMinor,
    contractionMrrMinor: input.contractionMrrMinor,
    churnedMrrMinor: input.churnedMrrMinor,
    endingMrrMinor,
    netNewMrrMinor,
    endingArrMinor,
    netNewArrMinor,
    nrrBps,
    grrBps,
    grossMrrChurnBps,
    logoChurnBps,
    quickRatioScaled100,
    quickRatioLabel,
    formatted: {
      startingMrr: formatMoneyMinorExact(input.startingMrrMinor, input.currency),
      endingMrr: formatMoneyMinorExact(endingMrrMinor, input.currency),
      netNewMrr: formatMoneyMinorExact(netNewMrrMinor, input.currency),
      endingArr: formatMoneyMinorExact(endingArrMinor, input.currency),
      netNewArr: formatMoneyMinorExact(netNewArrMinor, input.currency),
      nrr: nrrBps !== null ? formatMetricsBpsPercent(nrrBps) : null,
      grr: grrBps !== null ? formatMetricsBpsPercent(grrBps) : null,
      grossMrrChurn: grossMrrChurnBps !== null ? formatMetricsBpsPercent(grossMrrChurnBps) : null,
      logoChurn: logoChurnBps !== null ? formatMetricsBpsPercent(logoChurnBps) : null,
      quickRatio: quickRatioLabel,
    },
  };
}

/**
 * Compute exact cash runway (DEFAULT_ALIVE, DEPLETED, CRITICAL, CAUTION, HEALTHY)
 * and optional Burn Multiple with zero division-by-zero crashes.
 */
export function calculateCashRunway(input: CashRunwayInput): CashRunwayResult {
  assertCurrency(input.currency);
  if (typeof input.cashBalanceMinor !== "bigint") {
    throw new TypeError("cashBalanceMinor must be a BigInt.");
  }
  assertNonNegativeBigInt(input.monthlyGrossBurnMinor, "monthlyGrossBurnMinor");
  const monthlyRevenueMinor = input.monthlyRevenueMinor ?? 0n;
  assertNonNegativeBigInt(monthlyRevenueMinor, "monthlyRevenueMinor");

  const monthlyNetBurnMinor = input.monthlyGrossBurnMinor - monthlyRevenueMinor;

  let status: RunwayHealthStatus;
  let isProfitable = false;
  let runwayMonthsScaled10: bigint | null = null;
  let runwayDays: bigint | null = null;
  let runwayLabel: string;
  let monthlyNetSurplusMinor = 0n;

  if (monthlyNetBurnMinor <= 0n) {
    status = "DEFAULT_ALIVE";
    isProfitable = true;
    runwayMonthsScaled10 = null;
    runwayDays = null;
    monthlyNetSurplusMinor = -monthlyNetBurnMinor;
    runwayLabel = "Default Alive (Cash-Flow Positive)";
  } else if (input.cashBalanceMinor <= 0n) {
    status = "DEPLETED";
    isProfitable = false;
    runwayMonthsScaled10 = 0n;
    runwayDays = 0n;
    runwayLabel = "0.0 months (Depleted)";
  } else {
    runwayMonthsScaled10 = roundDivHalfAwayFromZero(input.cashBalanceMinor * 10n, monthlyNetBurnMinor);
    runwayDays = roundDivHalfAwayFromZero(input.cashBalanceMinor * 30n, monthlyNetBurnMinor);
    status =
      runwayMonthsScaled10 < 60n
        ? "CRITICAL"
        : runwayMonthsScaled10 < 120n
          ? "CAUTION"
          : "HEALTHY";
    runwayLabel = `${formatScaledTenths(runwayMonthsScaled10)} months`;
  }

  let burnMultipleScaled100: bigint | null = null;
  let burnMultipleLabel: string | null = null;
  if (
    monthlyNetBurnMinor > 0n &&
    input.netNewArrMinor !== undefined &&
    input.netNewArrMinor > 0n
  ) {
    burnMultipleScaled100 = roundDivHalfAwayFromZero(
      monthlyNetBurnMinor * 12n * 100n,
      input.netNewArrMinor
    );
    burnMultipleLabel = formatScaledRatio100(burnMultipleScaled100);
  }

  return {
    currency: input.currency,
    cashBalanceMinor: input.cashBalanceMinor,
    monthlyGrossBurnMinor: input.monthlyGrossBurnMinor,
    monthlyRevenueMinor,
    monthlyNetBurnMinor,
    monthlyNetSurplusMinor,
    status,
    isProfitable,
    runwayMonthsScaled10,
    runwayDays,
    runwayLabel,
    burnMultipleScaled100,
    burnMultipleLabel,
    formatted: {
      cashBalance: formatMoneyMinorExact(input.cashBalanceMinor, input.currency),
      monthlyGrossBurn: formatMoneyMinorExact(input.monthlyGrossBurnMinor, input.currency),
      monthlyRevenue: formatMoneyMinorExact(monthlyRevenueMinor, input.currency),
      monthlyNetBurn: formatMoneyMinorExact(monthlyNetBurnMinor, input.currency),
      monthlyNetSurplus: formatMoneyMinorExact(monthlyNetSurplusMinor, input.currency),
    },
  };
}
