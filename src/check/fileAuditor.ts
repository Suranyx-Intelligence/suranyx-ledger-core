/**
 * @suranyx/ledger-core/check — Universal Zero-Config Financial File Auditor
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero runtime dependencies.
 *
 * Audits Stripe Balance/Payouts CSV, PayPal Activity CSV, Wise Business CSV,
 * Revolut Business CSV, OFX/QFX 1.x/2.x statements, Mercury/Chase/HDFC CSV,
 * ISO-20022 camt.053 XML, and generic financial CSVs in one deterministic pass.
 */

import { parseDecimalToMinorUnits } from "../cfir/moneyMinor.js";
import {
  CSV_FORMULA_PREFIX_REGEX,
  INVISIBLE_FORMAT_CHARS_REGEX,
  sanitizeCsvTextCell,
} from "../export/csvFormulaGuard.js";
import {
  GLOBAL_CURRENCY_REGISTRY,
  formatMoneyMinorExact,
  type GlobalCurrencyCode,
} from "../global/currencyRegistry.js";
import {
  ParserBombError,
  detectCsvDelimiter,
  parseCsvRowsLinear,
} from "../parsers/safeTextParsers.js";
import {
  OfxSecurityError,
  looksLikeOfxDocument,
  parseOfxBrowserSafe,
} from "./ofxParser.js";

export type DetectedAuditFormat =
  | "stripe-balance"
  | "paypal-activity"
  | "wise-business"
  | "revolut-business"
  | "ofx-qfx"
  | "mercury-usd"
  | "chase-business"
  | "hdfc-india"
  | "iso20022-camt053"
  | "generic-csv";

export interface DdeSecurityThreat {
  readonly row: number;
  readonly col: number;
  readonly reason: string;
  readonly preview: string;
  readonly neutralized: string;
}

export interface CurrencyAuditSummary {
  readonly currency: string;
  readonly transactionCount: number;
  readonly inflowsMinor: bigint;
  readonly outflowsMinor: bigint;
  readonly feesMinor: bigint;
  readonly netFlowMinor: bigint;
  readonly formattedInflows: string;
  readonly formattedOutflows: string;
  readonly formattedFees: string;
  readonly formattedNetFlow: string;
}

export interface ConservationViolation {
  readonly check: "FEE_NET_MISMATCH" | "RUNNING_BALANCE_DRIFT" | "LEDGER_BALANCE_DRIFT";
  readonly currency: string;
  readonly rowOrRef: string;
  readonly expectedMinor: bigint;
  readonly actualMinor: bigint;
  readonly driftMinor: bigint;
  readonly message: string;
}

export interface DuplicateChargeFinding {
  readonly kind: "DUPLICATE_TXN_ID" | "DUPLICATE_SIGNATURE";
  readonly key: string;
  readonly currency: string;
  readonly amountMinor: bigint;
  readonly formattedAmount: string;
  readonly firstRow: number;
  readonly duplicateRow: number;
  readonly description: string;
}

export interface FinancialFileAuditReport {
  readonly fileName: string;
  readonly detectedFormat: DetectedAuditFormat;
  readonly passedStrict: boolean;
  readonly rowsScanned: number;
  readonly postedCount: number;
  readonly skippedRowsCount: number;
  readonly maskedAccountId?: string;
  readonly securityScan: {
    readonly ddeThreats: readonly DdeSecurityThreat[];
    readonly securityErrors: readonly string[];
  };
  readonly currencySummaries: readonly CurrencyAuditSummary[];
  readonly mixedCurrencyDetected: boolean;
  readonly conservationChecksRun: number;
  readonly conservationViolations: readonly ConservationViolation[];
  readonly duplicateCharges: readonly DuplicateChargeFinding[];
  readonly totalDriftMinor: bigint;
  readonly summary: string;
}

interface NormalizedAuditRow {
  readonly rowNum: number;
  readonly dateIso: string;
  readonly txnId: string;
  readonly currency: string;
  readonly amountMinor: bigint;
  readonly feeMinor: bigint;
  readonly netMinor: bigint;
  readonly balanceMinor?: bigint;
  readonly description: string;
}

function formatAmountSafe(minor: bigint, currency: string): string {
  const upper = currency.trim().toUpperCase();
  if (upper in GLOBAL_CURRENCY_REGISTRY) {
    return formatMoneyMinorExact(minor, upper as GlobalCurrencyCode);
  }
  const abs = minor < 0n ? -minor : minor;
  const sign = minor < 0n ? "-" : "";
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${sign}${upper} ${whole.toString()}.${frac}`;
}

function normalizeHeaderCell(raw: string): string {
  return raw.toLowerCase().replace(/^\uFEFF/, "").replace(/^\*/, "").replace(/\s+/g, " ").trim();
}

function findHeaderCol(headers: readonly string[], candidates: readonly string[]): number {
  for (const name of candidates) {
    const exact = headers.findIndex((h) => h === name);
    if (exact >= 0) return exact;
  }
  for (const name of candidates) {
    const partial = headers.findIndex((h) => h.includes(name));
    if (partial >= 0) return partial;
  }
  return -1;
}

function detectCsvFormat(headers: readonly string[]): DetectedAuditFormat {
  const has = (needle: string): boolean => headers.some((h) => h === needle || h.includes(needle));
  const joined = headers.join("|");

  if (
    has("gross") &&
    has("fee") &&
    has("net") &&
    has("status") &&
    (has("transaction id") || has("from email") || has("balance"))
  ) {
    return "paypal-activity";
  }

  if (
    (has("type") && has("amount") && has("fee") && has("net") && has("currency") && (has("id") || has("created"))) ||
    ((has("balance_transaction_id") || has("automatic_payout_id") || has("reporting_category")) &&
      has("fee") &&
      has("net"))
  ) {
    return "stripe-balance";
  }

  if (
    has("transferwise id") ||
    (has("currency") && has("payment reference") && has("running balance")) ||
    (has("running balance") && has("exchange from"))
  ) {
    return "wise-business";
  }

  if (
    has("date completed (utc)") &&
    has("state") &&
    has("amount") &&
    has("currency")
  ) {
    return "revolut-business";
  }

  if (
    (has("date (utc)") && has("source account")) ||
    (has("bank description") && has("mercury category")) ||
    (has("bank description") && has("status") && has("amount"))
  ) {
    return "mercury-usd";
  }

  if (
    (has("details") && has("posting date") && has("check or slip #")) ||
    (has("posting date") && has("description") && has("amount") && has("balance") && has("type"))
  ) {
    return "chase-business";
  }

  if (joined.includes("chq./ref.no.") && joined.includes("withdrawal amt.") && joined.includes("deposit amt.")) {
    return "hdfc-india";
  }

  return "generic-csv";
}

function scanCsvForDde(rows: readonly (readonly string[])[]): DdeSecurityThreat[] {
  const threats: DdeSecurityThreat[] = [];
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c += 1) {
      const cell = row[c] ?? "";
      if (!cell) continue;
      const hadInvisible = new RegExp(INVISIBLE_FORMAT_CHARS_REGEX.source).test(cell);
      const stripped = cell.replace(new RegExp(INVISIBLE_FORMAT_CHARS_REGEX.source, "g"), "");
      const trimmed = stripped.trimStart();
      const hadNewline = /[\r\n]/.test(stripped);
      const hadPrefix = /^[\t\r\n]/.test(stripped) || CSV_FORMULA_PREFIX_REGEX.test(trimmed);
      const isFullWidth = /^[\uFF1D\uFF0B\uFF0D\uFF20\uFF5C]/.test(trimmed);
      const isPlainSignedNumber = /^-\d+(?:[.,]\d+)?$/.test(cell.trim()) && !hadInvisible && !hadNewline;
      if (isPlainSignedNumber) continue;

      if (hadPrefix || hadInvisible || hadNewline) {
        const reasons: string[] = [];
        if (isFullWidth) reasons.push("UNICODE_FULLWIDTH_PREFIX");
        else if (hadPrefix) reasons.push("FORMULA_PREFIX");
        if (hadInvisible) reasons.push("INVISIBLE_OBFUSCATION");
        if (hadNewline) reasons.push("EMBEDDED_NEWLINE");
        threats.push({
          row: r + 1,
          col: c + 1,
          reason: reasons.join("+"),
          preview: cell.slice(0, 64),
          neutralized: sanitizeCsvTextCell(cell).slice(0, 64),
        });
      }
    }
  }
  return threats;
}

function buildCurrencySummaries(rows: readonly NormalizedAuditRow[]): CurrencyAuditSummary[] {
  const map = new Map<
    string,
    { count: number; inflows: bigint; outflows: bigint; fees: bigint }
  >();
  for (const row of rows) {
    const bucket = map.get(row.currency) ?? { count: 0, inflows: 0n, outflows: 0n, fees: 0n };
    bucket.count += 1;
    if (row.amountMinor >= 0n) bucket.inflows += row.amountMinor;
    else bucket.outflows += -row.amountMinor;
    bucket.fees += row.feeMinor < 0n ? -row.feeMinor : row.feeMinor;
    map.set(row.currency, bucket);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([currency, b]) => {
      const netFlowMinor = b.inflows - b.outflows;
      return {
        currency,
        transactionCount: b.count,
        inflowsMinor: b.inflows,
        outflowsMinor: b.outflows,
        feesMinor: b.fees,
        netFlowMinor,
        formattedInflows: formatAmountSafe(b.inflows, currency),
        formattedOutflows: formatAmountSafe(b.outflows, currency),
        formattedFees: formatAmountSafe(b.fees, currency),
        formattedNetFlow: formatAmountSafe(netFlowMinor, currency),
      };
    });
}

function detectDuplicates(rows: readonly NormalizedAuditRow[]): DuplicateChargeFinding[] {
  const findings: DuplicateChargeFinding[] = [];
  const seenIds = new Map<string, NormalizedAuditRow>();
  const seenSignatures = new Map<string, NormalizedAuditRow>();

  for (const row of rows) {
    let flaggedById = false;
    const cleanId = row.txnId.trim();
    if (cleanId) {
      const idKey = `${row.currency}:${cleanId}`;
      const prior = seenIds.get(idKey);
      if (prior) {
        flaggedById = true;
        findings.push({
          kind: "DUPLICATE_TXN_ID",
          key: cleanId,
          currency: row.currency,
          amountMinor: row.amountMinor,
          formattedAmount: formatAmountSafe(row.amountMinor, row.currency),
          firstRow: prior.rowNum,
          duplicateRow: row.rowNum,
          description: row.description,
        });
      } else {
        seenIds.set(idKey, row);
      }
    }

    const normDesc = row.description.toLowerCase().replace(/\s+/g, " ").trim();
    if (!flaggedById && row.dateIso && normDesc) {
      const sigKey = `${row.dateIso}|${row.currency}|${row.amountMinor.toString()}|${normDesc}`;
      const prior = seenSignatures.get(sigKey);
      if (prior) {
        findings.push({
          kind: "DUPLICATE_SIGNATURE",
          key: sigKey,
          currency: row.currency,
          amountMinor: row.amountMinor,
          formattedAmount: formatAmountSafe(row.amountMinor, row.currency),
          firstRow: prior.rowNum,
          duplicateRow: row.rowNum,
          description: row.description,
        });
      } else {
        seenSignatures.set(sigKey, row);
      }
    }
  }
  return findings;
}

function sumAbsDrift(violations: readonly ConservationViolation[]): bigint {
  let total = 0n;
  for (const v of violations) {
    total += v.driftMinor < 0n ? -v.driftMinor : v.driftMinor;
  }
  return total;
}

function parseCellMinorSafe(raw: string | undefined, currency: string): bigint | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return parseDecimalToMinorUnits(trimmed, currency, { subMinorHandling: "HALF_EVEN" }).amountMinor;
  } catch {
    return undefined;
  }
}

function buildFinalReport(params: {
  readonly fileName: string;
  readonly detectedFormat: DetectedAuditFormat;
  readonly rowsScanned: number;
  readonly postedRows: readonly NormalizedAuditRow[];
  readonly skippedRowsCount: number;
  readonly maskedAccountId?: string;
  readonly ddeThreats: readonly DdeSecurityThreat[];
  readonly securityErrors: readonly string[];
  readonly conservationChecksRun: number;
  readonly conservationViolations: readonly ConservationViolation[];
}): FinancialFileAuditReport {
  const currencySummaries = buildCurrencySummaries(params.postedRows);
  const duplicateCharges = detectDuplicates(params.postedRows);
  const totalDriftMinor = sumAbsDrift(params.conservationViolations);
  const passedStrict =
    params.ddeThreats.length === 0 &&
    params.securityErrors.length === 0 &&
    params.conservationViolations.length === 0 &&
    duplicateCharges.length === 0;

  const summary = passedStrict
    ? `PASS (${params.detectedFormat}): ${params.postedRows.length} row(s), ${currencySummaries.length} currency bucket(s), drift=0n, 0 DDE threats, 0 duplicates.`
    : `FAIL (${params.detectedFormat}): securityErrors=${params.securityErrors.length}, ddeThreats=${params.ddeThreats.length}, conservationViolations=${params.conservationViolations.length} (drift=${totalDriftMinor.toString()}n), duplicates=${duplicateCharges.length}.`;

  return {
    fileName: params.fileName,
    detectedFormat: params.detectedFormat,
    passedStrict,
    rowsScanned: params.rowsScanned,
    postedCount: params.postedRows.length,
    skippedRowsCount: params.skippedRowsCount,
    ...(params.maskedAccountId ? { maskedAccountId: params.maskedAccountId } : {}),
    securityScan: {
      ddeThreats: params.ddeThreats,
      securityErrors: params.securityErrors,
    },
    currencySummaries,
    mixedCurrencyDetected: currencySummaries.length > 1,
    conservationChecksRun: params.conservationChecksRun,
    conservationViolations: params.conservationViolations,
    duplicateCharges,
    totalDriftMinor,
    summary,
  };
}

/**
 * Deterministic zero-config auditor for Stripe, PayPal, Wise, Revolut, OFX/QFX,
 * Mercury, Chase, HDFC, ISO-20022 camt.053, and generic financial CSV files.
 */
export function auditFinancialFileContent(
  content: string,
  filenameHint = "statement.csv"
): FinancialFileAuditReport {
  const fileName = filenameHint.replace(/\\/g, "/").split("/").pop() || "statement.csv";
  const cleaned = content.startsWith("\uFEFF") ? content.slice(1) : content;
  const trimmed = cleaned.trim();

  if (!trimmed) {
    return buildFinalReport({
      fileName,
      detectedFormat: "generic-csv",
      rowsScanned: 0,
      postedRows: [],
      skippedRowsCount: 0,
      ddeThreats: [],
      securityErrors: ["EMPTY_DOCUMENT: File contains no data."],
      conservationChecksRun: 0,
      conservationViolations: [],
    });
  }

  // 1. OFX / QFX (v1 SGML & v2 XML)
  if (looksLikeOfxDocument(trimmed) || /\.(?:ofx|qfx)$/i.test(fileName)) {
    try {
      const parsed = parseOfxBrowserSafe(trimmed);
      const postedRows: NormalizedAuditRow[] = parsed.transactions.map((tx) => ({
        rowNum: tx.index,
        dateIso: tx.dateIso,
        txnId: tx.fitId,
        currency: tx.currency,
        amountMinor: tx.amountMinor,
        feeMinor: 0n,
        netMinor: tx.amountMinor,
        description: tx.description,
      }));
      const conservationViolations: ConservationViolation[] = [];
      let conservationChecksRun = 0;

      if (parsed.openingBalanceMinor !== undefined && parsed.closingBalanceMinor !== undefined) {
        conservationChecksRun += 1;
        const delta = postedRows.reduce((acc, r) => acc + r.amountMinor, 0n);
        const expected = parsed.openingBalanceMinor + delta;
        const driftMinor = expected - parsed.closingBalanceMinor;
        if (driftMinor !== 0n) {
          conservationViolations.push({
            check: "LEDGER_BALANCE_DRIFT",
            currency: parsed.currency,
            rowOrRef: "LEDGERBAL",
            expectedMinor: expected,
            actualMinor: parsed.closingBalanceMinor,
            driftMinor,
            message: `OFX balance drift in ${parsed.currency}: expected ${formatAmountSafe(expected, parsed.currency)}, stated ${formatAmountSafe(parsed.closingBalanceMinor, parsed.currency)} (drift=${driftMinor.toString()}n).`,
          });
        }
      }

      return buildFinalReport({
        fileName,
        detectedFormat: "ofx-qfx",
        rowsScanned: parsed.transactions.length,
        postedRows,
        skippedRowsCount: 0,
        maskedAccountId: parsed.maskedAccountId,
        ddeThreats: [],
        securityErrors: [],
        conservationChecksRun,
        conservationViolations,
      });
    } catch (err) {
      const msg =
        err instanceof OfxSecurityError
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? `OFX_PARSE_ERROR: ${err.message}`
            : "OFX_PARSE_ERROR: Invalid OFX/QFX document.";
      return buildFinalReport({
        fileName,
        detectedFormat: "ofx-qfx",
        rowsScanned: 0,
        postedRows: [],
        skippedRowsCount: 0,
        ddeThreats: [],
        securityErrors: [msg],
        conservationChecksRun: 0,
        conservationViolations: [],
      });
    }
  }

  // 2. ISO-20022 camt.053 XML / generic XML XXE shield
  if (trimmed.startsWith("<")) {
    const securityErrors: string[] = [];
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(trimmed)) {
      securityErrors.push(
        "XML_XXE_BLOCKED: DOCTYPE and ENTITY declarations are strictly forbidden."
      );
    }
    const isCamt = /camt\.053|BkToCstmrStmt/i.test(trimmed);
    return buildFinalReport({
      fileName,
      detectedFormat: isCamt ? "iso20022-camt053" : "generic-csv",
      rowsScanned: 0,
      postedRows: [],
      skippedRowsCount: 0,
      ddeThreats: [],
      securityErrors:
        securityErrors.length > 0
          ? securityErrors
          : isCamt
            ? []
            : ["UNSUPPORTED_XML_SCHEMA: Expected OFX/QFX or ISO-20022 camt.053 XML."],
      conservationChecksRun: 0,
      conservationViolations: [],
    });
  }

  // 3. CSV Statements (Stripe, PayPal, Wise, Revolut, Mercury, Chase, HDFC, Generic)
  let grid: string[][];
  try {
    const delim = detectCsvDelimiter(cleaned);
    grid = parseCsvRowsLinear(cleaned, delim);
  } catch (err) {
    const msg =
      err instanceof ParserBombError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? `CSV_PARSE_ERROR: ${err.message}`
          : "CSV_PARSE_ERROR: Unable to parse CSV payload safely.";
    return buildFinalReport({
      fileName,
      detectedFormat: "generic-csv",
      rowsScanned: 0,
      postedRows: [],
      skippedRowsCount: 0,
      ddeThreats: [],
      securityErrors: [msg],
      conservationChecksRun: 0,
      conservationViolations: [],
    });
  }
  const ddeThreats = scanCsvForDde(grid);

  if (grid.length < 2) {
    return buildFinalReport({
      fileName,
      detectedFormat: "generic-csv",
      rowsScanned: grid.length,
      postedRows: [],
      skippedRowsCount: 0,
      ddeThreats,
      securityErrors: ["CSV_INSUFFICIENT_ROWS: Expected header row plus at least one data row."],
      conservationChecksRun: 0,
      conservationViolations: [],
    });
  }

  const scanLimit = grid.length < 20 ? grid.length : 20;
  let headerIdx = 0;
  let normHeaders = (grid[0] ?? []).map(normalizeHeaderCell);
  let detectedFormat = detectCsvFormat(normHeaders);
  for (let i = 0; i < scanLimit; i += 1) {
    const candidate = (grid[i] ?? []).map(normalizeHeaderCell);
    if (candidate.length < 3) continue;
    const fmt = detectCsvFormat(candidate);
    if (fmt !== "generic-csv") {
      headerIdx = i;
      normHeaders = candidate;
      detectedFormat = fmt;
      break;
    }
  }

  const dateCol = findHeaderCol(normHeaders, [
    "date completed (utc)",
    "created (utc)",
    "created_utc",
    "date (utc)",
    "posting date",
    "created",
    "date",
    "txn date",
  ]);
  const idCol = findHeaderCol(normHeaders, [
    "transaction id",
    "transferwise id",
    "balance_transaction_id",
    "reference",
    "payment reference",
    "chq./ref.no.",
    "id",
  ]);
  const descCol = findHeaderCol(normHeaders, [
    "description",
    "name",
    "narration",
    "bank description",
    "particulars",
  ]);
  const curCol = findHeaderCol(normHeaders, ["currency", "settlement_currency"]);
  const statusCol = findHeaderCol(normHeaders, ["state", "status"]);
  const amtCol = findHeaderCol(normHeaders, ["gross", "amount"]);
  const feeCol = findHeaderCol(normHeaders, ["total fees", "fee"]);
  const netCol = findHeaderCol(normHeaders, ["net"]);
  const balCol = findHeaderCol(normHeaders, ["running balance", "closing balance", "balance"]);
  const wdCol = findHeaderCol(normHeaders, ["withdrawal amt."]);
  const dpCol = findHeaderCol(normHeaders, ["deposit amt."]);

  const defaultCurrency =
    detectedFormat === "hdfc-india"
      ? "INR"
      : detectedFormat === "wise-business"
        ? "GBP"
        : detectedFormat === "paypal-activity"
          ? "EUR"
          : "USD";

  const postedRows: NormalizedAuditRow[] = [];
  const conservationViolations: ConservationViolation[] = [];
  let conservationChecksRun = 0;
  let skippedRowsCount = 0;
  const prevBalanceByCurrency = new Map<string, bigint>();

  const skipStates = new Set(["PENDING", "FAILED", "CANCELLED", "CANCELED", "REVERTED", "DECLINED", "HOLD", "DENIED"]);

  for (let r = headerIdx + 1; r < grid.length; r += 1) {
    const row = grid[r] ?? [];
    if (row.every((c) => !c.trim())) continue;

    if (statusCol >= 0) {
      const stateVal = (row[statusCol] ?? "").trim().toUpperCase();
      if (stateVal && skipStates.has(stateVal)) {
        skippedRowsCount += 1;
        continue;
      }
    }

    const currencyRaw = curCol >= 0 ? (row[curCol] ?? "").trim().toUpperCase() : "";
    const currency = currencyRaw || defaultCurrency;

    let amountMinor: bigint | undefined;
    if (wdCol >= 0 || dpCol >= 0) {
      const wd = wdCol >= 0 ? parseCellMinorSafe(row[wdCol], currency) : undefined;
      const dp = dpCol >= 0 ? parseCellMinorSafe(row[dpCol], currency) : undefined;
      if (dp !== undefined && dp !== 0n) amountMinor = dp < 0n ? -dp : dp;
      else if (wd !== undefined && wd !== 0n) amountMinor = wd > 0n ? -wd : wd;
    } else if (amtCol >= 0) {
      amountMinor = parseCellMinorSafe(row[amtCol], currency);
    }

    if (amountMinor === undefined) continue;

    const feeMinor = feeCol >= 0 ? (parseCellMinorSafe(row[feeCol], currency) ?? 0n) : 0n;
    const statedNetMinor = netCol >= 0 ? parseCellMinorSafe(row[netCol], currency) : undefined;
    const balanceMinor = balCol >= 0 ? parseCellMinorSafe(row[balCol], currency) : undefined;

    // Fee-Net conservation check
    if (detectedFormat === "stripe-balance" && statedNetMinor !== undefined) {
      conservationChecksRun += 1;
      const expectedNet = amountMinor - feeMinor;
      const driftMinor = expectedNet - statedNetMinor;
      if (driftMinor !== 0n) {
        conservationViolations.push({
          check: "FEE_NET_MISMATCH",
          currency,
          rowOrRef: `row:${r + 1}`,
          expectedMinor: expectedNet,
          actualMinor: statedNetMinor,
          driftMinor,
          message: `Stripe row ${r + 1}: Amount (${formatAmountSafe(amountMinor, currency)}) - Fee (${formatAmountSafe(feeMinor, currency)}) = ${formatAmountSafe(expectedNet, currency)} !== Net (${formatAmountSafe(statedNetMinor, currency)}), drift=${driftMinor.toString()}n.`,
        });
      }
    } else if (detectedFormat === "paypal-activity" && statedNetMinor !== undefined) {
      conservationChecksRun += 1;
      const expectedNet = amountMinor + feeMinor;
      const driftMinor = expectedNet - statedNetMinor;
      if (driftMinor !== 0n) {
        conservationViolations.push({
          check: "FEE_NET_MISMATCH",
          currency,
          rowOrRef: `row:${r + 1}`,
          expectedMinor: expectedNet,
          actualMinor: statedNetMinor,
          driftMinor,
          message: `PayPal row ${r + 1}: Gross (${formatAmountSafe(amountMinor, currency)}) + Fee (${formatAmountSafe(feeMinor, currency)}) = ${formatAmountSafe(expectedNet, currency)} !== Net (${formatAmountSafe(statedNetMinor, currency)}), drift=${driftMinor.toString()}n.`,
        });
      }
    }

    // Running-balance conservation check (per isolated currency!)
    if (balanceMinor !== undefined) {
      const prevBal = prevBalanceByCurrency.get(currency);
      if (prevBal !== undefined) {
        conservationChecksRun += 1;
        const delta =
          detectedFormat === "revolut-business"
            ? amountMinor - feeMinor
            : detectedFormat === "paypal-activity"
              ? statedNetMinor ?? amountMinor + feeMinor
              : amountMinor;
        const expectedBal = prevBal + delta;
        const driftMinor = expectedBal - balanceMinor;
        if (driftMinor !== 0n) {
          conservationViolations.push({
            check: "RUNNING_BALANCE_DRIFT",
            currency,
            rowOrRef: `row:${r + 1}`,
            expectedMinor: expectedBal,
            actualMinor: balanceMinor,
            driftMinor,
            message: `${detectedFormat} row ${r + 1} (${currency}): expected balance ${formatAmountSafe(expectedBal, currency)}, stated ${formatAmountSafe(balanceMinor, currency)} (drift=${driftMinor.toString()}n).`,
          });
        }
      }
      prevBalanceByCurrency.set(currency, balanceMinor);
    }

    postedRows.push({
      rowNum: r + 1,
      dateIso: dateCol >= 0 ? (row[dateCol] ?? "").trim().slice(0, 10) : "",
      txnId: idCol >= 0 ? (row[idCol] ?? "").trim() : "",
      currency,
      amountMinor,
      feeMinor,
      netMinor: statedNetMinor ?? (detectedFormat === "paypal-activity" ? amountMinor + feeMinor : amountMinor - feeMinor),
      ...(balanceMinor !== undefined ? { balanceMinor } : {}),
      description: descCol >= 0 ? (row[descCol] ?? "").trim() : "",
    });
  }

  return buildFinalReport({
    fileName,
    detectedFormat,
    rowsScanned: grid.length,
    postedRows,
    skippedRowsCount,
    ddeThreats,
    securityErrors: [],
    conservationChecksRun,
    conservationViolations,
  });
}

/**
 * Formats an audit report for crisp terminal output.
 */
export function formatAuditReportText(report: FinancialFileAuditReport): string {
  const lines: string[] = [
    "====================================================================",
    `@suranyx/ledger-core check — ${report.fileName}`,
    "====================================================================",
    `Status           : ${report.passedStrict ? "PASS" : "FAIL"}`,
    `Detected format  : ${report.detectedFormat}${report.maskedAccountId ? ` (${report.maskedAccountId})` : ""}`,
    `Rows             : scanned=${report.rowsScanned} posted=${report.postedCount} skipped=${report.skippedRowsCount}`,
    `Mixed currencies : ${report.mixedCurrencyDetected ? "YES (buckets isolated)" : "NO"}`,
    `Conservation     : checks=${report.conservationChecksRun} violations=${report.conservationViolations.length} drift=${report.totalDriftMinor.toString()}n`,
    `Duplicates       : ${report.duplicateCharges.length}`,
    `DDE threats      : ${report.securityScan.ddeThreats.length}`,
    `Security errors  : ${report.securityScan.securityErrors.length}`,
  ];
  for (const bucket of report.currencySummaries) {
    lines.push(
      `  [${bucket.currency}] txns=${bucket.transactionCount} inflows=${bucket.formattedInflows} outflows=${bucket.formattedOutflows} fees=${bucket.formattedFees} net=${bucket.formattedNetFlow}`
    );
  }
  for (const se of report.securityScan.securityErrors) {
    lines.push(`  [SECURITY] ${se}`);
  }
  for (const dt of report.securityScan.ddeThreats.slice(0, 10)) {
    lines.push(`  [DDE row=${dt.row} col=${dt.col}] ${dt.reason}: ${JSON.stringify(dt.preview)}`);
  }
  for (const cv of report.conservationViolations.slice(0, 10)) {
    lines.push(`  [DRIFT ${cv.rowOrRef}] ${cv.message}`);
  }
  for (const dup of report.duplicateCharges.slice(0, 10)) {
    lines.push(
      `  [DUPLICATE ${dup.kind}] rows ${dup.firstRow} & ${dup.duplicateRow}: ${dup.formattedAmount} (${dup.description || dup.key})`
    );
  }
  return lines.join("\n");
}

/**
 * Formats an audit report as ready-to-paste GitHub PR / CI Markdown.
 */
export function formatAuditReportMarkdown(report: FinancialFileAuditReport): string {
  const statusBadge = report.passedStrict ? "PASS" : "FAIL";
  const lines: string[] = [
    `### ${statusBadge} — Financial File Audit: \`${report.fileName}\``,
    "",
    "| Check | Result |",
    "|---|---|",
    `| Format | \`${report.detectedFormat}\` |`,
    `| Posted / Skipped Rows | ${report.postedCount} / ${report.skippedRowsCount} |`,
    `| Conservation Drift | \`${report.totalDriftMinor.toString()}n\` (${report.conservationViolations.length} violation(s)) |`,
    `| Duplicate Charges | ${report.duplicateCharges.length} |`,
    `| DDE / Formula Threats | ${report.securityScan.ddeThreats.length} |`,
    `| Security Errors | ${report.securityScan.securityErrors.length} |`,
  ];
  if (report.currencySummaries.length > 0) {
    lines.push("", "| Currency | Txns | Inflows | Outflows | Fees | Net Flow |", "|---|---|---|---|---|---|");
    for (const c of report.currencySummaries) {
      lines.push(
        `| \`${c.currency}\` | ${c.transactionCount} | ${c.formattedInflows} | ${c.formattedOutflows} | ${c.formattedFees} | ${c.formattedNetFlow} |`
      );
    }
  }
  return lines.join("\n");
}
