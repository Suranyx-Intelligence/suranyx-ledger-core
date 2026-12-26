/**
 * @suranyx/ledger-core/scan — Browser-Safe Deterministic Auto-Fixer & Unified Diff Engine
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero runtime dependencies.
 *
 * Applies ONLY 4 provably safe, unambiguous codemods:
 *   - FIN-004: SQL FLOAT / DOUBLE / DOUBLE PRECISION / REAL on financial columns -> BIGINT
 *   - FIN-002: JS/TS simple single-arg parseFloat(expr) -> parseDecimalToMinorUnits(String(expr), currency)
 *   - FIN-007: JS/TS simple CSV template literal interpolations -> sanitizeCsvTextCell(String(expr))
 *   - FIN-008: JS/TS single-arg JSON.stringify(expr) -> BigInt-safe replacer
 *
 * All complex, ambiguous, or structural findings (FIN-001, FIN-003, FIN-005, FIN-006, FIN-009, FIN-010,
 * compound expressions, Python code, already-suppressed lines) stay untouched in `manualFindings`.
 */

import type { GlobalCurrencyCode } from "../global/currencyRegistry.js";
import { scanFinancialSource, type FinancialCodeFinding } from "./codeScanner.js";
import type { ScanRuleId } from "./rules.js";

export type SupportedCurrencyCode = GlobalCurrencyCode;

export interface AutoFixAppliedChange {
  readonly ruleId: ScanRuleId;
  readonly line: number;
  readonly before: string;
  readonly after: string;
}

export interface AutoFixOptions {
  readonly ignoreRules?: readonly string[];
  readonly onlyRules?: readonly string[];
  readonly currency?: SupportedCurrencyCode;
}

export interface AutoFixFileResult {
  readonly filePath: string;
  readonly changed: boolean;
  readonly originalSource: string;
  readonly fixedSource: string;
  readonly appliedCount: number;
  readonly appliedFixes: readonly AutoFixAppliedChange[];
  readonly remainingFindings: readonly FinancialCodeFinding[];
  readonly manualFindings: readonly FinancialCodeFinding[];
  readonly skippedReasons: readonly string[];
  readonly unifiedDiff: string;
}

export interface AutoFixSourceInput {
  readonly filePath: string;
  readonly content: string;
}

export interface AutoFixBatchResult {
  readonly filesScanned: number;
  readonly filesChanged: number;
  readonly totalAppliedFixes: number;
  readonly totalManualFindings: number;
  readonly results: readonly AutoFixFileResult[];
  readonly combinedDiff: string;
}

const DEFAULT_FIXABLE_RULES: ReadonlySet<string> = new Set([
  "FIN-002",
  "FIN-004",
  "FIN-007",
  "FIN-008",
]);

const VALID_CURRENCIES: ReadonlySet<string> = new Set([
  "USD",
  "EUR",
  "GBP",
  "INR",
  "AED",
  "SGD",
  "JPY",
]);

const MANUAL_REASON_BY_RULE: Readonly<Partial<Record<ScanRuleId, string>>> = {
  "FIN-001": "Arithmetic refactoring requires choosing exact business rounding and currency semantics manually.",
  "FIN-003": "Lossy rounding/formatting requires choosing HALF_UP vs HALF_EVEN minor-unit policy manually.",
  "FIN-005": "Mutable ledger SQL must be redesigned into append-only contra-reversal entries.",
  "FIN-006": "Payment mutations require a deterministic caller-scoped idempotencyKey.",
  "FIN-009": "LLM arithmetic prompts must be migrated to deterministic MCP/AI tool calls.",
  "FIN-010": "SQL SUM() currency scoping depends on schema layout and multi-currency reporting rules.",
};

const FIN_004_SQL_TYPE_GLOBAL_RE =
  /(\b["`[]?\w*(?:amount|price|balance|fee|tax|vat|gst|total|subtotal|debit|credit|salary|revenue|cost|payout|refund|net|gross)\w*["`\]]?\s+)(DOUBLE\s+PRECISION|DOUBLE|FLOAT\d*|REAL)\b/gi;

const FIN_007_CSV_TPL_RE =
  /^(\s*(?:export\s+)?(?:const|let|var)\s+(\w*csv\w*)(?:\s*:\s*string)?\s*=\s*)`([^`]+)`(\s*;?\s*)$/i;

const SIMPLE_INTERPOLATION_RE = /^\$\{\s*([A-Za-z_$][\w$.[\]]*)\s*\}$/;

const BIGINT_REPLACER_SNIPPET = '(_k, v) => (typeof v === "bigint" ? v.toString() : v)';

function isJsOrTsFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith(".ts") ||
    lower.endsWith(".tsx") ||
    lower.endsWith(".mts") ||
    lower.endsWith(".cts") ||
    lower.endsWith(".js") ||
    lower.endsWith(".jsx") ||
    lower.endsWith(".mjs") ||
    lower.endsWith(".cjs")
  );
}

function isCjsFile(filePath: string, source: string): boolean {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".cjs")) return true;
  if (lower.endsWith(".mjs") || lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts")) {
    return false;
  }
  const hasEsmImport = /^\s*import\s+/m.test(source);
  const hasCjsRequire = /\brequire\s*\(\s*["']/.test(source);
  return !hasEsmImport && hasCjsRequire;
}

function isSqlFile(filePath: string): boolean {
  return filePath.toLowerCase().endsWith(".sql");
}

function resolveCurrency(currency?: SupportedCurrencyCode): SupportedCurrencyCode {
  if (currency && VALID_CURRENCIES.has(currency)) return currency;
  return "USD";
}

function findMatchingCloseParen(text: string, openIdx: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < text.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function hasTopLevelComma(expr: string): boolean {
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let quote: string | null = null;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < expr.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen -= 1;
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace -= 1;
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket -= 1;
    else if (ch === "," && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      return true;
    }
  }
  return false;
}

function findImportInsertIndex(lines: readonly string[]): number {
  let idx = 0;
  if (idx < lines.length && (lines[idx] ?? "").startsWith("#!")) {
    idx += 1;
  }
  while (idx < lines.length) {
    const trimmed = (lines[idx] ?? "").trim();
    if (
      trimmed === '"use strict";' ||
      trimmed === "'use strict';" ||
      trimmed === '"use client";' ||
      trimmed === "'use client';" ||
      trimmed === '"use server";' ||
      trimmed === "'use server';"
    ) {
      idx += 1;
      continue;
    }
    break;
  }
  while (idx < lines.length) {
    const trimmed = (lines[idx] ?? "").trim();
    if (trimmed === "" || trimmed.startsWith("//")) {
      idx += 1;
      continue;
    }
    if (trimmed.startsWith("/*")) {
      while (idx < lines.length && !(lines[idx] ?? "").includes("*/")) {
        idx += 1;
      }
      if (idx < lines.length) idx += 1;
      continue;
    }
    break;
  }
  return idx;
}

/**
 * Smartly merges or inserts `@suranyx/ledger-core` named imports (or CommonJS `require(...)`
 * for `.cjs` / require-only files) without ever duplicating existing imports.
 */
function ensureSuranyxImports(
  source: string,
  filePath: string,
  symbols: readonly string[]
): string {
  const uniqueNeeded = [...new Set(symbols)].sort();
  if (uniqueNeeded.length === 0) return source;

  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const cjs = isCjsFile(filePath, source);

  if (cjs) {
    const reqRe = /(const\s*\{)([^}]*)(\}\s*=\s*require\(\s*["']@suranyx\/ledger-core["']\s*\)\s*;?)/;
    const match = reqRe.exec(source);
    if (match) {
      const existing = match[2]!
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const missing = uniqueNeeded.filter((sym) => !existing.some((e) => e.split(/\s*:\s*/)[0]?.trim() === sym));
      if (missing.length === 0) return source;
      const merged = [...existing, ...missing].join(", ");
      return `${source.slice(0, match.index)}${match[1]} ${merged} ${match[3]}${source.slice(match.index + match[0].length)}`;
    }
    const lines = source.split(/\r?\n/);
    const insertAt = findImportInsertIndex(lines);
    lines.splice(insertAt, 0, `const { ${uniqueNeeded.join(", ")} } = require("@suranyx/ledger-core");`);
    return lines.join(eol);
  }

  // ESM named import merge (handles single-line and multiline import blocks)
  const importRe = /(import\s*\{)([^}]*)(\}\s*from\s*["']@suranyx\/ledger-core["']\s*;?)/;
  const match = importRe.exec(source);
  if (match) {
    const existingRaw = match[2]!;
    const existingTokens = existingRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const existingNames = new Set(
      existingTokens.map((t) => t.replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim()).filter(Boolean)
    );
    const missing = uniqueNeeded.filter((sym) => !existingNames.has(sym));
    if (missing.length === 0) return source;
    const isMultiline = existingRaw.includes("\n");
    const mergedBody = isMultiline
      ? `${eol}  ${[...existingTokens, ...missing].join(`,${eol}  `)},${eol}`
      : ` ${[...existingTokens, ...missing].join(", ")} `;
    return `${source.slice(0, match.index)}${match[1]}${mergedBody}${match[3]}${source.slice(match.index + match[0].length)}`;
  }

  const lines = source.split(/\r?\n/);
  const insertAt = findImportInsertIndex(lines);
  lines.splice(insertAt, 0, `import { ${uniqueNeeded.join(", ")} } from "@suranyx/ledger-core";`);
  return lines.join(eol);
}

interface DiffOp {
  readonly kind: "equal" | "delete" | "insert";
  readonly text: string;
  readonly oldLine: number;
  readonly newLine: number;
}

/**
 * Pure zero-dependency unified diff formatter emitting standard
 * `--- a/<file>`, `+++ b/<file>`, `@@ -start,count +start,count @@` hunks with 2 context lines.
 */
export function formatUnifiedDiff(
  filePath: string,
  original: string,
  fixed: string,
  contextLines = 2
): string {
  const normBefore = original.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const normAfter = fixed.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (normBefore === normAfter) return "";

  const normPath = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const oldLines = normBefore.split("\n");
  const newLines = normAfter.split("\n");
  if (normBefore.endsWith("\n")) oldLines.pop();
  if (normAfter.endsWith("\n")) newLines.pop();

  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);
  const m = midOld.length;
  const n = midNew.length;
  const ops: DiffOp[] = [];

  for (let i = 0; i < prefix; i += 1) {
    ops.push({ kind: "equal", text: oldLines[i]!, oldLine: i + 1, newLine: i + 1 });
  }

  if (m * n <= 160_000) {
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      const row = dp[i]!;
      const nextRow = dp[i + 1]!;
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midOld[i] === midNew[j]) {
          row[j] = nextRow[j + 1]! + 1;
        } else {
          row[j] = row[j + 1]! >= nextRow[j]! ? row[j + 1]! : nextRow[j]!;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        ops.push({ kind: "equal", text: midOld[i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        i += 1;
        j += 1;
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
        ops.push({ kind: "delete", text: midOld[i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        i += 1;
      } else {
        ops.push({ kind: "insert", text: midNew[j]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        j += 1;
      }
    }
    while (i < m) {
      ops.push({ kind: "delete", text: midOld[i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      i += 1;
    }
    while (j < n) {
      ops.push({ kind: "insert", text: midNew[j]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      j += 1;
    }
  } else {
    for (let i = 0; i < m; i += 1) {
      ops.push({ kind: "delete", text: midOld[i]!, oldLine: prefix + i + 1, newLine: prefix + 1 });
    }
    for (let j = 0; j < n; j += 1) {
      ops.push({ kind: "insert", text: midNew[j]!, oldLine: prefix + m + 1, newLine: prefix + j + 1 });
    }
  }

  for (let s = 0; s < suffix; s += 1) {
    const oi = oldLines.length - suffix + s;
    const ni = newLines.length - suffix + s;
    ops.push({ kind: "equal", text: oldLines[oi]!, oldLine: oi + 1, newLine: ni + 1 });
  }

  const changeIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx]!.kind !== "equal") changeIndices.push(idx);
  }
  if (changeIndices.length === 0) return "";

  const hunks: Array<{ start: number; end: number }> = [];
  for (const ci of changeIndices) {
    const start = ci - contextLines > 0 ? ci - contextLines : 0;
    const end = ci + contextLines < ops.length - 1 ? ci + contextLines : ops.length - 1;
    const prev = hunks[hunks.length - 1];
    if (prev && start <= prev.end + 1) prev.end = end;
    else hunks.push({ start, end });
  }

  const out: string[] = [`--- a/${normPath}`, `+++ b/${normPath}`];
  for (const hunk of hunks) {
    const slice = ops.slice(hunk.start, hunk.end + 1);
    const oldStart = slice[0]!.oldLine;
    const newStart = slice[0]!.newLine;
    const oldCount = slice.filter((o) => o.kind !== "insert").length;
    const newCount = slice.filter((o) => o.kind !== "delete").length;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      const ch = op.kind === "delete" ? "-" : op.kind === "insert" ? "+" : " ";
      out.push(`${ch}${op.text}`);
    }
  }
  return `${out.join("\n")}\n`;
}

function tryFixFindingLine(
  finding: FinancialCodeFinding,
  line: string,
  filePath: string,
  currency: SupportedCurrencyCode
): {
  readonly fixedLine?: string;
  readonly neededSymbol?: string;
  readonly skipReason?: string;
} {
  // FIN-004: SQL float columns on financial fields -> BIGINT
  if (finding.ruleId === "FIN-004") {
    if (!isSqlFile(filePath)) {
      return { skipReason: "FIN-004 auto-fix applies strictly to .sql DDL files." };
    }
    const fixedLine = line.replace(FIN_004_SQL_TYPE_GLOBAL_RE, "$1BIGINT");
    if (fixedLine === line) {
      return { skipReason: "Could not safely isolate SQL floating-point financial column definition." };
    }
    return { fixedLine };
  }

  // FIN-002: JS/TS simple single-arg parseFloat(expr) -> parseDecimalToMinorUnits(String(expr), currency)
  if (finding.ruleId === "FIN-002") {
    if (!isJsOrTsFile(filePath)) {
      return { skipReason: "FIN-002 auto-fix supports TS/JS files only (use decimal.Decimal in Python)." };
    }
    if (/\bNumber\s*\(/.test(line) && !/\bparseFloat\s*\(/.test(line)) {
      return { skipReason: "Number() conversion may intentionally expect a number; refactor manually to BigInt minor units." };
    }
    if (line.includes("parseDecimalToMinorUnits(")) {
      return { skipReason: "Already migrated to parseDecimalToMinorUnits()." };
    }
    const pfIdx = line.indexOf("parseFloat(");
    if (pfIdx < 0) {
      return { skipReason: "Ambiguous FIN-002 float parse; refactor manually to parseDecimalToMinorUnits()." };
    }
    const openParen = pfIdx + "parseFloat".length;
    const closeParen = findMatchingCloseParen(line, openParen);
    if (closeParen < 0) {
      return { skipReason: "Unbalanced parseFloat() parentheses on line." };
    }
    const inner = line.slice(openParen + 1, closeParen).trim();
    if (!inner || hasTopLevelComma(inner) || /=>|function\b/.test(inner)) {
      return { skipReason: "Complex parseFloat() argument; refactor manually." };
    }
    const beforeCall = line.slice(0, pfIdx);
    const afterCall = line.slice(closeParen + 1);
    // Avoid breaking compound arithmetic like parseFloat(x) * 1.18 (would become MoneyMinor * 1.18!).
    if (/^\s*(?:\*|\/|\+|-|\*\*)/.test(afterCall) || /(?:\*|\/|\+|-)\s*$/.test(beforeCall)) {
      return { skipReason: "Compound arithmetic with parseFloat(); refactor manually to pure BigInt." };
    }
    // Strip explicit `: number` annotation on simple variable declarations so rewritten code typechecks.
    const cleanBefore = beforeCall.replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*number(\s*=)/, "$1$2");
    const fixedLine = `${cleanBefore}parseDecimalToMinorUnits(String(${inner}), "${currency}")${afterCall}`;
    return { fixedLine, neededSymbol: "parseDecimalToMinorUnits" };
  }

  // FIN-007: JS/TS simple CSV template literal interpolation -> sanitizeCsvTextCell(String(expr))
  if (finding.ruleId === "FIN-007") {
    if (!isJsOrTsFile(filePath)) {
      return { skipReason: "FIN-007 auto-fix supports TS/JS template literals only." };
    }
    const m = FIN_007_CSV_TPL_RE.exec(line);
    if (!m) {
      return { skipReason: "Complex CSV serialization expression; wrap cells with sanitizeCsvTextCell() manually." };
    }
    const prefix = m[1]!;
    const body = m[3]!;
    const suffix = m[4]!;
    const parts = body.split(",").map((p) => p.trim());
    if (parts.length < 2) {
      return { skipReason: "Template literal does not contain comma-separated interpolations." };
    }
    let changedAny = false;
    const rewrittenParts: string[] = [];
    for (const part of parts) {
      if (part.includes("sanitizeCsvTextCell(") || part.includes("sanitizeCsvCell(")) {
        rewrittenParts.push(part);
        continue;
      }
      const im = SIMPLE_INTERPOLATION_RE.exec(part);
      if (!im) {
        return { skipReason: "Template literal segment contains complex expression; sanitize manually." };
      }
      changedAny = true;
      rewrittenParts.push(`\${sanitizeCsvTextCell(String(${im[1]!}))}`);
    }
    if (!changedAny) {
      return { skipReason: "All CSV template interpolations are already sanitized." };
    }
    return {
      fixedLine: `${prefix}\`${rewrittenParts.join(",")}\`${suffix}`,
      neededSymbol: "sanitizeCsvTextCell",
    };
  }

  // FIN-008: JS/TS single-arg JSON.stringify(expr) -> BigInt-safe replacer
  if (finding.ruleId === "FIN-008") {
    if (!isJsOrTsFile(filePath)) {
      return { skipReason: "FIN-008 auto-fix supports TS/JS files only." };
    }
    const callIdx = line.indexOf("JSON.stringify(");
    if (callIdx < 0) {
      return { skipReason: "Multi-line or aliased JSON.stringify call; add BigInt replacer manually." };
    }
    const openParen = callIdx + "JSON.stringify".length;
    const closeParen = findMatchingCloseParen(line, openParen);
    if (closeParen < 0) {
      return { skipReason: "Multi-line JSON.stringify() call; add BigInt replacer manually." };
    }
    const inner = line.slice(openParen + 1, closeParen).trim();
    if (!inner || hasTopLevelComma(inner)) {
      return { skipReason: "JSON.stringify() already has a replacer/space argument or empty args." };
    }
    const fixedLine = `${line.slice(0, openParen + 1)}${inner}, ${BIGINT_REPLACER_SNIPPET}${line.slice(closeParen)}`;
    return { fixedLine };
  }

  return {
    skipReason: MANUAL_REASON_BY_RULE[finding.ruleId] ?? `No automatic codemod available for ${finding.ruleId}.`,
  };
}

/**
 * Applies provably safe deterministic codemods (FIN-004, FIN-002, FIN-007, FIN-008)
 * to a single source file while honoring inline suppressions and preserving line endings.
 */
export function autoFixFinancialSource(
  source: string,
  filePath: string,
  options?: AutoFixOptions
): AutoFixFileResult {
  const normalizedPath = filePath.replace(/\\/g, "/");
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const currency = resolveCurrency(options?.currency);
  const enabledRules =
    options?.onlyRules && options.onlyRules.length > 0
      ? new Set(options.onlyRules.map((r) => r.trim().toUpperCase()).filter(Boolean))
      : DEFAULT_FIXABLE_RULES;

  const initialFindings = scanFinancialSource(source, normalizedPath, {
    ignoreRules: options?.ignoreRules,
  });

  if (initialFindings.length === 0) {
    return {
      filePath: normalizedPath,
      changed: false,
      originalSource: source,
      fixedSource: source,
      appliedCount: 0,
      appliedFixes: [],
      remainingFindings: [],
      manualFindings: [],
      skippedReasons: [],
      unifiedDiff: "",
    };
  }

  const lines = source.split(/\r?\n/);
  const appliedFixes: AutoFixAppliedChange[] = [];
  const manualFindings: FinancialCodeFinding[] = [];
  const skippedReasons: string[] = [];
  const neededImports: string[] = [];
  const touchedLines = new Set<number>();

  for (const finding of initialFindings) {
    if (!enabledRules.has(finding.ruleId)) {
      manualFindings.push(finding);
      skippedReasons.push(
        `${finding.ruleId}:${finding.line}: ${MANUAL_REASON_BY_RULE[finding.ruleId] ?? "Rule excluded from auto-fix."}`
      );
      continue;
    }

    if (touchedLines.has(finding.line)) {
      manualFindings.push(finding);
      skippedReasons.push(`${finding.ruleId}:${finding.line}: Line already modified by another fix; review manually.`);
      continue;
    }

    const idx = finding.line - 1;
    const before = lines[idx];
    if (before === undefined) continue;

    const attempt = tryFixFindingLine(finding, before, normalizedPath, currency);
    if (attempt.fixedLine !== undefined && attempt.fixedLine !== before) {
      lines[idx] = attempt.fixedLine;
      touchedLines.add(finding.line);
      appliedFixes.push({
        ruleId: finding.ruleId,
        line: finding.line,
        before: before.trim(),
        after: attempt.fixedLine.trim(),
      });
      if (attempt.neededSymbol && !neededImports.includes(attempt.neededSymbol)) {
        neededImports.push(attempt.neededSymbol);
      }
    } else {
      manualFindings.push(finding);
      skippedReasons.push(`${finding.ruleId}:${finding.line}: ${attempt.skipReason ?? "Requires manual fix."}`);
    }
  }

  if (appliedFixes.length === 0) {
    return {
      filePath: normalizedPath,
      changed: false,
      originalSource: source,
      fixedSource: source,
      appliedCount: 0,
      appliedFixes: [],
      remainingFindings: initialFindings,
      manualFindings,
      skippedReasons,
      unifiedDiff: "",
    };
  }

  let fixedSource = lines.join(eol);
  if (neededImports.length > 0 && isJsOrTsFile(normalizedPath)) {
    fixedSource = ensureSuranyxImports(fixedSource, normalizedPath, neededImports);
  }

  const remainingFindings = scanFinancialSource(fixedSource, normalizedPath, {
    ignoreRules: options?.ignoreRules,
  });

  // Safety rollback: never emit a rewrite that increases findings for any rule.
  const preCounts = new Map<string, number>();
  for (const f of initialFindings) preCounts.set(f.ruleId, (preCounts.get(f.ruleId) ?? 0) + 1);
  const postCounts = new Map<string, number>();
  for (const f of remainingFindings) postCounts.set(f.ruleId, (postCounts.get(f.ruleId) ?? 0) + 1);
  for (const [ruleId, count] of postCounts.entries()) {
    if (count > (preCounts.get(ruleId) ?? 0)) {
      return {
        filePath: normalizedPath,
        changed: false,
        originalSource: source,
        fixedSource: source,
        appliedCount: 0,
        appliedFixes: [],
        remainingFindings: initialFindings,
        manualFindings: initialFindings,
        skippedReasons: [
          ...skippedReasons,
          `${ruleId}: Safety rollback — auto-fix would introduce additional ${ruleId} finding(s).`,
        ],
        unifiedDiff: "",
      };
    }
  }

  const unifiedDiff = formatUnifiedDiff(normalizedPath, source, fixedSource);

  return {
    filePath: normalizedPath,
    changed: fixedSource !== source,
    originalSource: source,
    fixedSource,
    appliedCount: appliedFixes.length,
    appliedFixes,
    remainingFindings,
    manualFindings,
    skippedReasons,
    unifiedDiff,
  };
}

/**
 * Runs deterministic auto-fixes across sorted source files and combines unified diffs.
 */
export function autoFixFinancialFiles(
  files: readonly AutoFixSourceInput[],
  options?: AutoFixOptions
): AutoFixBatchResult {
  const sorted = [...files].sort((a, b) => {
    const ap = a.filePath.replace(/\\/g, "/");
    const bp = b.filePath.replace(/\\/g, "/");
    return ap < bp ? -1 : ap > bp ? 1 : 0;
  });

  const results = sorted.map((file) => autoFixFinancialSource(file.content, file.filePath, options));
  const filesChanged = results.filter((r) => r.changed).length;
  const totalAppliedFixes = results.reduce((sum, r) => sum + r.appliedCount, 0);
  const totalManualFindings = results.reduce((sum, r) => sum + r.manualFindings.length, 0);
  const combinedDiff = results
    .map((r) => r.unifiedDiff)
    .filter(Boolean)
    .join("");

  return {
    filesScanned: sorted.length,
    filesChanged,
    totalAppliedFixes,
    totalManualFindings,
    results,
    combinedDiff,
  };
}
