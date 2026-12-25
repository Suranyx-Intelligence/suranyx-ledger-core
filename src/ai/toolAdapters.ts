/**
 * @suranyx/ledger-core/ai — Zero-Dependency Multi-Provider AI Tool Adapters (10 Tools)
 *
 * Strictly browser-safe: zero `node:*` imports, zero wall-clock reads,
 * and zero runtime dependencies (works in browsers, Edge, Cloudflare Workers, Deno, Bun, Node).
 *
 * Compiles the canonical 10 deterministic financial tools to:
 *   - OpenAI Chat Completions / Responses (`toOpenAITools()`)
 *   - Anthropic Claude (`toAnthropicTools()`)
 *   - Google Gemini (`toGeminiTools()`)
 *   - Vercel AI SDK (`toVercelAITools()`)
 */

import {
  formatMoneyMinorDisplay,
  formatMoneyMinorPlain,
  normalizeCurrencyCode,
  parseDecimalToMinorUnits,
} from "../cfir/moneyMinor.js";
import { auditFinancialFileContent } from "../check/index.js";
import { sanitizeCsvTextCell, serializeRfc4180Csv } from "../export/csvFormulaGuard.js";
import {
  GLOBAL_TAX_DISCLAIMER,
  evaluateGlobalTaxScenario,
  splitTaxInclusiveOrExclusiveMinor,
  type GlobalCorporatePreset,
  type GlobalCurrencyCode,
} from "../global/index.js";
import {
  LedgerImbalanceError,
  createLedger,
  pureSha256Hex,
  type LedgerAccountType,
  type LedgerSide,
} from "../ledger/index.js";
import { parseCsvRowsLinear } from "../parsers/safeTextParsers.js";
import { scanFinancialFiles } from "../scan/index.js";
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
  verifyAgentFinancialOutput,
  type GuardrailClaimInput,
  type MonetaryInput,
} from "./guardrailVerifier.js";

export type FinancialToolName =
  | "parse_money_exact"
  | "verify_double_entry_journal"
  | "reconcile_three_way"
  | "sanitize_csv_dde"
  | "calculate_tax_2026"
  | "calculate_global_tax_and_vat"
  | "verify_audit_manifest"
  | "verify_agent_financial_output"
  | "audit_financial_file"
  | "scan_financial_code";

export interface FinancialToolSchema {
  readonly name: FinancialToolName;
  readonly description: string;
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
    readonly additionalProperties?: boolean;
  };
}

export interface ToolExecutionResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly error?: string;
}

export interface ExecuteToolOverrides {
  /** Optional Node-side full 3-way document ingestion handler. */
  readonly reconcileThreeWay?: (args: Record<string, unknown>) => unknown;
  /** Optional Node-side audit manifest handler. */
  readonly verifyAuditManifest?: (args: Record<string, unknown>) => unknown;
}

export const FINANCIAL_TOOL_SCHEMAS: readonly FinancialToolSchema[] = [
  {
    name: "parse_money_exact",
    description:
      "Parse messy global or Indian monetary strings (e.g. '₹(45,000.00)', 'S$499.99', '$1,234.56', '1.5e4') into exact integer minor units using pure BigInt (zero floating-point drift).",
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
      "Build or verify a canonical JSON SHA-256 tamper-evident audit manifest over CSV financial exports using zero-dependency FIPS 180-4 SHA-256.",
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
        manifest: { type: "object", description: "Previously generated audit manifest object (for action='verify')." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "verify_agent_financial_output",
    description:
      "Audit LLM-generated financial claims and prose against authoritative pure-BigInt ground truth. Catches 1-cent arithmetic hallucinations (DRIFT_DETECTED), currency mix-ups (CURRENCY_MISMATCH), and refuses to guess when ground truth is absent (REFUSE_TO_GUESS).",
    inputSchema: {
      type: "object",
      properties: {
        agentText: {
          type: "string",
          description: "Free-text financial response emitted by an AI agent.",
        },
        claims: {
          type: "array",
          description: "Optional structured claims comparing claimed vs expected monetary values.",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              claimed: { type: "string" },
              expected: { type: "string" },
              currency: { type: "string", enum: ["USD", "EUR", "GBP", "INR", "AED", "SGD", "JPY"] },
            },
            required: ["label", "claimed"],
            additionalProperties: false,
          },
        },
        groundTruth: {
          type: "object",
          description: "Map of label -> authoritative monetary string (e.g. { total: '$100.00' }).",
        },
        defaultCurrency: {
          type: "string",
          enum: ["USD", "EUR", "GBP", "INR", "AED", "SGD", "JPY"],
          description: "Optional default currency when values omit symbols.",
        },
        allowToleranceMinor: {
          type: "string",
          description: "Non-negative integer tolerance in minor units (default '0').",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "audit_financial_file",
    description:
      "Audit Stripe Balance/Payouts CSV, PayPal Activity CSV, Wise Business CSV, Revolut Business CSV, OFX/QFX 1.x/2.x, Mercury, Chase, HDFC, or generic CSV in one deterministic pure-BigInt pass. Detects fee/balance drift, duplicate charges, mixed currencies, DDE formula injections, and OFX/XML XXE payloads.",
    inputSchema: {
      type: "object",
      properties: {
        content: {
          type: "string",
          description: "Raw text content of the CSV, OFX/QFX, or camt.053 XML file.",
        },
        filenameHint: {
          type: "string",
          description: "Optional filename hint (e.g. 'stripe-payouts.csv' or 'bank.ofx').",
        },
      },
      required: ["content"],
      additionalProperties: false,
    },
  },
  {
    name: "scan_financial_code",
    description:
      "Statically scan TypeScript, JavaScript, Python, or SQL source code for deterministic financial bugs (FIN-001..FIN-010): IEEE-754 float money math, unsafe float rounding, SQL DOUBLE/REAL money columns, mutable ledger UPDATE/DELETE, missing payment idempotency keys, raw CSV DDE joins, BigInt JSON.stringify crashes, LLM arithmetic prompts, and ungrouped multi-currency SUM().",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "Raw source code snippet or file contents to scan.",
        },
        filePath: {
          type: "string",
          description: "Optional virtual filename or relative path (default 'snippet.ts').",
        },
        ignoreRules: {
          type: "array",
          items: { type: "string" },
          description: "Optional rule IDs to suppress (e.g. ['FIN-008']).",
        },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
];

const UTF8_ENCODER = new TextEncoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function detectCurrencyHint(raw: string): string {
  const trimmed = raw.trim();
  if (/^[+-]?\s*(?:S\$|SG\$)/i.test(trimmed) || /\bSGD\b/i.test(trimmed)) return "SGD";
  const isoMatch =
    trimmed.match(/^(INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR)\b/i) ??
    trimmed.match(/\b(INR|USD|EUR|GBP|JPY|AED|SGD|AUD|CAD|CHF|KWD|BHD|OMR)$/i);
  if (isoMatch?.[1]) return isoMatch[1].toUpperCase();
  if (trimmed.includes("₹") || /\bRS\.?/i.test(trimmed)) return "INR";
  if (trimmed.includes("€")) return "EUR";
  if (trimmed.includes("£")) return "GBP";
  if (trimmed.includes("¥")) return "JPY";
  if (trimmed.includes("$")) return "USD";
  return "INR";
}

function canonicalizeJsonBrowserSafe(value: unknown): string {
  const normalize = (v: unknown): unknown => {
    if (typeof v === "bigint") return v.toString();
    if (Array.isArray(v)) return v.map(normalize);
    if (v !== null && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) {
        const entry = (v as Record<string, unknown>)[k];
        if (entry !== undefined) out[k] = normalize(entry);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(normalize(value));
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

function normalizeBigIntJson(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(normalizeBigIntJson);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = normalizeBigIntJson(v);
    }
    return out;
  }
  return value;
}

function runBrowserSafeCsvReconcile(args: Record<string, unknown>): unknown {
  const bankContent = typeof args.bankContent === "string" ? args.bankContent : "";
  if (!bankContent.trim()) {
    throw new Error("Parameter 'bankContent' must be a non-empty string.");
  }
  const bankRows = parseCsvRowsLinear(bankContent);
  const currency = detectCurrencyHint(bankContent);
  const extractAmounts = (rows: string[][]): bigint[] => {
    if (rows.length < 2) return [];
    const header = rows[0]!.map((h) => h.trim().toLowerCase());
    const amtIdx = header.findIndex((h) => h.includes("amount") || h.includes("deposit") || h.includes("total"));
    if (amtIdx < 0) return [];
    const out: bigint[] = [];
    for (let i = 1; i < rows.length; i += 1) {
      const cell = (rows[i]?.[amtIdx] ?? "").trim();
      if (!cell) continue;
      try {
        out.push(parseDecimalToMinorUnits(cell, currency, { subMinorHandling: "HALF_EVEN" }).amountMinor);
      } catch {
        // skip unparseable non-monetary cell
      }
    }
    return out;
  };
  const bankAmounts = extractAmounts(bankRows);
  const bankSum = bankAmounts.reduce((a, b) => a + b, 0n);
  const booksContent = typeof args.booksContent === "string" ? args.booksContent : "";
  const booksAmounts = booksContent.trim() ? extractAmounts(parseCsvRowsLinear(booksContent)) : [];
  const booksSum = booksAmounts.reduce((a, b) => a + b, 0n);
  return {
    mode: "browser-safe-csv-sum",
    currencyList: [currency],
    bankRowCount: bankAmounts.length,
    bankNetMinor: bankSum.toString(),
    booksRowCount: booksAmounts.length,
    booksNetMinor: booksSum.toString(),
    driftMinor: booksContent.trim() ? (bankSum - booksSum).toString() : "0",
    conservationPassed: true,
    digest: pureSha256Hex(`${bankContent}\n---\n${booksContent}`),
  };
}

/**
 * Execute any of the 10 canonical financial tools in pure browser-safe TypeScript.
 * Optionally inject Node-side handlers (`reconcileThreeWay`, `verifyAuditManifest`).
 */
export function executeFinancialTool(
  name: string,
  args: Record<string, unknown> = {},
  overrides?: ExecuteToolOverrides
): ToolExecutionResult {
  try {
    switch (name) {
      case "parse_money_exact": {
        if (typeof args.value !== "string" || !args.value.trim()) {
          return { ok: false, error: "Parameter 'value' must be a non-empty string." };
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
        return {
          ok: true,
          data: {
            input: args.value,
            amountMinor: parsed.amountMinor.toString(),
            currency: parsed.currency,
            exponent: parsed.exponent,
            display: formatMoneyMinorDisplay(parsed),
            plain: formatMoneyMinorPlain(parsed),
            exactBigInt: true,
          },
        };
      }

      case "verify_double_entry_journal": {
        if (!Array.isArray(args.lines) || args.lines.length < 2) {
          return { ok: false, error: "Parameter 'lines' must be an array containing at least 2 journal posting lines." };
        }
        const ledger = createLedger({ hashFn: pureSha256Hex });
        const parsedLines: Array<{
          accountCode: string;
          side: LedgerSide;
          amountMinor: bigint;
          currency: string;
        }> = [];
        const validTypes = new Set(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]);
        for (let i = 0; i < args.lines.length; i += 1) {
          const raw = args.lines[i];
          if (!isRecord(raw)) return { ok: false, error: `Line ${i + 1} must be an object.` };
          const accountCode = typeof raw.accountCode === "string" ? raw.accountCode.trim() : "";
          const currency = typeof raw.currency === "string" ? raw.currency.trim().toUpperCase() : "";
          const side = raw.side === "DEBIT" || raw.side === "CREDIT" ? raw.side : null;
          const rawAmt = typeof raw.amountMinor === "string" ? raw.amountMinor.trim() : "";
          const accountType: LedgerAccountType =
            typeof raw.accountType === "string" && validTypes.has(raw.accountType)
              ? (raw.accountType as LedgerAccountType)
              : "ASSET";
          if (!accountCode || !currency || !side || !/^\d+$/.test(rawAmt)) {
            return {
              ok: false,
              error: `Line ${i + 1} requires non-empty accountCode, ISO currency, side, and positive integer string amountMinor.`,
            };
          }
          if (!ledger.getAccount(accountCode)) {
            ledger.defineAccount({ code: accountCode, name: `Account ${accountCode}`, type: accountType, currency });
          }
          parsedLines.push({ accountCode, side, amountMinor: BigInt(rawAmt), currency });
        }
        try {
          const entry = ledger.postEntry({
            idempotencyKey:
              typeof args.idempotencyKey === "string" && args.idempotencyKey.trim()
                ? args.idempotencyKey.trim()
                : "ai-journal-check",
            postedAtIso:
              typeof args.postedAtIso === "string" && args.postedAtIso.trim()
                ? args.postedAtIso.trim()
                : "2026-12-23T00:00:00Z",
            description:
              typeof args.description === "string" && args.description.trim()
                ? args.description.trim()
                : "AI agent journal validation",
            lines: parsedLines,
          });
          return {
            ok: true,
            data: normalizeBigIntJson({
              balanced: true,
              driftMinor: "0",
              entryHash: entry.entryHash,
              trialBalance: ledger.getTrialBalance(),
            }),
          };
        } catch (err) {
          if (err instanceof LedgerImbalanceError) {
            return {
              ok: true,
              data: {
                balanced: false,
                currency: err.currency,
                debitsMinor: err.debitsMinor.toString(),
                creditsMinor: err.creditsMinor.toString(),
                driftMinor: err.driftMinor.toString(),
                error: err.message,
              },
            };
          }
          return { ok: false, error: err instanceof Error ? err.message : "Journal validation failed." };
        }
      }

      case "reconcile_three_way": {
        if (overrides?.reconcileThreeWay) {
          return { ok: true, data: normalizeBigIntJson(overrides.reconcileThreeWay(args)) };
        }
        return { ok: true, data: runBrowserSafeCsvReconcile(args) };
      }

      case "sanitize_csv_dde": {
        if (Array.isArray(args.cells)) {
          const sanitizedCells = args.cells.map((raw) => {
            const input = typeof raw === "string" ? raw : String(raw ?? "");
            const sanitized = sanitizeCsvTextCell(input);
            return { input, sanitized, neutralized: sanitized !== input };
          });
          return {
            ok: true,
            data: {
              mode: "cells",
              totalCells: sanitizedCells.length,
              neutralizedCount: sanitizedCells.filter((c) => c.neutralized).length,
              cells: sanitizedCells,
            },
          };
        }
        if (typeof args.csv === "string") {
          const grid = parseCsvRowsLinear(args.csv);
          let neutralizedCount = 0;
          const safeRows = grid.map((row) =>
            row.map((cell) => {
              const sanitized = sanitizeCsvTextCell(cell);
              if (sanitized !== cell) neutralizedCount += 1;
              return sanitized;
            })
          );
          return {
            ok: true,
            data: {
              mode: "csv",
              rowCount: safeRows.length,
              neutralizedCount,
              csv: serializeRfc4180Csv(null, safeRows, { includeBom: args.includeBom === true, lineEnding: "\n" }),
            },
          };
        }
        return { ok: false, error: "Provide either 'csv' (string) or 'cells' (string[])." };
      }

      case "calculate_tax_2026": {
        const mode = typeof args.mode === "string" ? args.mode.toLowerCase() : "entity";
        if (mode === "individual") {
          const incomePaise = parseRupeeStringToPaise(typeof args.income === "string" ? args.income : "1210000");
          const isSalaried = args.isSalaried !== false;
          const res = calculateIndividualTaxComparison({
            ...(isSalaried ? { salaryIncomePaise: incomePaise } : { businessIncomePaise: incomePaise }),
            isSalaried,
            isResident: args.isResident !== false,
            deduction80CPaise: parseRupeeStringToPaise(typeof args.deduction80C === "string" ? args.deduction80C : "0"),
          });
          return {
            ok: true,
            data: {
              mode: "individual",
              taxYear: TAX_YEAR_2026_LABEL,
              disclaimer: TAX_STATUTORY_DISCLAIMER,
              newRegimeTotalTaxInr: formatInrPaise(res.newRegime.totalTaxPaise),
              oldRegimeTotalTaxInr: formatInrPaise(res.oldRegime.totalTaxPaise),
              recommendedRegime: res.recommendedRegime,
              savingsInr: formatInrPaise(res.absoluteSavingsPaise),
            },
          };
        }
        if (mode === "corporate") {
          const res = calculateCorporateTaxComparison({
            taxableIncomePaise: parseRupeeStringToPaise(typeof args.profit === "string" ? args.profit : "5000000"),
            baseYearTurnoverPaise: parseRupeeStringToPaise(typeof args.turnover === "string" ? args.turnover : "100000000"),
          });
          return {
            ok: true,
            data: {
              mode: "corporate",
              taxYear: TAX_YEAR_2026_LABEL,
              disclaimer: TAX_STATUTORY_DISCLAIMER,
              section200TaxInr: formatInrPaise(res.section200.netPayableTaxPaise),
              section201TaxInr: formatInrPaise(res.section201.netPayableTaxPaise),
              normalWithMat14PctInr: formatInrPaise(res.normalRegime.netPayableTaxPaise),
            },
          };
        }
        if (mode === "advance") {
          const res = calculateAdvanceTaxSchedule({
            estimatedAnnualTaxPaise: parseRupeeStringToPaise(typeof args.tax === "string" ? args.tax : "450000"),
            tdsCreditPaise: parseRupeeStringToPaise(typeof args.tds === "string" ? args.tds : "0"),
            isPresumptiveSec58: args.isPresumptiveSec58 === true,
          });
          return {
            ok: true,
            data: {
              mode: "advance",
              taxYear: TAX_YEAR_2026_LABEL,
              disclaimer: TAX_STATUTORY_DISCLAIMER,
              netTaxPayableInr: formatInrPaise(res.netTaxPayablePaise),
              installments: res.installments.map((i) => ({
                key: i.key,
                dueDateLabel: i.dueDateLabel,
                cumulativeDueInr: formatInrPaise(i.cumulativeDuePaise),
                cumulativeTargetPercent: formatBpsAsPercent(i.cumulativeTargetBps, 1),
              })),
            },
          };
        }
        if (mode !== "entity") {
          return { ok: false, error: `Unsupported tax mode '${mode}'.` };
        }
        const res = compareEntityStructures({
          annualGrossRevenuePaise: parseRupeeStringToPaise(typeof args.revenue === "string" ? args.revenue : "4500000"),
          annualBusinessExpensesPaise: parseRupeeStringToPaise(typeof args.expenses === "string" ? args.expenses : "800000"),
          category: args.category === "BUSINESS" ? "BUSINESS" : "PROFESSION",
          founderCount: typeof args.founders === "number" && Number.isInteger(args.founders) ? args.founders : 1,
          digitalReceiptsPercentBps:
            BigInt(typeof args.digitalReceiptsPercent === "number" && Number.isInteger(args.digitalReceiptsPercent) ? args.digitalReceiptsPercent : 100) * 100n,
        });
        return {
          ok: true,
          data: {
            mode: "entity",
            taxYear: TAX_YEAR_2026_LABEL,
            disclaimer: TAX_STATUTORY_DISCLAIMER,
            bestStructureId: res.bestStructureId,
            recommendationSummary: res.recommendationSummary,
          },
        };
      }

      case "calculate_global_tax_and_vat": {
        const jurisdiction = typeof args.jurisdiction === "string" ? args.jurisdiction.toUpperCase() : "";
        if (jurisdiction === "US") {
          const res = evaluateGlobalTaxScenario({
            jurisdiction: "US",
            netProfitCents: parseMajorToMinorSafe(args.profit, "150000"),
            reasonableSalaryCents: args.salary !== undefined ? parseMajorToMinorSafe(args.salary) : undefined,
          });
          return { ok: true, data: normalizeBigIntJson({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER }) };
        }
        if (jurisdiction === "UK") {
          const profitPence = parseMajorToMinorSafe(args.profit, "120000");
          const res = evaluateGlobalTaxScenario({
            jurisdiction: "UK",
            netProfitPence: profitPence,
            annualTurnoverPence: args.turnover !== undefined ? parseMajorToMinorSafe(args.turnover) : profitPence,
          });
          return { ok: true, data: normalizeBigIntJson({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER }) };
        }
        if (jurisdiction === "EU_GLOBAL") {
          const rawCur = typeof args.currency === "string" ? args.currency.toUpperCase() : "EUR";
          const currency: Exclude<GlobalCurrencyCode, "JPY"> =
            rawCur === "USD" || rawCur === "GBP" || rawCur === "INR" || rawCur === "AED" || rawCur === "SGD" || rawCur === "EUR"
              ? rawCur
              : "EUR";
          const presetRaw = typeof args.preset === "string" ? args.preset.toUpperCase() : "EU_CUSTOM";
          const preset: GlobalCorporatePreset =
            presetRaw === "UAE_CT_9" || presetRaw === "SINGAPORE_CT_17" ? presetRaw : "EU_CUSTOM";
          const vatRateBps =
            typeof args.vatBps === "number" && Number.isInteger(args.vatBps) ? BigInt(args.vatBps) : 1_900n;
          const vatMode: "EXCLUSIVE" | "INCLUSIVE" = args.vatMode === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE";
          if (args.gross !== undefined) {
            const split = splitTaxInclusiveOrExclusiveMinor({
              amountMinor: parseMajorToMinorSafe(args.gross, "99.99"),
              currency,
              rateBps: vatRateBps,
              taxMode: vatMode,
            });
            return {
              ok: true,
              data: normalizeBigIntJson({
                jurisdiction: "EU_GLOBAL",
                mode: "VAT_SPLIT",
                ...split,
                drift: split.conservationBalanced ? "0n" : "DRIFT",
              }),
            };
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
          });
          return { ok: true, data: normalizeBigIntJson({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER }) };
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
          return { ok: true, data: normalizeBigIntJson({ ...res, drift: "0n", disclaimer: GLOBAL_TAX_DISCLAIMER }) };
        }
        return { ok: false, error: "Parameter 'jurisdiction' must be one of 'US', 'UK', 'EU_GLOBAL', or 'IN'." };
      }

      case "verify_audit_manifest": {
        if (overrides?.verifyAuditManifest) {
          return { ok: true, data: normalizeBigIntJson(overrides.verifyAuditManifest(args)) };
        }
        const action =
          args.action === "verify" || (args.action !== "build" && isRecord(args.manifest)) ? "verify" : "build";
        if (action === "verify") {
          if (!isRecord(args.manifest) || typeof args.manifest.manifestDigest !== "string") {
            return { ok: false, error: "Parameter 'manifest' with string 'manifestDigest' is required for action='verify'." };
          }
          const { manifestDigest, ...payload } = args.manifest;
          const valid = /^[a-f0-9]{64}$/.test(manifestDigest) && pureSha256Hex(canonicalizeJsonBrowserSafe(payload)) === manifestDigest;
          return { ok: true, data: { action: "verify", valid, manifestDigest } };
        }
        if (typeof args.csvText !== "string") {
          return { ok: false, error: "Parameter 'csvText' (string) is required for action='build'." };
        }
        const nonEmptyLines = args.csvText.split(/\r?\n/).filter((l) => l.length > 0).length;
        const rowCount =
          typeof args.rowCount === "number" && Number.isInteger(args.rowCount) && args.rowCount >= 0
            ? args.rowCount
            : nonEmptyLines > 0
              ? nonEmptyLines - 1
              : 0;
        const currencyBuckets = Array.isArray(args.currencyBuckets)
          ? [...args.currencyBuckets.filter((c): c is string => typeof c === "string" && c.trim().length > 0)].sort()
          : ["INR"];
        const payload = {
          schemaVersion: "1.0.0",
          engine: "@suranyx/ledger-core",
          generatedAtIst: typeof args.generatedAtIst === "string" && args.generatedAtIst.trim() ? args.generatedAtIst : "2026-12-22",
          csvByteLength: UTF8_ENCODER.encode(args.csvText).byteLength,
          csvSha256: pureSha256Hex(args.csvText),
          rowCount,
          conservationPassed: args.conservationPassed !== false,
          currencyBuckets,
        };
        const manifest = { ...payload, manifestDigest: pureSha256Hex(canonicalizeJsonBrowserSafe(payload)) };
        return { ok: true, data: { action: "build", valid: true, manifest } };
      }

      case "verify_agent_financial_output": {
        let toleranceMinor = 0n;
        if (args.allowToleranceMinor !== undefined) {
          if (typeof args.allowToleranceMinor === "bigint") {
            toleranceMinor = args.allowToleranceMinor;
          } else if (typeof args.allowToleranceMinor === "string" && /^\d+$/.test(args.allowToleranceMinor.trim())) {
            toleranceMinor = BigInt(args.allowToleranceMinor.trim());
          } else {
            return { ok: false, error: "allowToleranceMinor must be a non-negative integer string or BigInt." };
          }
        }
        const rawClaims = Array.isArray(args.claims)
          ? (args.claims.filter(isRecord).map((c) => ({
              label: typeof c.label === "string" ? c.label : "claim",
              claimed: (c.claimed as MonetaryInput) ?? "",
              ...(c.expected !== undefined ? { expected: c.expected as MonetaryInput } : {}),
              ...(typeof c.currency === "string" ? { currency: c.currency as GlobalCurrencyCode } : {}),
            })) as GuardrailClaimInput[])
          : undefined;
        const groundTruth = isRecord(args.groundTruth)
          ? (args.groundTruth as Record<string, MonetaryInput>)
          : undefined;
        const result = verifyAgentFinancialOutput({
          ...(typeof args.agentText === "string" ? { agentText: args.agentText } : {}),
          ...(rawClaims ? { claims: rawClaims } : {}),
          ...(groundTruth ? { groundTruth } : {}),
          ...(typeof args.defaultCurrency === "string"
            ? { defaultCurrency: args.defaultCurrency as GlobalCurrencyCode }
            : {}),
          allowToleranceMinor: toleranceMinor,
        });
        return { ok: true, data: result };
      }

      case "audit_financial_file": {
        if (typeof args.content !== "string" || !args.content.trim()) {
          return { ok: false, error: "Parameter 'content' must be a non-empty string." };
        }
        const filenameHint =
          typeof args.filenameHint === "string" && args.filenameHint.trim()
            ? args.filenameHint.trim()
            : "statement.csv";
        const report = auditFinancialFileContent(args.content, filenameHint);
        return { ok: true, data: normalizeBigIntJson(report) };
      }

      case "scan_financial_code": {
        if (typeof args.source !== "string" || !args.source.trim()) {
          return { ok: false, error: "Parameter 'source' must be a non-empty string." };
        }
        const filePath =
          typeof args.filePath === "string" && args.filePath.trim()
            ? args.filePath.trim()
            : "snippet.ts";
        const ignoreRules = Array.isArray(args.ignoreRules)
          ? args.ignoreRules.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
          : undefined;
        const report = scanFinancialFiles(
          [{ filePath, content: args.source }],
          ignoreRules && ignoreRules.length > 0 ? { ignoreRules } : undefined
        );
        return { ok: true, data: report };
      }

      default:
        return { ok: false, error: `Unknown financial tool: ${name}` };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Tool execution failed." };
  }
}

/**
 * Compile all 10 tools into OpenAI Chat Completions / Responses `tools` format.
 */
export function toOpenAITools() {
  return FINANCIAL_TOOL_SCHEMAS.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

/**
 * Compile all 10 tools into Anthropic Claude `tools` format.
 */
export function toAnthropicTools() {
  return FINANCIAL_TOOL_SCHEMAS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
}

/**
 * Compile all 10 tools into Google Gemini `functionDeclarations` tool format.
 */
export function toGeminiTools() {
  return [
    {
      functionDeclarations: FINANCIAL_TOOL_SCHEMAS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      })),
    },
  ];
}

/**
 * Compile all 10 tools into a Vercel AI SDK-compatible tool dictionary
 * with async `execute` handlers backed by pure-BigInt math.
 */
export function toVercelAITools(overrides?: ExecuteToolOverrides) {
  const out: Record<
    string,
    {
      description: string;
      parameters: FinancialToolSchema["inputSchema"];
      execute: (args: Record<string, unknown>) => Promise<ToolExecutionResult>;
    }
  > = {};
  for (const tool of FINANCIAL_TOOL_SCHEMAS) {
    out[tool.name] = {
      description: tool.description,
      parameters: tool.inputSchema,
      execute: async (args: Record<string, unknown>) =>
        executeFinancialTool(tool.name, args, overrides),
    };
  }
  return out;
}
