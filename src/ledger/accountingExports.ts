/**
 * @suranyx/ledger-core/ledger — DDE-Safe QuickBooks Desktop (.iif) & Xero Manual Journal (.csv) Exporters
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero runtime dependencies. Every entry is verified strictly balanced (`0n` drift) before
 * emitting a single byte, and every text field is neutralized against spreadsheet formula/DDE injection.
 */

import { CurrencyMismatchError, getCurrencyExponent } from "../cfir/moneyMinor.js";
import {
  csvNumericCell,
  formatCsvNumericMinorCell,
  sanitizeCsvTextCell,
  serializeRfc4180Csv,
} from "../export/csvFormulaGuard.js";
import { LedgerImbalanceError, type LedgerSide } from "./doubleEntryLedger.js";

export class AccountingExportError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AccountingExportError";
    this.code = code;
  }
}

export interface AccountingExportLineLike {
  readonly accountCode: string;
  readonly accountName?: string;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency?: string;
  readonly taxRate?: string;
}

export interface AccountingExportEntryLike {
  readonly id?: string | number;
  readonly seq?: number;
  readonly date?: string;
  readonly postedAtIso?: string;
  readonly memo?: string;
  readonly description?: string;
  readonly reference?: string;
  readonly name?: string;
  readonly currency?: string;
  readonly lines: readonly AccountingExportLineLike[];
}

export interface QuickBooksIifExportOptions {
  readonly trnsType?: string;
  readonly defaultName?: string;
  readonly defaultCurrency?: string;
}

export interface XeroManualJournalCsvOptions {
  readonly defaultTaxRate?: string;
  readonly defaultCurrency?: string;
  readonly includeBom?: boolean;
}

function sanitizeIifField(raw: string | undefined | null): string {
  if (raw === undefined || raw === null) return "";
  const noControls = String(raw).replace(/[\t\r\n]+/g, " ").trim();
  return sanitizeCsvTextCell(noControls).replace(/[\t\r\n]+/g, " ");
}

function resolveEntryDateIso(entry: AccountingExportEntryLike): string {
  const raw = (entry.date ?? entry.postedAtIso ?? "").trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (match?.[1]) return match[1];
  if (raw.length > 0) return raw;
  throw new AccountingExportError("MISSING_DATE", "Journal entry is missing date / postedAtIso.");
}

function isoDateToUsMmDdYyyy(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return sanitizeIifField(dateStr);
  return `${match[2]}/${match[3]}/${match[1]}`;
}

function validateBalancedEntry(
  entry: AccountingExportEntryLike,
  index: number,
  defaultCurrency: string
): readonly {
  readonly accountCode: string;
  readonly accountName: string;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly taxRate?: string;
}[] {
  if (!Array.isArray(entry.lines) || entry.lines.length < 2) {
    throw new AccountingExportError(
      "INSUFFICIENT_LINES",
      `Entry #${entry.seq ?? entry.id ?? index + 1} requires at least 2 posting lines.`
    );
  }
  const totalsByCurrency = new Map<string, { debits: bigint; credits: bigint }>();
  const normalized: Array<{
    accountCode: string;
    accountName: string;
    side: LedgerSide;
    amountMinor: bigint;
    currency: string;
    taxRate?: string;
  }> = [];

  for (const line of entry.lines) {
    if (typeof line.amountMinor !== "bigint" || line.amountMinor <= 0n) {
      throw new AccountingExportError(
        "INVALID_AMOUNT",
        `Entry #${entry.seq ?? entry.id ?? index + 1} line on "${line.accountCode}" must have positive BigInt amountMinor.`
      );
    }
    if (line.side !== "DEBIT" && line.side !== "CREDIT") {
      throw new AccountingExportError(
        "INVALID_SIDE",
        `Entry #${entry.seq ?? entry.id ?? index + 1} has invalid side "${String(line.side)}".`
      );
    }
    const currency = (line.currency ?? entry.currency ?? defaultCurrency).trim().toUpperCase();
    const bucket = totalsByCurrency.get(currency) ?? { debits: 0n, credits: 0n };
    if (line.side === "DEBIT") bucket.debits += line.amountMinor;
    else bucket.credits += line.amountMinor;
    totalsByCurrency.set(currency, bucket);

    normalized.push({
      accountCode: line.accountCode.trim(),
      accountName: (line.accountName ?? line.accountCode).trim(),
      side: line.side,
      amountMinor: line.amountMinor,
      currency,
      ...(line.taxRate !== undefined ? { taxRate: line.taxRate } : {}),
    });
  }

  for (const [currency, totals] of totalsByCurrency.entries()) {
    if (totals.debits !== totals.credits) {
      throw new LedgerImbalanceError(currency, totals.debits, totals.credits);
    }
  }

  return normalized;
}

/**
 * Export balanced double-entry journal entries into QuickBooks Desktop `.iif` tab-delimited format.
 * Uses LF-only line endings, strips tabs/newlines, neutralizes DDE payloads, and enforces
 * per-transaction `sum(TRNS + SPL) === 0n`.
 */
export function exportLedgerToQuickBooksIif(
  entries: readonly AccountingExportEntryLike[],
  options: QuickBooksIifExportOptions = {}
): string {
  const trnsType = sanitizeIifField(options.trnsType ?? "GENERAL JOURNAL");
  const defaultName = sanitizeIifField(options.defaultName ?? "");
  const defaultCurrency = (options.defaultCurrency ?? "USD").trim().toUpperCase();

  const out: string[] = [
    "!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO",
    "!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO",
    "!ENDTRNS",
  ];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const lines = validateBalancedEntry(entry, i, defaultCurrency);
    const firstCurrency = lines[0]!.currency;
    for (const line of lines) {
      if (line.currency !== firstCurrency) {
        throw new CurrencyMismatchError(firstCurrency, line.currency);
      }
    }
    const exponent = getCurrencyExponent(firstCurrency);
    const dateUs = isoDateToUsMmDdYyyy(resolveEntryDateIso(entry));
    const docNum = sanitizeIifField(entry.reference ?? String(entry.seq ?? entry.id ?? i + 1));
    const memo = sanitizeIifField(entry.memo ?? entry.description ?? "");
    const partyName = sanitizeIifField(entry.name ?? defaultName);
    const baseId = sanitizeIifField(String(entry.seq ?? entry.id ?? i + 1));

    let signedCheck = 0n;
    for (let j = 0; j < lines.length; j += 1) {
      const line = lines[j]!;
      const signedMinor = line.side === "DEBIT" ? line.amountMinor : -line.amountMinor;
      signedCheck += signedMinor;
      const amountText = formatCsvNumericMinorCell(signedMinor, exponent);
      const account = sanitizeIifField(line.accountName || line.accountCode);
      const rowKind = j === 0 ? "TRNS" : "SPL";
      const rowId = j === 0 ? baseId : `${baseId}-${j}`;
      out.push(
        [rowKind, rowId, trnsType, dateUs, account, partyName, amountText, docNum, memo].join("\t")
      );
    }
    if (signedCheck !== 0n) {
      throw new LedgerImbalanceError(firstCurrency, signedCheck > 0n ? signedCheck : 0n, signedCheck < 0n ? -signedCheck : 0n);
    }
    out.push("ENDTRNS");
  }

  return `${out.join("\n")}\n`;
}

/**
 * Export balanced double-entry journal entries into Xero Manual Journal import CSV.
 * Uses strict RFC-4180 quoting, LF-only line endings, exact BigInt decimal formatting,
 * and DDE formula neutralization on all text columns.
 */
export function exportLedgerToXeroManualJournalCsv(
  entries: readonly AccountingExportEntryLike[],
  options: XeroManualJournalCsvOptions = {}
): string {
  const defaultTaxRate = options.defaultTaxRate ?? "Tax Exempt";
  const defaultCurrency = (options.defaultCurrency ?? "USD").trim().toUpperCase();
  const headers = [
    "*Narration",
    "*Date",
    "Description",
    "*AccountCode",
    "*TaxRate",
    "Amount",
    "Currency",
  ];

  const rows: Array<Array<string | ReturnType<typeof csvNumericCell>>> = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const lines = validateBalancedEntry(entry, i, defaultCurrency);
    const dateIso = resolveEntryDateIso(entry);
    const narration = entry.memo ?? entry.description ?? `Journal #${entry.seq ?? entry.id ?? i + 1}`;
    const descFallback = entry.description ?? entry.memo ?? "";

    for (const line of lines) {
      const exponent = getCurrencyExponent(line.currency);
      const signedMinor = line.side === "DEBIT" ? line.amountMinor : -line.amountMinor;
      rows.push([
        narration,
        dateIso,
        descFallback || line.accountName,
        line.accountCode,
        line.taxRate ?? defaultTaxRate,
        csvNumericCell(signedMinor, exponent),
        line.currency,
      ]);
    }
  }

  return serializeRfc4180Csv(headers, rows, {
    includeBom: options.includeBom ?? false,
    lineEnding: "\n",
    trailingNewline: true,
  });
}
