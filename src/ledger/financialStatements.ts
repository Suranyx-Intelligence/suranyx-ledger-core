/**
 * @suranyx/ledger-core/ledger — Pure-BigInt Financial Statements Generator
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads.
 * Derives Trial Balance, Income Statement, and Balance Sheet (`Assets === Liabilities + Equity`,
 * `0n` drift) directly from immutable `HashChainedEntry[]`.
 */

import { CurrencyMismatchError } from "../cfir/moneyMinor.js";
import type { LedgerAccountType, LedgerSide } from "./doubleEntryLedger.js";

export interface StatementLineLike {
  readonly accountCode: string;
  readonly accountName?: string;
  readonly accountType: LedgerAccountType;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency: string;
}

export interface StatementEntryLike {
  readonly lines: readonly StatementLineLike[];
}

export interface TrialBalanceRow {
  readonly accountCode: string;
  readonly accountName: string;
  readonly accountType: LedgerAccountType;
  readonly debitsMinor: bigint;
  readonly creditsMinor: bigint;
  readonly normalBalanceMinor: bigint;
}

export interface TrialBalanceReport {
  readonly currency: string;
  readonly rows: readonly TrialBalanceRow[];
  readonly totalDebitsMinor: bigint;
  readonly totalCreditsMinor: bigint;
  readonly driftMinor: bigint;
  readonly balanced: boolean;
}

export interface StatementAccountRow {
  readonly accountCode: string;
  readonly accountName: string;
  readonly balanceMinor: bigint;
}

export interface IncomeStatementReport {
  readonly currency: string;
  readonly revenueRows: readonly StatementAccountRow[];
  readonly expenseRows: readonly StatementAccountRow[];
  readonly totalRevenueMinor: bigint;
  readonly totalExpensesMinor: bigint;
  readonly netIncomeMinor: bigint;
}

export interface BalanceSheetReport {
  readonly currency: string;
  readonly assetRows: readonly StatementAccountRow[];
  readonly liabilityRows: readonly StatementAccountRow[];
  readonly equityRows: readonly StatementAccountRow[];
  readonly totalAssetsMinor: bigint;
  readonly totalLiabilitiesMinor: bigint;
  readonly baseEquityMinor: bigint;
  readonly retainedEarningsMinor: bigint;
  readonly totalEquityMinor: bigint;
  readonly totalLiabilitiesAndEquityMinor: bigint;
  readonly driftMinor: bigint;
  readonly balanced: boolean;
}

function normalizeCurrency(currency: string): string {
  return currency.trim().toUpperCase();
}

function isDebitNormal(type: LedgerAccountType): boolean {
  return type === "ASSET" || type === "EXPENSE";
}

function aggregateByAccount(
  entries: readonly StatementEntryLike[],
  currency: string
): TrialBalanceRow[] {
  const iso = normalizeCurrency(currency);
  const map = new Map<
    string,
    { accountName: string; accountType: LedgerAccountType; debits: bigint; credits: bigint }
  >();

  for (const entry of entries) {
    for (const line of entry.lines) {
      const lineCur = normalizeCurrency(line.currency);
      if (lineCur !== iso) {
        throw new CurrencyMismatchError(iso, lineCur);
      }
      const existing = map.get(line.accountCode) ?? {
        accountName: line.accountName ?? line.accountCode,
        accountType: line.accountType,
        debits: 0n,
        credits: 0n,
      };
      if (line.side === "DEBIT") existing.debits += line.amountMinor;
      else existing.credits += line.amountMinor;
      map.set(line.accountCode, existing);
    }
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([accountCode, v]) => ({
      accountCode,
      accountName: v.accountName,
      accountType: v.accountType,
      debitsMinor: v.debits,
      creditsMinor: v.credits,
      normalBalanceMinor: isDebitNormal(v.accountType) ? v.debits - v.credits : v.credits - v.debits,
    }));
}

/**
 * Generates a single-currency Trial Balance enforcing `totalDebitsMinor === totalCreditsMinor`.
 */
export function generateTrialBalance(
  entries: readonly StatementEntryLike[],
  currency: string
): TrialBalanceReport {
  const iso = normalizeCurrency(currency);
  const rows = aggregateByAccount(entries, iso);
  let totalDebitsMinor = 0n;
  let totalCreditsMinor = 0n;
  for (const row of rows) {
    totalDebitsMinor += row.debitsMinor;
    totalCreditsMinor += row.creditsMinor;
  }
  const driftMinor = totalDebitsMinor - totalCreditsMinor;
  return {
    currency: iso,
    rows,
    totalDebitsMinor,
    totalCreditsMinor,
    driftMinor,
    balanced: driftMinor === 0n,
  };
}

/**
 * Generates a single-currency Income Statement (`netIncomeMinor = revenue - expenses`).
 */
export function generateIncomeStatement(
  entries: readonly StatementEntryLike[],
  currency: string
): IncomeStatementReport {
  const iso = normalizeCurrency(currency);
  const rows = aggregateByAccount(entries, iso);
  const revenueRows: StatementAccountRow[] = [];
  const expenseRows: StatementAccountRow[] = [];
  let totalRevenueMinor = 0n;
  let totalExpensesMinor = 0n;

  for (const row of rows) {
    if (row.accountType === "REVENUE") {
      revenueRows.push({
        accountCode: row.accountCode,
        accountName: row.accountName,
        balanceMinor: row.normalBalanceMinor,
      });
      totalRevenueMinor += row.normalBalanceMinor;
    } else if (row.accountType === "EXPENSE") {
      expenseRows.push({
        accountCode: row.accountCode,
        accountName: row.accountName,
        balanceMinor: row.normalBalanceMinor,
      });
      totalExpensesMinor += row.normalBalanceMinor;
    }
  }

  return {
    currency: iso,
    revenueRows,
    expenseRows,
    totalRevenueMinor,
    totalExpensesMinor,
    netIncomeMinor: totalRevenueMinor - totalExpensesMinor,
  };
}

/**
 * Generates a single-currency Balance Sheet rolling current-period Net Income into
 * Retained Earnings so `totalAssetsMinor === totalLiabilitiesAndEquityMinor` (`0n` drift).
 */
export function generateBalanceSheet(
  entries: readonly StatementEntryLike[],
  currency: string
): BalanceSheetReport {
  const iso = normalizeCurrency(currency);
  const rows = aggregateByAccount(entries, iso);
  const income = generateIncomeStatement(entries, iso);

  const assetRows: StatementAccountRow[] = [];
  const liabilityRows: StatementAccountRow[] = [];
  const equityRows: StatementAccountRow[] = [];
  let totalAssetsMinor = 0n;
  let totalLiabilitiesMinor = 0n;
  let baseEquityMinor = 0n;

  for (const row of rows) {
    if (row.accountType === "ASSET") {
      assetRows.push({
        accountCode: row.accountCode,
        accountName: row.accountName,
        balanceMinor: row.normalBalanceMinor,
      });
      totalAssetsMinor += row.normalBalanceMinor;
    } else if (row.accountType === "LIABILITY") {
      liabilityRows.push({
        accountCode: row.accountCode,
        accountName: row.accountName,
        balanceMinor: row.normalBalanceMinor,
      });
      totalLiabilitiesMinor += row.normalBalanceMinor;
    } else if (row.accountType === "EQUITY") {
      equityRows.push({
        accountCode: row.accountCode,
        accountName: row.accountName,
        balanceMinor: row.normalBalanceMinor,
      });
      baseEquityMinor += row.normalBalanceMinor;
    }
  }

  const retainedEarningsMinor = income.netIncomeMinor;
  const totalEquityMinor = baseEquityMinor + retainedEarningsMinor;
  const totalLiabilitiesAndEquityMinor = totalLiabilitiesMinor + totalEquityMinor;
  const driftMinor = totalAssetsMinor - totalLiabilitiesAndEquityMinor;

  return {
    currency: iso,
    assetRows,
    liabilityRows,
    equityRows,
    totalAssetsMinor,
    totalLiabilitiesMinor,
    baseEquityMinor,
    retainedEarningsMinor,
    totalEquityMinor,
    totalLiabilitiesAndEquityMinor,
    driftMinor,
    balanced: driftMinor === 0n,
  };
}
