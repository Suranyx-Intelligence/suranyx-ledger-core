/**
 * @suranyx/ledger-core/scan — Deterministic Financial Engineering Rule Catalog (FIN-001..FIN-010)
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads.
 */

export type ScanRuleId =
  | "FIN-001"
  | "FIN-002"
  | "FIN-003"
  | "FIN-004"
  | "FIN-005"
  | "FIN-006"
  | "FIN-007"
  | "FIN-008"
  | "FIN-009"
  | "FIN-010";

export type ScanSeverity = "error" | "warning";

export type ScanLanguage = "ts" | "js" | "py" | "sql";

export interface FinancialScanRule {
  readonly id: ScanRuleId;
  readonly severity: ScanSeverity;
  readonly title: string;
  readonly shortDescription: string;
  readonly fullDescription: string;
  readonly fix: string;
  readonly docsAnchor: string;
  readonly languages: readonly ScanLanguage[];
}

export const FINANCIAL_SCAN_RULES: readonly FinancialScanRule[] = [
  {
    id: "FIN-001",
    severity: "error",
    title: "Floating-point arithmetic on financial value",
    shortDescription: "Decimal float multiplication/division or 0.1+0.2 drift on monetary identifiers.",
    fullDescription:
      "IEEE-754 floating-point arithmetic silently drops cents and accumulates rounding drift across invoices, tax calculations, and payouts.",
    fix: "Use pure-BigInt minor units via money().multiplyBps(), .percentage(), or .allocate() from @suranyx/ledger-core/money.",
    docsAnchor: "fin-001-float-money-math",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-002",
    severity: "error",
    title: "Float parsing on financial input",
    shortDescription: "parseFloat(), Number(), or float() converting monetary strings into IEEE-754 floats.",
    fullDescription:
      "Parsing decimal currency strings into binary floats introduces representation errors before any arithmetic even begins.",
    fix: "Use parseDecimalToMinorUnits() or money(raw, currency) from @suranyx/ledger-core/money.",
    docsAnchor: "fin-002-float-parsing",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-003",
    severity: "error",
    title: "Lossy rounding helper on monetary expression",
    shortDescription: "Float rounding helpers (round/floor/ceil) or .toFixed() applied to financial values.",
    fullDescription:
      "Floating-point rounding helpers cause asymmetric half-up drift, penny loss during splits, and string-formatting bugs in totals.",
    fix: "Perform exact BigInt integer rounding, .allocate() / .split() for remainder conservation, and format via Money.format().",
    docsAnchor: "fin-003-lossy-rounding",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-004",
    severity: "error",
    title: "Floating-point SQL column for money",
    shortDescription: "FLOAT, DOUBLE, DOUBLE PRECISION, or REAL column storing monetary values.",
    fullDescription:
      "Storing currency in approximate binary SQL numeric types breaks trial-balance equality and audit reconciliation.",
    fix: "Store integer minor units in BIGINT (*_minor / *_cents) or exact NUMERIC(20,0).",
    docsAnchor: "fin-004-sql-float-column",
    languages: ["sql", "ts", "py"],
  },
  {
    id: "FIN-005",
    severity: "error",
    title: "Mutable UPDATE/DELETE on immutable ledger table",
    shortDescription: "UPDATE or DELETE FROM targeting ledger, journal_entries, ledger_entries, or audit_log.",
    fullDescription:
      "Mutating or deleting committed ledger/audit records destroys auditability and invalidates cryptographic hash chains.",
    fix: "Append an immutable contra-entry reversal via HashChainedLedger.reverse() instead of mutating history.",
    docsAnchor: "fin-005-mutable-ledger",
    languages: ["sql", "ts", "py"],
  },
  {
    id: "FIN-006",
    severity: "warning",
    title: "Payment mutation missing idempotency key",
    shortDescription: "Stripe/Razorpay charge, refund, transfer, or payout creation without idempotencyKey.",
    fullDescription:
      "Network retries on payment mutations without deterministic idempotency keys can trigger duplicate charges or double refunds.",
    fix: "Pass a deterministic idempotencyKey (or idempotency_key) in every payment provider mutation request.",
    docsAnchor: "fin-006-missing-idempotency",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-007",
    severity: "error",
    title: "Raw CSV cell serialization without DDE shield",
    shortDescription: "Unescaped CSV joining/concatenation on financial or user-controlled fields.",
    fullDescription:
      "Raw cells starting with =, +, -, @, tab, CR, or full-width lookalikes execute spreadsheet formulas (DDE injection) in Excel and Sheets.",
    fix: "Sanitize every text cell via sanitizeCsvTextCell() / serializeRfc4180Csv() and enforce audit-csv --strict in CI.",
    docsAnchor: "fin-007-raw-csv-dde",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-008",
    severity: "warning",
    title: "Unsafe JSON.stringify on BigInt minor-unit fields",
    shortDescription: "Direct JSON.stringify() referencing *Minor, *Paise, *Cents, or BigInt without a replacer.",
    fullDescription:
      "JSON.stringify throws TypeError at runtime when serializing BigInt values unless a custom replacer or .toJSON() method is supplied.",
    fix: "Use Money.toJSON(), explicit .toString(), or a BigInt-safe JSON.stringify(val, (_k, v) => typeof v === 'bigint' ? v.toString() : v) replacer.",
    docsAnchor: "fin-008-unsafe-bigint-json",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-009",
    severity: "warning",
    title: "Direct LLM prompt arithmetic without guardrail",
    shortDescription: "Prompt instructs an LLM to calculate totals, tax, invoices, refunds, or balances directly.",
    fullDescription:
      "Language models hallucinate decimal sums, tax bands, and currency conversions when computing money in free text without deterministic tools.",
    fix: "Route arithmetic through @suranyx/ledger-core/ai tool adapters (toOpenAITools/toVercelAITools) and audit responses with verifyAgentFinancialOutput().",
    docsAnchor: "fin-009-llm-money-arithmetic",
    languages: ["ts", "js", "py"],
  },
  {
    id: "FIN-010",
    severity: "warning",
    title: "Potential cross-currency SUM() aggregation",
    shortDescription: "SUM(amount/total/balance/...) without GROUP BY currency or currency predicate nearby.",
    fullDescription:
      "Summing monetary columns across mixed ISO-4217 currencies (e.g. USD cents + INR paise + JPY yen) silently fabricates meaningless totals.",
    fix: "Add GROUP BY currency / explicit currency filter, or aggregate per bucket using sumLedgerByCurrency().",
    docsAnchor: "fin-010-cross-currency-sum",
    languages: ["sql", "ts", "js", "py"],
  },
];

export const FINANCIAL_SCAN_RULES_BY_ID: Readonly<Record<ScanRuleId, FinancialScanRule>> = {
  "FIN-001": FINANCIAL_SCAN_RULES[0]!,
  "FIN-002": FINANCIAL_SCAN_RULES[1]!,
  "FIN-003": FINANCIAL_SCAN_RULES[2]!,
  "FIN-004": FINANCIAL_SCAN_RULES[3]!,
  "FIN-005": FINANCIAL_SCAN_RULES[4]!,
  "FIN-006": FINANCIAL_SCAN_RULES[5]!,
  "FIN-007": FINANCIAL_SCAN_RULES[6]!,
  "FIN-008": FINANCIAL_SCAN_RULES[7]!,
  "FIN-009": FINANCIAL_SCAN_RULES[8]!,
  "FIN-010": FINANCIAL_SCAN_RULES[9]!,
};
