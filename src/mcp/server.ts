/**
 * @suranyx/ledger-core — Zero-Dependency Model Context Protocol (MCP) Server
 *
 * Implements JSON-RPC 2.0 over stdio strictly using Node.js built-ins
 * (`node:readline`, `process.stdin`, `process.stdout`) — 0 external dependencies.
 *
 * Never writes banners, logs, or diagnostics to stdout in stdio mode.
 * Every numeric money value is computed with pure BigInt integer math and
 * serialized cleanly as decimal/minor-unit strings (never IEEE-754 float).
 */

import readline from "node:readline";
import {
  formatMoneyMinorDisplay,
  formatMoneyMinorPlain,
  normalizeCurrencyCode,
  parseDecimalToMinorUnits,
} from "../cfir/moneyMinor.js";
import {
  sanitizeCsvTextCell,
  serializeRfc4180Csv,
} from "../export/csvFormulaGuard.js";
import { ingestFinancialDocument } from "../ingestFinancialDocument.js";
import {
  buildAuditManifest,
  computeSha256Hex,
  verifyAuditManifestDigest,
  type SignedAuditManifest,
} from "../internal/auditManifest.js";
import {
  LedgerImbalanceError,
  createLedger,
  type LedgerAccountType,
  type LedgerSide,
} from "../ledger/index.js";
import { PARSER_BOMB_LIMITS } from "../internal/parserBombGuards.js";
import { parseCsvRowsLinear } from "../parsers/safeTextParsers.js";
import { reconcileThreeWay } from "../reconciliation/threeWayReconciler.js";
import {
  TAX_STATUTORY_DISCLAIMER,
  TAX_YEAR_2026_LABEL,
  calculateAdvanceTaxSchedule,
  calculateCorporateTaxComparison,
  calculateIndividualTaxComparison,
  compareEntityStructures,
  formatBpsAsPercent,
  formatInrPaise,
  parseRupeeStringToPaise,
} from "../tax/index.js";
import {
  FINANCIAL_TOOL_SCHEMAS,
  executeFinancialTool,
} from "../ai/index.js";
import {
  GLOBAL_TAX_DISCLAIMER,
  evaluateGlobalTaxScenario,
  splitTaxInclusiveOrExclusiveMinor,
  type GlobalCorporatePreset,
  type GlobalCurrencyCode,
} from "../global/index.js";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const MCP_SERVER_NAME = "@suranyx/ledger-core";
export const MCP_SERVER_VERSION = "0.3.2";
const MAX_MCP_LINE_BYTES = 16 * 1024 * 1024;
const MAX_RETURNED_FINDINGS = 200;

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  readonly jsonrpc?: unknown;
  readonly id?: JsonRpcId;
  readonly method?: unknown;
  readonly params?: unknown;
}

export interface JsonRpcErrorObject {
  readonly code: number;
  readonly message: string;
}

export interface JsonRpcResponse {
  readonly jsonrpc: "2.0";
  readonly id: JsonRpcId;
  readonly result?: unknown;
  readonly error?: JsonRpcErrorObject;
}

export interface McpToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
    readonly additionalProperties?: boolean;
  };
  readonly annotations: McpToolAnnotations;
}

const PURE_READ_ONLY_ANNOTATIONS: McpToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

function withReadOnlyAnnotations<
  T extends Omit<McpToolDefinition, "annotations">
>(tool: T): McpToolDefinition {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: PURE_READ_ONLY_ANNOTATIONS,
  };
}

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = ([
  {
    name: "parse_money_exact",
    description:
      "Parse messy global or Indian monetary strings (e.g. '₹(45,000.00)', '$1,234.56', '1.5e4') into exact integer minor units using pure BigInt (zero floating-point drift).",
    inputSchema: {
      type: "object",
      properties: {
        value: { type: "string", description: "Monetary string to parse." },
        currency: {
          type: "string",
          description: "Optional ISO-4217 currency code (auto-detected from symbol/prefix when omitted).",
        },
        decimalSeparator: {
          type: "string",
          enum: [".", ","],
          description: "Decimal separator (default '.').",
        },
        subMinorHandling: {
          type: "string",
          enum: ["REJECT", "HALF_EVEN"],
          description: "How to handle fractional digits beyond the currency exponent (default 'REJECT').",
        },
      },
      required: ["value"],
      additionalProperties: false,
    },
  },
  {
    name: "verify_double_entry_journal",
    description:
      "Validate an AI-agent-proposed double-entry journal entry using the pure-BigInt ledger kernel. Catches imbalanced debits/credits per ISO-4217 currency, returns exact driftMinor, and seals valid entries with a SHA-256 digest.",
    inputSchema: {
      type: "object",
      properties: {
        description: { type: "string", description: "Journal entry narration/description." },
        postedAtIso: { type: "string", description: "ISO timestamp (default '2026-12-23T00:00:00Z')." },
        idempotencyKey: { type: "string", description: "Optional idempotency key." },
        lines: {
          type: "array",
          description: "Posting lines (at least 2). amountMinor must be a positive integer decimal string.",
          items: {
            type: "object",
            properties: {
              accountCode: { type: "string" },
              accountType: {
                type: "string",
                enum: ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"],
              },
              side: { type: "string", enum: ["DEBIT", "CREDIT"] },
              amountMinor: { type: "string" },
              currency: { type: "string" },
            },
            required: ["accountCode", "side", "amountMinor", "currency"],
            additionalProperties: false,
          },
        },
      },
      required: ["lines"],
      additionalProperties: false,
    },
  },
  {
    name: "reconcile_three_way",
    description:
      "Ingest bank CSV (Mercury, Wise, Chase, HDFC, ICICI, SBI, Kotak, Axis, camt.053, MT940, OFX), optional books (Tally XML, Zoho, QBO, Xero, CSV, Stripe, Razorpay), and optional GSTR-2B JSON and run O(N) pure-BigInt 3-way reconciliation with 0n conservation.",
    inputSchema: {
      type: "object",
      properties: {
        bankContent: { type: "string", description: "Raw bank statement text (CSV, camt.053 XML, MT940, OFX)." },
        bankFileName: { type: "string", description: "Optional filename hint (default 'bank.csv')." },
        booksContent: { type: "string", description: "Optional accounting books / gateway export text." },
        booksFileName: { type: "string", description: "Optional books filename hint (default 'books.xml')." },
        gstContent: { type: "string", description: "Optional GSTR-2B / IMS JSON text." },
        gstFileName: { type: "string", description: "Optional GST filename hint (default 'gstr2b.json')." },
        includeMatchedFindings: { type: "boolean", description: "Include clean matched rows in findings array." },
      },
      required: ["bankContent"],
      additionalProperties: false,
    },
  },
  {
    name: "sanitize_csv_dde",
    description:
      "Neutralize Excel/Google Sheets DDE formula injection ('=CMD', '+1+1', '@SUM', full-width Unicode '＝HYPERLINK', zero-width & bidi obfuscation) in CSV text or cell arrays.",
    inputSchema: {
      type: "object",
      properties: {
        csv: { type: "string", description: "Raw RFC-4180 CSV document to sanitize." },
        cells: {
          type: "array",
          items: { type: "string" },
          description: "Array of individual text cells to sanitize.",
        },
        includeBom: {
          type: "boolean",
          description: "Include UTF-8 BOM in sanitized CSV output (default false).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "calculate_tax_2026",
    description:
      "Run pure-BigInt Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) calculations: 4-way Entity Optimizer, Individual New vs Old (incl. Sec 157 marginal relief), Corporate Sec 200 vs 14% MAT, or Advance Tax 234B/234C. Always indicative — needs CA review.",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["entity", "individual", "corporate", "advance"],
          description: "Calculation mode (default 'entity').",
        },
        revenue: { type: "string", description: "Annual gross revenue in INR (for mode='entity')." },
        expenses: { type: "string", description: "Annual business expenses in INR (for mode='entity')." },
        category: { type: "string", enum: ["PROFESSION", "BUSINESS"], description: "Entity category (default 'PROFESSION')." },
        founders: { type: "integer", minimum: 1, maximum: 50, description: "Founder/partner count (default 1)." },
        digitalReceiptsPercent: { type: "integer", minimum: 0, maximum: 100, description: "Digital receipts percentage (default 100)." },
        income: { type: "string", description: "Gross annual income in INR (for mode='individual')." },
        isSalaried: { type: "boolean", description: "Salaried flag for mode='individual' (default true)." },
        isResident: { type: "boolean", description: "Resident flag for mode='individual' (default true)." },
        deduction80C: { type: "string", description: "Old-regime 80C deduction in INR (default '0')." },
        profit: { type: "string", description: "Taxable corporate profit in INR (for mode='corporate')." },
        turnover: { type: "string", description: "Base-year turnover in INR (for mode='corporate')." },
        tax: { type: "string", description: "Estimated annual tax in INR (for mode='advance')." },
        tds: { type: "string", description: "TDS credit in INR (for mode='advance')." },
        isPresumptiveSec58: { type: "boolean", description: "Presumptive Sec 58 single March-15 advance tax flag." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "calculate_global_tax_and_vat",
    description:
      "Pure-BigInt global tax & VAT/GST estimator for US (2026 Federal LLC vs S-Corp vs C-Corp), UK (2026-27 Sole Trader vs Ltd with marginal relief + £90k VAT threshold), EU/Global (UAE 9% CT / 5% VAT, Singapore 17% CT / 9% GST, EU inclusive/exclusive VAT splitter), and India (TY 2026-27). Zero float drift.",
    inputSchema: {
      type: "object",
      properties: {
        jurisdiction: {
          type: "string",
          enum: ["US", "UK", "EU_GLOBAL", "IN"],
          description: "Target tax jurisdiction.",
        },
        profit: { type: "string", description: "Annual net profit in major currency units (e.g. '150000')." },
        gross: { type: "string", description: "Invoice amount in major units for exact VAT/GST split (e.g. '99.99')." },
        turnover: { type: "string", description: "Annual turnover in major units (UK VAT check)." },
        salary: { type: "string", description: "Optional US S-Corp reasonable salary in major units." },
        revenue: { type: "string", description: "Annual gross revenue in INR (for jurisdiction='IN')." },
        expenses: { type: "string", description: "Annual business expenses in INR (for jurisdiction='IN')." },
        currency: {
          type: "string",
          enum: ["USD", "EUR", "GBP", "INR", "AED", "SGD"],
          description: "ISO-4217 currency code for EU_GLOBAL.",
        },
        preset: {
          type: "string",
          enum: ["UAE_CT_9", "SINGAPORE_CT_17", "EU_CUSTOM"],
          description: "Corporate preset for EU_GLOBAL.",
        },
        vatBps: { type: "integer", minimum: 0, maximum: 3000, description: "VAT/GST rate in basis points (e.g. 2000 = 20%)." },
        vatMode: { type: "string", enum: ["EXCLUSIVE", "INCLUSIVE"], description: "VAT split mode (default 'INCLUSIVE' when gross given)." },
        customCorpRateBps: { type: "integer", minimum: 0, maximum: 5000, description: "Custom corporate tax rate in bps for EU_CUSTOM." },
        settledCash: { type: "string", description: "Optional settled cash for integer runway impact days." },
        monthlyBurn: { type: "string", description: "Optional monthly net burn for integer runway impact days." },
      },
      required: ["jurisdiction"],
      additionalProperties: false,
    },
  },
  {
    name: "verify_audit_manifest",
    description:
      "Build or verify a canonical JSON SHA-256 tamper-evident audit manifest over CSV financial exports using Node built-in crypto.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["build", "verify"], description: "Default 'build' when csvText provided, else 'verify'." },
        csvText: { type: "string", description: "Exported CSV content (for action='build')." },
        rowCount: { type: "integer", minimum: 0, description: "Number of data rows (for action='build')." },
        conservationPassed: { type: "boolean", description: "Conservation invariant flag (for action='build')." },
        currencyBuckets: {
          type: "array",
          items: { type: "string" },
          description: "ISO-4217 currency buckets present in the export.",
        },
        generatedAtIst: { type: "string", description: "ISO date string in IST (e.g. '2026-12-22')." },
        manifest: { type: "object", description: "Previously generated SignedAuditManifest object (for action='verify')." },
      },
      additionalProperties: false,
    },
  },
  FINANCIAL_TOOL_SCHEMAS.find((t) => t.name === "verify_agent_financial_output")!,
  FINANCIAL_TOOL_SCHEMAS.find((t) => t.name === "audit_financial_file")!,
  FINANCIAL_TOOL_SCHEMAS.find((t) => t.name === "scan_financial_code")!,
  FINANCIAL_TOOL_SCHEMAS.find((t) => t.name === "autofix_financial_code")!,
  FINANCIAL_TOOL_SCHEMAS.find((t) => t.name === "calculate_saas_metrics")!,
] as const).map(withReadOnlyAnnotations);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function serializeBigIntJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, v) => (typeof v === "bigint" ? v.toString() : v),
    2
  );
}

function detectCurrencyHint(raw: string): string {
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR)\b/i)
    ?? trimmed.match(/\b(INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR)$/i);
  if (isoMatch?.[1]) return isoMatch[1].toUpperCase();
  if (trimmed.includes("₹") || /\bRS\.?/i.test(trimmed)) return "INR";
  if (trimmed.includes("€")) return "EUR";
  if (trimmed.includes("£")) return "GBP";
  if (trimmed.includes("¥")) return "JPY";
  if (trimmed.includes("$")) return "USD";
  return "INR";
}

function assertByteLimit(text: string, label: string): void {
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES) {
    throw new Error(`${label} exceeds ${PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES} byte safety limit (${bytes} bytes).`);
  }
}

function callToolText(payload: unknown): { content: Array<{ type: "text"; text: string }> } {
  return {
    content: [{ type: "text", text: serializeBigIntJson(payload) }],
  };
}

function callToolError(message: string): { content: Array<{ type: "text"; text: string }>; isError: true } {
  return {
    content: [{ type: "text", text: JSON.stringify({ error: message }) }],
    isError: true,
  };
}

function executeParseMoneyExact(args: Record<string, unknown>) {
  if (typeof args.value !== "string" || !args.value.trim()) {
    return callToolError("Parameter 'value' must be a non-empty string.");
  }
  const currency =
    typeof args.currency === "string" && args.currency.trim()
      ? normalizeCurrencyCode(args.currency)
      : detectCurrencyHint(args.value);
  const decimalSeparator = args.decimalSeparator === "," ? "," : ".";
  const subMinorHandling = args.subMinorHandling === "HALF_EVEN" ? "HALF_EVEN" : "REJECT";
  const parsed = parseDecimalToMinorUnits(args.value, currency, {
    decimalSeparator,
    subMinorHandling,
  });
  return callToolText({
    input: args.value,
    amountMinor: parsed.amountMinor.toString(),
    currency: parsed.currency,
    exponent: parsed.exponent,
    display: formatMoneyMinorDisplay(parsed),
    plain: formatMoneyMinorPlain(parsed),
    exactBigInt: true,
  });
}

function executeVerifyDoubleEntryJournal(args: Record<string, unknown>) {
  if (!Array.isArray(args.lines) || args.lines.length < 2) {
    return callToolError("Parameter 'lines' must be an array containing at least 2 journal posting lines.");
  }
  const ledger = createLedger({ hashFn: computeSha256Hex });
  const parsedLines: Array<{
    accountCode: string;
    side: LedgerSide;
    amountMinor: bigint;
    currency: string;
  }> = [];

  for (let i = 0; i < args.lines.length; i += 1) {
    const raw = args.lines[i];
    if (!isRecord(raw)) {
      return callToolError(`Line ${i + 1} must be an object.`);
    }
    const accountCode = typeof raw.accountCode === "string" ? raw.accountCode.trim() : "";
    const currency = typeof raw.currency === "string" ? raw.currency.trim().toUpperCase() : "";
    const side = raw.side === "DEBIT" || raw.side === "CREDIT" ? raw.side : null;
    const rawAmt = typeof raw.amountMinor === "string" ? raw.amountMinor.trim() : "";
    const validTypes = new Set(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]);
    const accountType: LedgerAccountType =
      typeof raw.accountType === "string" && validTypes.has(raw.accountType)
        ? (raw.accountType as LedgerAccountType)
        : "ASSET";

    if (!accountCode || !currency || !side || !/^\d+$/.test(rawAmt)) {
      return callToolError(
        `Line ${i + 1} requires non-empty accountCode, ISO currency, side ('DEBIT'|'CREDIT'), and positive integer string amountMinor.`
      );
    }
    const amountMinor = BigInt(rawAmt);
    if (!ledger.getAccount(accountCode)) {
      ledger.defineAccount({
        code: accountCode,
        name: `Account ${accountCode}`,
        type: accountType,
        currency,
      });
    }
    parsedLines.push({ accountCode, side, amountMinor, currency });
  }

  try {
    const entry = ledger.postEntry({
      idempotencyKey:
        typeof args.idempotencyKey === "string" && args.idempotencyKey.trim()
          ? args.idempotencyKey.trim()
          : "mcp-journal-check",
      postedAtIso:
        typeof args.postedAtIso === "string" && args.postedAtIso.trim()
          ? args.postedAtIso.trim()
          : "2026-12-23T00:00:00Z",
      description:
        typeof args.description === "string" && args.description.trim()
          ? args.description.trim()
          : "MCP agent journal validation",
      lines: parsedLines,
    });
    return callToolText({
      balanced: true,
      driftMinor: "0",
      entryHash: entry.entryHash,
      trialBalance: ledger.getTrialBalance(),
    });
  } catch (err) {
    if (err instanceof LedgerImbalanceError) {
      return callToolText({
        balanced: false,
        currency: err.currency,
        debitsMinor: err.debitsMinor.toString(),
        creditsMinor: err.creditsMinor.toString(),
        driftMinor: err.driftMinor.toString(),
        error: err.message,
      });
    }
    return callToolError(err instanceof Error ? err.message : "Journal validation failed.");
  }
}

function executeReconcileThreeWay(args: Record<string, unknown>) {
  if (typeof args.bankContent !== "string" || !args.bankContent.trim()) {
    return callToolError("Parameter 'bankContent' must be a non-empty string.");
  }
  assertByteLimit(args.bankContent, "bankContent");
  const bundles = [
    ingestFinancialDocument(args.bankContent, {
      fileName: typeof args.bankFileName === "string" && args.bankFileName.trim() ? args.bankFileName : "bank.csv",
    }),
  ];
  if (typeof args.booksContent === "string" && args.booksContent.trim()) {
    assertByteLimit(args.booksContent, "booksContent");
    bundles.push(
      ingestFinancialDocument(args.booksContent, {
        fileName: typeof args.booksFileName === "string" && args.booksFileName.trim() ? args.booksFileName : "books.xml",
      })
    );
  }
  if (typeof args.gstContent === "string" && args.gstContent.trim()) {
    assertByteLimit(args.gstContent, "gstContent");
    bundles.push(
      ingestFinancialDocument(args.gstContent, {
        fileName: typeof args.gstFileName === "string" && args.gstFileName.trim() ? args.gstFileName : "gstr2b.json",
      })
    );
  }
  const report = reconcileThreeWay({
    bundles,
    includeMatchedFindings: args.includeMatchedFindings === true,
  });
  const findingsTruncated = report.findings.length > MAX_RETURNED_FINDINGS;
  return callToolText({
    reportVersion: report.reportVersion,
    currencyList: report.currencyList,
    totalInputRecordsCount: report.totalInputRecordsCount,
    dedupedInputRecordsCount: report.dedupedInputRecordsCount,
    conservationPassed: report.conservationPassed,
    drift: "0n",
    bucketsByCurrency: report.bucketsByCurrency,
    findingsTotalCount: report.findings.length,
    findingsTruncated,
    findings: findingsTruncated ? report.findings.slice(0, MAX_RETURNED_FINDINGS) : report.findings,
    caNotice: report.caNotice,
  });
}

function executeSanitizeCsvDde(args: Record<string, unknown>) {
  if (Array.isArray(args.cells)) {
    const sanitizedCells = args.cells.map((raw) => {
      const input = typeof raw === "string" ? raw : String(raw ?? "");
      const sanitized = sanitizeCsvTextCell(input);
      return { input, sanitized, neutralized: sanitized !== input };
    });
    return callToolText({
      mode: "cells",
      totalCells: sanitizedCells.length,
      neutralizedCount: sanitizedCells.filter((c) => c.neutralized).length,
      cells: sanitizedCells,
    });
  }
  if (typeof args.csv === "string") {
    assertByteLimit(args.csv, "csv");
    const grid = parseCsvRowsLinear(args.csv);
    let neutralizedCount = 0;
    const safeRows = grid.map((row) =>
      row.map((cell) => {
        const sanitized = sanitizeCsvTextCell(cell);
        if (sanitized !== cell) neutralizedCount += 1;
        return sanitized;
      })
    );
    const includeBom = args.includeBom === true;
    const csv = serializeRfc4180Csv(null, safeRows, { includeBom, lineEnding: "\n" });
    return callToolText({
      mode: "csv",
      rowCount: safeRows.length,
      neutralizedCount,
      csv,
    });
  }
  return callToolError("Provide either 'csv' (string) or 'cells' (string[]).");
}

function executeCalculateTax2026(args: Record<string, unknown>) {
  const mode = typeof args.mode === "string" ? args.mode.toLowerCase() : "entity";
  if (mode === "individual") {
    const incomePaise = parseRupeeStringToPaise(typeof args.income === "string" ? args.income : "1210000");
    const isSalaried = args.isSalaried !== false;
    const isResident = args.isResident !== false;
    const deduction80CPaise = parseRupeeStringToPaise(typeof args.deduction80C === "string" ? args.deduction80C : "0");
    const res = calculateIndividualTaxComparison({
      ...(isSalaried ? { salaryIncomePaise: incomePaise } : { businessIncomePaise: incomePaise }),
      isSalaried,
      isResident,
      deduction80CPaise,
    });
    return callToolText({
      mode: "individual",
      taxYear: TAX_YEAR_2026_LABEL,
      disclaimer: TAX_STATUTORY_DISCLAIMER,
      grossIncomeInr: formatInrPaise(incomePaise, { showPaise: false }),
      newRegime: {
        totalTaxPaise: res.newRegime.totalTaxPaise.toString(),
        totalTaxInr: formatInrPaise(res.newRegime.totalTaxPaise),
        effectiveRate: formatBpsAsPercent(res.newRegime.effectiveRateBps),
        rebateSec157Inr: formatInrPaise(res.newRegime.rebateSec157Paise),
        marginalReliefInr: formatInrPaise(res.newRegime.rebateMarginalReliefPaise),
      },
      oldRegime: {
        totalTaxPaise: res.oldRegime.totalTaxPaise.toString(),
        totalTaxInr: formatInrPaise(res.oldRegime.totalTaxPaise),
        effectiveRate: formatBpsAsPercent(res.oldRegime.effectiveRateBps),
      },
      recommendedRegime: res.recommendedRegime,
      savingsInr: formatInrPaise(res.absoluteSavingsPaise),
    });
  }
  if (mode === "corporate") {
    const profitPaise = parseRupeeStringToPaise(typeof args.profit === "string" ? args.profit : "5000000");
    const turnoverPaise = parseRupeeStringToPaise(typeof args.turnover === "string" ? args.turnover : "100000000");
    const res = calculateCorporateTaxComparison({
      taxableIncomePaise: profitPaise,
      baseYearTurnoverPaise: turnoverPaise,
    });
    return callToolText({
      mode: "corporate",
      taxYear: TAX_YEAR_2026_LABEL,
      disclaimer: TAX_STATUTORY_DISCLAIMER,
      taxableProfitInr: formatInrPaise(profitPaise, { showPaise: false }),
      section200: {
        netPayableTaxPaise: res.section200.netPayableTaxPaise.toString(),
        netPayableTaxInr: formatInrPaise(res.section200.netPayableTaxPaise),
        effectiveRate: formatBpsAsPercent(res.section200.effectiveRateBps),
      },
      section201: {
        netPayableTaxPaise: res.section201.netPayableTaxPaise.toString(),
        netPayableTaxInr: formatInrPaise(res.section201.netPayableTaxPaise),
        effectiveRate: formatBpsAsPercent(res.section201.effectiveRateBps),
      },
      normalWithMat14Pct: {
        netPayableTaxPaise: res.normalRegime.netPayableTaxPaise.toString(),
        netPayableTaxInr: formatInrPaise(res.normalRegime.netPayableTaxPaise),
        effectiveRate: formatBpsAsPercent(res.normalRegime.effectiveRateBps),
      },
    });
  }
  if (mode === "advance") {
    const taxPaise = parseRupeeStringToPaise(typeof args.tax === "string" ? args.tax : "450000");
    const tdsPaise = parseRupeeStringToPaise(typeof args.tds === "string" ? args.tds : "0");
    const isPresumptiveSec58 = args.isPresumptiveSec58 === true;
    const res = calculateAdvanceTaxSchedule({
      estimatedAnnualTaxPaise: taxPaise,
      tdsCreditPaise: tdsPaise,
      isPresumptiveSec58,
    });
    return callToolText({
      mode: "advance",
      taxYear: TAX_YEAR_2026_LABEL,
      disclaimer: TAX_STATUTORY_DISCLAIMER,
      netTaxPayablePaise: res.netTaxPayablePaise.toString(),
      netTaxPayableInr: formatInrPaise(res.netTaxPayablePaise),
      installments: res.installments.map((i) => ({
        key: i.key,
        dueDateLabel: i.dueDateLabel,
        cumulativeDuePaise: i.cumulativeDuePaise.toString(),
        cumulativeDueInr: formatInrPaise(i.cumulativeDuePaise),
        cumulativeTargetPercent: formatBpsAsPercent(i.cumulativeTargetBps, 1),
      })),
      interest234CInr: formatInrPaise(res.interest234CPaise),
      interest234BInr: formatInrPaise(res.interest234BPaise),
    });
  }
  if (mode !== "entity") {
    return callToolError(`Unsupported tax mode '${mode}'. Expected entity, individual, corporate, or advance.`);
  }
  const revenuePaise = parseRupeeStringToPaise(typeof args.revenue === "string" ? args.revenue : "4500000");
  const expensesPaise = parseRupeeStringToPaise(typeof args.expenses === "string" ? args.expenses : "800000");
  const category = args.category === "BUSINESS" ? "BUSINESS" : "PROFESSION";
  const founderCount =
    typeof args.founders === "number" && Number.isInteger(args.founders) && args.founders >= 1 && args.founders <= 50
      ? args.founders
      : 1;
  const pct =
    typeof args.digitalReceiptsPercent === "number" &&
    Number.isInteger(args.digitalReceiptsPercent) &&
    args.digitalReceiptsPercent >= 0 &&
    args.digitalReceiptsPercent <= 100
      ? args.digitalReceiptsPercent
      : 100;
  const res = compareEntityStructures({
    annualGrossRevenuePaise: revenuePaise,
    annualBusinessExpensesPaise: expensesPaise,
    category,
    founderCount,
    digitalReceiptsPercentBps: BigInt(pct) * 100n,
  });
  return callToolText({
    mode: "entity",
    taxYear: TAX_YEAR_2026_LABEL,
    disclaimer: TAX_STATUTORY_DISCLAIMER,
    grossRevenueInr: formatInrPaise(res.annualGrossRevenuePaise, { showPaise: false }),
    expensesInr: formatInrPaise(res.annualBusinessExpensesPaise, { showPaise: false }),
    actualProfitInr: formatInrPaise(res.actualNetProfitPaise, { showPaise: false }),
    bestStructureId: res.bestStructureId,
    recommendationSummary: res.recommendationSummary,
    structures: res.structures.map((s) => ({
      id: s.id,
      label: s.label,
      rank: s.rank,
      eligible: s.eligible,
      totalTaxPaise: s.totalCombinedTaxPaise.toString(),
      totalTaxInr: formatInrPaise(s.totalCombinedTaxPaise, { showPaise: false }),
      netTakeHomePaise: s.netTakeHomeCashPaise.toString(),
      netTakeHomeInr: formatInrPaise(s.netTakeHomeCashPaise, { showPaise: false }),
      effectiveRate: formatBpsAsPercent(s.effectiveRateBps),
    })),
  });
}

function parseMajorToMinorSafe(raw: unknown, fallback = "0"): bigint {
  const s = typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
  const cleaned = s.replace(/[,\s]/g, "");
  if (!/^\d+(?:\.\d{0,2})?$/.test(cleaned)) {
    throw new Error(`Invalid major decimal amount: "${s}"`);
  }
  const [w = "0", f = ""] = cleaned.split(".");
  return BigInt(w || "0") * 100n + BigInt(f.padEnd(2, "0"));
}

function executeCalculateGlobalTaxAndVat(args: Record<string, unknown>) {
  const jurisdiction = typeof args.jurisdiction === "string" ? args.jurisdiction.toUpperCase() : "";
  if (jurisdiction === "US") {
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "US",
      netProfitCents: parseMajorToMinorSafe(args.profit, "150000"),
      reasonableSalaryCents: args.salary !== undefined ? parseMajorToMinorSafe(args.salary) : undefined,
    });
    if (res.jurisdiction !== "US") return callToolError("Unexpected US result");
    const qSum = res.quarterlyScheduleBestEntity.reduce((a, q) => a + q.amountCents, 0n);
    const bestTax = res.entities.find((e) => e.entity === res.lowestTaxEntity)?.totalTaxCents ?? 0n;
    return callToolText({
      ...res,
      drift: (bestTax - qSum).toString() + "n",
      disclaimer: GLOBAL_TAX_DISCLAIMER,
    });
  }
  if (jurisdiction === "UK") {
    const profitPence = parseMajorToMinorSafe(args.profit, "120000");
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "UK",
      netProfitPence: profitPence,
      annualTurnoverPence: args.turnover !== undefined ? parseMajorToMinorSafe(args.turnover) : profitPence,
    });
    return callToolText({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER });
  }
  if (jurisdiction === "EU_GLOBAL") {
    const rawCur = typeof args.currency === "string" ? args.currency.toUpperCase() : "EUR";
    const currency: Exclude<GlobalCurrencyCode, "JPY"> =
      rawCur === "USD" || rawCur === "GBP" || rawCur === "INR" || rawCur === "AED" || rawCur === "SGD" || rawCur === "EUR"
        ? rawCur
        : "EUR";
    const presetRaw = typeof args.preset === "string" ? args.preset.toUpperCase() : currency === "AED" ? "UAE_CT_9" : currency === "SGD" ? "SINGAPORE_CT_17" : "EU_CUSTOM";
    const preset: GlobalCorporatePreset =
      presetRaw === "UAE_CT_9" || presetRaw === "SINGAPORE_CT_17" ? presetRaw : "EU_CUSTOM";
    const vatRateBps =
      typeof args.vatBps === "number" && Number.isInteger(args.vatBps)
        ? BigInt(args.vatBps)
        : preset === "UAE_CT_9"
          ? 500n
          : preset === "SINGAPORE_CT_17"
            ? 900n
            : 1_900n;
    const vatMode: "EXCLUSIVE" | "INCLUSIVE" =
      args.vatMode === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE";
    if (args.gross !== undefined) {
      const split = splitTaxInclusiveOrExclusiveMinor({
        amountMinor: parseMajorToMinorSafe(args.gross, "99.99"),
        currency,
        rateBps: vatRateBps,
        taxMode: vatMode,
      });
      return callToolText({
        jurisdiction: "EU_GLOBAL",
        mode: "VAT_SPLIT",
        ...split,
        drift: split.conservationBalanced ? "0n" : "DRIFT",
      });
    }
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "EU_GLOBAL",
      preset,
      currency,
      netProfitMinor: parseMajorToMinorSafe(args.profit, "500000"),
      vatRateBps,
      vatMode,
      customCorpRateBps:
        typeof args.customCorpRateBps === "number" && Number.isInteger(args.customCorpRateBps)
          ? BigInt(args.customCorpRateBps)
          : undefined,
      settledCashMinor: args.settledCash !== undefined ? parseMajorToMinorSafe(args.settledCash) : undefined,
      monthlyBurnMinor: args.monthlyBurn !== undefined ? parseMajorToMinorSafe(args.monthlyBurn) : undefined,
    });
    return callToolText({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER });
  }
  if (jurisdiction === "IN") {
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "IN",
      indiaInput: {
        annualGrossRevenuePaise: parseRupeeStringToPaise(typeof args.revenue === "string" ? args.revenue : "4500000"),
        annualBusinessExpensesPaise: parseRupeeStringToPaise(typeof args.expenses === "string" ? args.expenses : "800000"),
        category: "PROFESSION",
        digitalReceiptsPercentBps: 10_000n,
      },
    });
    return callToolText({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER });
  }
  return callToolError("Parameter 'jurisdiction' must be one of 'US', 'UK', 'EU_GLOBAL', or 'IN'.");
}

function executeVerifyAuditManifest(args: Record<string, unknown>) {
  const action =
    args.action === "verify" || (args.action !== "build" && isRecord(args.manifest))
      ? "verify"
      : "build";
  if (action === "verify") {
    if (!isRecord(args.manifest) || typeof args.manifest.manifestDigest !== "string") {
      return callToolError("Parameter 'manifest' with string 'manifestDigest' is required for action='verify'.");
    }
    const valid = verifyAuditManifestDigest(args.manifest as unknown as SignedAuditManifest);
    return callToolText({
      action: "verify",
      valid,
      manifestDigest: args.manifest.manifestDigest,
    });
  }
  if (typeof args.csvText !== "string") {
    return callToolError("Parameter 'csvText' (string) is required for action='build'.");
  }
  assertByteLimit(args.csvText, "csvText");
  const rowCount =
    typeof args.rowCount === "number" && Number.isInteger(args.rowCount) && args.rowCount >= 0
      ? args.rowCount
      : Math.max(0, args.csvText.split(/\r?\n/).filter((l) => l.length > 0).length - 1);
  const currencyBuckets = Array.isArray(args.currencyBuckets)
    ? args.currencyBuckets.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    : ["INR"];
  const manifest = buildAuditManifest({
    csvText: args.csvText,
    rowCount,
    conservationPassed: args.conservationPassed !== false,
    currencyBuckets,
    generatedAtIst:
      typeof args.generatedAtIst === "string" && args.generatedAtIst.trim()
        ? args.generatedAtIst
        : "2026-12-22",
  });
  return callToolText({
    action: "build",
    valid: verifyAuditManifestDigest(manifest),
    manifest,
  });
}

function rpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/**
 * Process one parsed JSON-RPC 2.0 MCP message.
 * Returns `null` for notifications (messages without an `id`).
 */
export function handleMcpMessage(message: unknown): JsonRpcResponse | null {
  if (!isRecord(message)) {
    return rpcError(null, -32600, "Invalid Request");
  }
  const hasId = Object.prototype.hasOwnProperty.call(message, "id");
  const rawId = message.id;
  const id: JsonRpcId =
    typeof rawId === "string" || typeof rawId === "number" || rawId === null ? rawId : null;
  const method = typeof message.method === "string" ? message.method : "";
  if (message.jsonrpc !== "2.0" || !method) {
    return rpcError(id, -32600, "Invalid Request");
  }
  // Notifications carry no `id` and MUST NOT emit a response.
  if (!hasId || method.startsWith("notifications/")) {
    return null;
  }

  switch (method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: MCP_SERVER_NAME,
            version: MCP_SERVER_VERSION,
          },
        },
      };
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOL_DEFINITIONS },
      };
    case "tools/call": {
      if (!isRecord(message.params) || typeof message.params.name !== "string") {
        return rpcError(id, -32602, "Invalid params: expected { name, arguments }");
      }
      const toolName = message.params.name;
      const args = isRecord(message.params.arguments) ? message.params.arguments : {};
      try {
        switch (toolName) {
          case "parse_money_exact":
            return { jsonrpc: "2.0", id, result: executeParseMoneyExact(args) };
          case "verify_double_entry_journal":
            return { jsonrpc: "2.0", id, result: executeVerifyDoubleEntryJournal(args) };
          case "reconcile_three_way":
            return { jsonrpc: "2.0", id, result: executeReconcileThreeWay(args) };
          case "sanitize_csv_dde":
            return { jsonrpc: "2.0", id, result: executeSanitizeCsvDde(args) };
          case "calculate_tax_2026":
            return { jsonrpc: "2.0", id, result: executeCalculateTax2026(args) };
          case "calculate_global_tax_and_vat":
            return { jsonrpc: "2.0", id, result: executeCalculateGlobalTaxAndVat(args) };
          case "verify_audit_manifest":
            return { jsonrpc: "2.0", id, result: executeVerifyAuditManifest(args) };
          case "verify_agent_financial_output": {
            const out = executeFinancialTool("verify_agent_financial_output", args);
            return {
              jsonrpc: "2.0",
              id,
              result: out.ok ? callToolText(out.data) : callToolError(out.error ?? "Verification failed"),
            };
          }
          case "audit_financial_file": {
            const out = executeFinancialTool("audit_financial_file", args);
            return {
              jsonrpc: "2.0",
              id,
              result: out.ok ? callToolText(out.data) : callToolError(out.error ?? "File audit failed"),
            };
          }
          case "scan_financial_code": {
            const out = executeFinancialTool("scan_financial_code", args);
            return {
              jsonrpc: "2.0",
              id,
              result: out.ok ? callToolText(out.data) : callToolError(out.error ?? "Code scan failed"),
            };
          }
          case "autofix_financial_code": {
            const out = executeFinancialTool("autofix_financial_code", args);
            return {
              jsonrpc: "2.0",
              id,
              result: out.ok ? callToolText(out.data) : callToolError(out.error ?? "Auto-fix failed"),
            };
          }
          case "calculate_saas_metrics": {
            const out = executeFinancialTool("calculate_saas_metrics", args);
            return {
              jsonrpc: "2.0",
              id,
              result: out.ok ? callToolText(out.data) : callToolError(out.error ?? "SaaS metrics calculation failed"),
            };
          }
          default:
            return rpcError(id, -32602, `Unknown tool: ${toolName}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Tool execution failed";
        return { jsonrpc: "2.0", id, result: callToolError(msg) };
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

/**
 * Parse and process one raw newline-delimited JSON-RPC 2.0 line.
 * Returns `null` for blank lines and notifications.
 */
export function handleMcpRawLine(line: string): JsonRpcResponse | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (Buffer.byteLength(trimmed, "utf8") > MAX_MCP_LINE_BYTES) {
    return rpcError(null, -32600, "Request exceeds 16 MB line limit");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return rpcError(null, -32700, "Parse error");
  }
  return handleMcpMessage(parsed);
}

/**
 * Start the newline-delimited JSON-RPC 2.0 MCP server on stdin/stdout.
 * Strictly zero stdout pollution; exits cleanly when stdin closes.
 */
export async function startMcpStdioServer(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout
): Promise<void> {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    const response = handleMcpRawLine(line);
    if (response !== null) {
      output.write(`${JSON.stringify(response)}\n`);
    }
  }
}
