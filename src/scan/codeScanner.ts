/**
 * @suranyx/ledger-core/scan — Browser-Safe Deterministic Financial Code Bug Scanner
 *
 * Strictly zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero runtime dependencies.
 *
 * Preserves exact 1-based line & column numbers while stripping code comments
 * (keeping string literals intact) and honoring inline `suranyx-ignore` and
 * `suranyx-ignore-next-line` suppressions.
 */

import {
  FINANCIAL_SCAN_RULES_BY_ID,
  type ScanLanguage,
  type ScanRuleId,
  type ScanSeverity,
} from "./rules.js";

export interface FinancialCodeFinding {
  readonly ruleId: ScanRuleId;
  readonly severity: ScanSeverity;
  readonly title: string;
  readonly filePath: string;
  readonly line: number;
  readonly column: number;
  readonly snippet: string;
  readonly message: string;
  readonly fix: string;
  readonly docsAnchor: string;
}

export interface FinancialCodeScanOptions {
  readonly ignoreRules?: readonly string[];
}

export interface ScanSourceFileInput {
  readonly filePath: string;
  readonly content: string;
}

export interface FinancialCodeScanReport {
  readonly filesScanned: number;
  readonly totalFindings: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly suppressedCount: number;
  readonly passedStrict: boolean;
  readonly byRule: Readonly<Record<string, number>>;
  readonly findings: readonly FinancialCodeFinding[];
}

const FIN_IDENT_SRC =
  "(?:price|amount|total|subtotal|balance|fee|tax|vat|gst|discount|refund|payout|salary|revenue|cost|invoice|ledger|credit|debit|money|cents|paise|pence|currency|rate|net|gross)";

const FIN_IDENT_RE = new RegExp(`\\b\\w*${FIN_IDENT_SRC}\\w*\\b`, "i");
const FIN_FLOAT_MUL_DIV_RE = new RegExp(
  `(?:\\b\\w*${FIN_IDENT_SRC}\\w*\\s*(?:\\*|/|\\*=|/=)\\s*\\d+\\.\\d+|\\b\\d+\\.\\d+\\s*\\*\\s*\\w*${FIN_IDENT_SRC}\\w*|\\b(?:parseFloat|Number|float)\\s*\\([^\\n)]{0,120}${FIN_IDENT_SRC}[^\\n)]{0,120}\\)\\s*(?:\\*|/)\\s*\\d+\\.\\d+|\\b\\w*${FIN_IDENT_SRC}\\w*\\s*(?::\\s*[\\w<>|&\\[\\]]+\\s*)?=\\s*(?:parseFloat|Number|float)\\s*\\([^\\n)]{0,120}\\)\\s*(?:\\*|/)\\s*\\d+\\.\\d+|\\b\\w*${FIN_IDENT_SRC}\\w*\\s*(?::\\s*[\\w<>|&\\[\\]]+\\s*)?=\\s*\\d+\\.\\d+\\s*\\*\\s*(?:parseFloat|Number|float)\\s*\\([^\\n)]{0,120}\\))`,
  "i"
);
const FIN_DIV_INT_RE = new RegExp(
  `\\b\\w*${FIN_IDENT_SRC}\\w*\\s*/\\s*(?:[2-9]|1[0-9]|100|1000)\\b`,
  "i"
);
const CLASSIC_FLOAT_TRAP_RE = /\b0\.1\s*\+\s*0\.2\b|\b0\.2\s*\+\s*0\.1\b/;
const FIN_PARSE_FLOAT_RE = new RegExp(
  `(?:\\b(?:parseFloat|Number|float)\\s*\\([^\\n)]{0,120}${FIN_IDENT_SRC}[^\\n)]{0,120}\\)|\\b\\w*${FIN_IDENT_SRC}\\w*\\s*(?::\\s*[\\w<>|&\\[\\]]+\\s*)?=\\s*(?:parseFloat|Number|float)\\s*\\([^\\n)]{0,120}\\))`,
  "i"
);
const FIN_MATH_ROUND_RE = new RegExp(
  `\\bMath\\.(?:round|floor|ceil)\\s*\\([^\\n)]{0,140}${FIN_IDENT_SRC}[^\\n)]{0,140}\\)`,
  "i"
);
const FIN_TO_FIXED_RE = new RegExp(
  `(?:\\b\\w*${FIN_IDENT_SRC}\\w*\\s*\\.\\s*toFixed\\s*\\(|\\([^\\n)]{0,120}${FIN_IDENT_SRC}[^\\n)]{0,120}\\)\\s*\\.\\s*toFixed\\s*\\()`,
  "i"
);
const SQL_FLOAT_COL_RE = new RegExp(
  `\\b["\`\\[]?\\w*(?:amount|price|balance|fee|tax|total|debit|credit|salary|revenue|subtotal|discount|refund|payout|gross|net)\\w*["\`\\]]?\\s+(?:DOUBLE\\s+PRECISION|DOUBLE|FLOAT\\d*|REAL)\\b`,
  "i"
);
const SQL_MUTATE_LEDGER_RE =
  /\b(?:UPDATE\s+(?:["`[\]\w.]+\.)?(?:ledger|journal_entries|ledger_entries|audit_log)\b|DELETE\s+FROM\s+(?:["`[\]\w.]+\.)?(?:ledger|journal_entries|ledger_entries|audit_log)\b)/i;
const PAYMENT_MUTATION_RE =
  /\b(?:stripe\s*\.\s*(?:charges|paymentIntents|payment_intents|refunds|transfers|payouts)\s*\.\s*create|razorpay\s*\.\s*(?:orders\s*\.\s*create|payments\s*\.\s*refund)|stripe\s*\.\s*(?:Charge|PaymentIntent|Refund|Transfer|Payout)\s*\.\s*create)\s*\(/;
const IDEMPOTENCY_RE = /\bidempotency[_]?key\b/i;
const RAW_CSV_JOIN_RE = new RegExp(
  `(?:\\.map\\([^\\n]{0,120}(?:${FIN_IDENT_SRC}|csv|row|cell)[^\\n]{0,120}\\)[^\\n]{0,40}\\.join\\s*\\(\\s*["'],["']\\s*\\)|\\bcsv\\w*\\s*\\+=[^\\n]*(?:${FIN_IDENT_SRC}|\\$\\{|%s)|\\b\\w*csv\\w*\\s*(?::\\s*string\\s*)?=\\s*\`[^\`]*\\$\\{[^}]*\\}\\s*,\\s*\\$\\{[^}]*\\}|f["'][^"']*\\{[^}]*(?:${FIN_IDENT_SRC}|vendor|note|desc)[^}]*\\}\\s*,\\s*\\{)`,
  "i"
);
const CSV_SAFE_GUARD_RE = /\b(?:sanitizeCsvTextCell|sanitizeCsvCell|serializeRfc4180Csv|csvEscape|escapeCsv)\b/i;
const JSON_STRINGIFY_CALL_RE = /\bJSON\.stringify\s*\(/;
const BIGINT_FIELD_RE = /\b(?:\w*(?:Minor|Paise|Cents|Pence)\b|BigInt\s*\()/;
const PROMPT_LLM_MATH_RE =
  /(?:calculate|compute|sum\s+up|add\s+up|total\s+up)\s+(?:the\s+)?(?:[a-z]+\s+){0,3}(?:invoice|tax|vat|gst|refund|total|subtotal|balance|payout|discount|fee|amount)/i;
const SQL_SUM_FIN_RE =
  /\bSUM\s*\(\s*(?:[\w."`[\]]*(?:amount|total|balance|subtotal|revenue|cost|fee|tax|gross|net|price)[\w."`[\]]*)\s*\)/i;
const CURRENCY_SCOPE_RE = /\bGROUP\s+BY\b[\s\S]{0,80}\bcurrency\b|\bWHERE\b[\s\S]{0,120}\bcurrency\s*=/i;

const IGNORE_CURRENT_RE = /suranyx-ignore(?!-next-line)\s+([A-Z0-9_,\s-]+)/i;
const IGNORE_NEXT_RE = /suranyx-ignore-next-line\s+([A-Z0-9_,\s-]+)/i;

function detectLanguage(filePath: string): ScanLanguage | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts") || lower.endsWith(".cts")) return "ts";
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return "js";
  if (lower.endsWith(".py")) return "py";
  if (lower.endsWith(".sql")) return "sql";
  return null;
}

interface ParsedIgnoreMap {
  readonly sameLine: Map<number, Set<string>>;
  readonly nextLine: Map<number, Set<string>>;
}

function parseIgnoreTokenSet(raw: string): Set<string> {
  const out = new Set<string>();
  const matches = raw.toUpperCase().match(/\b(?:FIN-\d{3}|ALL)\b/g);
  if (matches) {
    for (const token of matches) out.add(token);
  }
  return out;
}

function recordIgnoreDirective(
  commentText: string,
  lineNum: number,
  ignores: ParsedIgnoreMap
): void {
  const nextMatch = IGNORE_NEXT_RE.exec(commentText);
  if (nextMatch?.[1]) {
    const tokens = parseIgnoreTokenSet(nextMatch[1]);
    if (tokens.size > 0) {
      const targetLine = lineNum + 1;
      const set = ignores.nextLine.get(targetLine) ?? new Set<string>();
      for (const t of tokens) set.add(t);
      ignores.nextLine.set(targetLine, set);
    }
  }
  const curMatch = IGNORE_CURRENT_RE.exec(commentText);
  if (curMatch?.[1]) {
    const tokens = parseIgnoreTokenSet(curMatch[1]);
    if (tokens.size > 0) {
      const set = ignores.sameLine.get(lineNum) ?? new Set<string>();
      for (const t of tokens) set.add(t);
      ignores.sameLine.set(lineNum, set);
    }
  }
}

/**
 * Strips comments while replacing comment characters with spaces (preserving `\n`)
 * so every 1-based line and column coordinate stays exact. String literals stay intact
 * so SQL/LLM prompts inside quotes are still inspectable while commented code is skipped.
 */
function stripCommentsPreservingLayout(
  source: string,
  lang: ScanLanguage
): { readonly code: string; readonly ignores: ParsedIgnoreMap } {
  const ignores: ParsedIgnoreMap = { sameLine: new Map(), nextLine: new Map() };
  const out: string[] = [];
  let i = 0;
  let line = 1;
  const len = source.length;

  while (i < len) {
    const ch = source[i]!;
    const next = i + 1 < len ? source[i + 1]! : "";

    // String literals (skip comment markers inside strings)
    if (ch === '"' || ch === "'" || (ch === "`" && (lang === "ts" || lang === "js"))) {
      const quote = ch;
      out.push(ch);
      i += 1;
      while (i < len) {
        const sc = source[i]!;
        out.push(sc);
        if (sc === "\n") line += 1;
        if (sc === "\\" && i + 1 < len) {
          i += 1;
          out.push(source[i]!);
          if (source[i] === "\n") line += 1;
          i += 1;
          continue;
        }
        i += 1;
        if (sc === quote) break;
      }
      continue;
    }

    // JS/TS/SQL line comments
    if ((lang === "ts" || lang === "js") && ch === "/" && next === "/") {
      const start = i;
      while (i < len && source[i] !== "\n") {
        out.push(" ");
        i += 1;
      }
      recordIgnoreDirective(source.slice(start, i), line, ignores);
      continue;
    }

    // SQL -- line comment
    if (lang === "sql" && ch === "-" && next === "-") {
      const start = i;
      while (i < len && source[i] !== "\n") {
        out.push(" ");
        i += 1;
      }
      recordIgnoreDirective(source.slice(start, i), line, ignores);
      continue;
    }

    // Python # line comment
    if (lang === "py" && ch === "#") {
      const start = i;
      while (i < len && source[i] !== "\n") {
        out.push(" ");
        i += 1;
      }
      recordIgnoreDirective(source.slice(start, i), line, ignores);
      continue;
    }

    // Block comment /* ... */ (JS/TS/SQL)
    if ((lang === "ts" || lang === "js" || lang === "sql") && ch === "/" && next === "*") {
      const start = i;
      const startLine = line;
      out.push(" ", " ");
      i += 2;
      while (i < len) {
        const bc = source[i]!;
        const bn = i + 1 < len ? source[i + 1]! : "";
        if (bc === "\n") {
          out.push("\n");
          line += 1;
          i += 1;
          continue;
        }
        out.push(" ");
        i += 1;
        if (bc === "*" && bn === "/") {
          out.push(" ");
          i += 1;
          break;
        }
      }
      recordIgnoreDirective(source.slice(start, i), startLine, ignores);
      continue;
    }

    out.push(ch);
    if (ch === "\n") line += 1;
    i += 1;
  }

  return { code: out.join(""), ignores };
}

function isSuppressed(
  lineNum: number,
  ruleId: ScanRuleId,
  ignores: ParsedIgnoreMap,
  globalIgnore: ReadonlySet<string>
): boolean {
  if (globalIgnore.has(ruleId) || globalIgnore.has("ALL")) return true;
  const same = ignores.sameLine.get(lineNum);
  if (same && (same.has(ruleId) || same.has("ALL"))) return true;
  const next = ignores.nextLine.get(lineNum);
  if (next && (next.has(ruleId) || next.has("ALL"))) return true;
  return false;
}

function extractBalancedWindow(text: string, startIdx: number, maxLen = 600): string {
  const limit = startIdx + maxLen < text.length ? startIdx + maxLen : text.length;
  let depth = 0;
  let started = false;
  for (let i = startIdx; i < limit; i += 1) {
    const ch = text[i]!;
    if (ch === "(") {
      depth += 1;
      started = true;
    } else if (ch === ")") {
      depth -= 1;
      if (started && depth === 0) {
        return text.slice(startIdx, i + 1);
      }
    }
  }
  return text.slice(startIdx, limit);
}

function scanSingleFileInternal(
  source: string,
  filePath: string,
  globalIgnore: ReadonlySet<string>
): { readonly findings: FinancialCodeFinding[]; readonly suppressedCount: number } {
  const lang = detectLanguage(filePath);
  if (!lang) return { findings: [], suppressedCount: 0 };

  const normalizedPath = filePath.replace(/\\/g, "/");
  const { code, ignores } = stripCommentsPreservingLayout(source, lang);
  const rawLines = source.split(/\r?\n/);
  const codeLines = code.split(/\r?\n/);
  const findings: FinancialCodeFinding[] = [];
  let suppressedCount = 0;
  const seenKeys = new Set<string>();

  const pushFinding = (ruleId: ScanRuleId, lineNum: number, column: number, message?: string) => {
    const dedupeKey = `${ruleId}:${lineNum}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    if (isSuppressed(lineNum, ruleId, ignores, globalIgnore)) {
      suppressedCount += 1;
      return;
    }
    const rule = FINANCIAL_SCAN_RULES_BY_ID[ruleId];
    const snippet = (rawLines[lineNum - 1] ?? "").trim().slice(0, 140);
    findings.push({
      ruleId,
      severity: rule.severity,
      title: rule.title,
      filePath: normalizedPath,
      line: lineNum,
      column: column > 0 ? column : 1,
      snippet,
      message: message ?? rule.shortDescription,
      fix: rule.fix,
      docsAnchor: rule.docsAnchor,
    });
  };

  for (let idx = 0; idx < codeLines.length; idx += 1) {
    const lineNum = idx + 1;
    const lineText = codeLines[idx] ?? "";
    if (!lineText.trim()) continue;

    // FIN-001: Floating-point math on financial identifiers / 0.1 + 0.2
    if (lang === "ts" || lang === "js" || lang === "py") {
      const mTrap = CLASSIC_FLOAT_TRAP_RE.exec(lineText);
      const mFloatOp = FIN_FLOAT_MUL_DIV_RE.exec(lineText);
      const mDiv = !/\/\s*\d+n\b/.test(lineText) ? FIN_DIV_INT_RE.exec(lineText) : null;
      const hit = mTrap ?? mFloatOp ?? mDiv;
      if (hit && !/\bBigInt\b/.test(lineText)) {
        pushFinding(
          "FIN-001",
          lineNum,
          hit.index + 1,
          `Potential IEEE-754 floating-point math (${hit[0].trim()}) on a financial value.`
        );
      }
    }

    // FIN-002: parseFloat / Number / float on financial values
    if (lang === "ts" || lang === "js" || lang === "py") {
      const m = FIN_PARSE_FLOAT_RE.exec(lineText);
      if (m) {
        pushFinding(
          "FIN-002",
          lineNum,
          m.index + 1,
          `Float parser (${m[0].trim().slice(0, 48)}) converts monetary input into a binary float.`
        );
      }
    }

    // FIN-003: Math.round/floor/ceil or .toFixed() on financial values
    if (lang === "ts" || lang === "js" || lang === "py") {
      const mRound = FIN_MATH_ROUND_RE.exec(lineText);
      const mFixed = FIN_TO_FIXED_RE.exec(lineText);
      const hit = mRound ?? mFixed;
      if (hit) {
        pushFinding(
          "FIN-003",
          lineNum,
          hit.index + 1,
          `Lossy rounding/formatting (${hit[0].trim().slice(0, 48)}) applied to a monetary expression.`
        );
      }
    }

    // FIN-004: SQL FLOAT / DOUBLE / REAL money columns
    if (lang === "sql" || lang === "ts" || lang === "py") {
      const m = SQL_FLOAT_COL_RE.exec(lineText);
      if (m) {
        pushFinding(
          "FIN-004",
          lineNum,
          m.index + 1,
          `Approximate floating-point SQL column (${m[0].trim()}) used for financial storage.`
        );
      }
    }

    // FIN-005: Mutable UPDATE / DELETE FROM on ledger/audit tables
    if (lang === "sql" || lang === "ts" || lang === "py") {
      const m = SQL_MUTATE_LEDGER_RE.exec(lineText);
      if (m) {
        pushFinding(
          "FIN-005",
          lineNum,
          m.index + 1,
          `Mutable SQL statement (${m[0].trim()}) modifies an append-only ledger or audit table.`
        );
      }
    }

    // FIN-006: Payment mutation missing idempotencyKey in call block
    if (lang === "ts" || lang === "js" || lang === "py") {
      const m = PAYMENT_MUTATION_RE.exec(lineText);
      if (m) {
        const lineStartOffset = (() => {
          let off = 0;
          for (let j = 0; j < idx; j += 1) {
            off += (codeLines[j]?.length ?? 0) + 1;
          }
          return off;
        })();
        const callWindow = extractBalancedWindow(code, lineStartOffset + m.index, 650);
        if (!IDEMPOTENCY_RE.test(callWindow)) {
          pushFinding(
            "FIN-006",
            lineNum,
            m.index + 1,
            `Payment mutation (${m[0].trim()}) omits an idempotencyKey / idempotency_key option.`
          );
        }
      }
    }

    // FIN-007: Raw CSV serialization without DDE sanitization
    if (lang === "ts" || lang === "js" || lang === "py") {
      const m = RAW_CSV_JOIN_RE.exec(lineText);
      if (m) {
        const prevLine = idx > 0 ? (codeLines[idx - 1] ?? "") : "";
        const nextLine = idx + 1 < codeLines.length ? (codeLines[idx + 1] ?? "") : "";
        if (!CSV_SAFE_GUARD_RE.test(`${prevLine}\n${lineText}\n${nextLine}`)) {
          pushFinding(
            "FIN-007",
            lineNum,
            m.index + 1,
            "Raw CSV cell interpolation risks Excel/Sheets DDE formula injection."
          );
        }
      }
    }

    // FIN-008: Direct JSON.stringify on BigInt minor-unit fields without replacer
    if (lang === "ts" || lang === "js") {
      const m = JSON_STRINGIFY_CALL_RE.exec(lineText);
      if (m) {
        const argsWindow = extractBalancedWindow(code, (() => {
          let off = 0;
          for (let j = 0; j < idx; j += 1) off += (codeLines[j]?.length ?? 0) + 1;
          return off + m.index;
        })(), 240);
        const hasReplacer = /,\s*(?:\(|function\b|\w+Replacer\b|replacer\b)/.test(argsWindow);
        const prevContext = codeLines.slice(idx > 2 ? idx - 2 : 0, idx + 1).join("\n");
        if (!hasReplacer && !/\.toJSON\s*\(/.test(argsWindow) && BIGINT_FIELD_RE.test(`${prevContext}\n${argsWindow}`)) {
          pushFinding(
            "FIN-008",
            lineNum,
            m.index + 1,
            "JSON.stringify() on BigInt minor-unit field without a replacer throws TypeError at runtime."
          );
        }
      }
    }

    // FIN-009: Prompt asking LLM to calculate money directly
    if (lang === "ts" || lang === "js" || lang === "py") {
      const m = PROMPT_LLM_MATH_RE.exec(lineText);
      if (m) {
        const hasStringDelimiter = /["'`]/.test(lineText) || /\b(?:prompt|system|instruction|content|messages)\b/i.test(lineText);
        const nearby = codeLines.slice(idx > 3 ? idx - 3 : 0, idx + 4).join("\n");
        const hasGuardrail = /\b(?:verifyAgentFinancialOutput|toOpenAITools|toAnthropicTools|toGeminiTools|toVercelAITools|tools)\b/.test(nearby);
        if (hasStringDelimiter && !hasGuardrail) {
          pushFinding(
            "FIN-009",
            lineNum,
            m.index + 1,
            `Prompt asks an LLM to "${m[0].trim()}" directly instead of calling deterministic BigInt tools.`
          );
        }
      }
    }

    // FIN-010: Cross-currency SUM(amount) without GROUP BY currency or currency predicate
    const mSum = SQL_SUM_FIN_RE.exec(lineText);
    if (mSum && (lang === "sql" || /["'`]/.test(lineText) || FIN_IDENT_RE.test(lineText))) {
      const sqlWindow = codeLines.slice(idx, idx + 6).join("\n");
      if (!CURRENCY_SCOPE_RE.test(sqlWindow)) {
        pushFinding(
          "FIN-010",
          lineNum,
          mSum.index + 1,
          `Aggregate ${mSum[0].trim()} lacks GROUP BY currency or a currency filter nearby.`
        );
      }
    }
  }

  return { findings, suppressedCount };
}

/**
 * Scan a single source file string for deterministic financial bugs (`FIN-001`..`FIN-010`).
 */
export function scanFinancialSource(
  source: string,
  filePath: string,
  options?: FinancialCodeScanOptions
): FinancialCodeFinding[] {
  const globalIgnore = new Set((options?.ignoreRules ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean));
  return scanSingleFileInternal(source, filePath, globalIgnore).findings;
}

/**
 * Scan multiple source files and return a consolidated deterministic audit report.
 */
export function scanFinancialFiles(
  files: readonly ScanSourceFileInput[],
  options?: FinancialCodeScanOptions
): FinancialCodeScanReport {
  const globalIgnore = new Set((options?.ignoreRules ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean));
  const sorted = [...files].sort((a, b) => {
    const ap = a.filePath.replace(/\\/g, "/");
    const bp = b.filePath.replace(/\\/g, "/");
    return ap < bp ? -1 : ap > bp ? 1 : 0;
  });

  const findings: FinancialCodeFinding[] = [];
  const byRule: Record<string, number> = {};
  let suppressedCount = 0;

  for (const file of sorted) {
    const res = scanSingleFileInternal(file.content, file.filePath, globalIgnore);
    suppressedCount += res.suppressedCount;
    for (const f of res.findings) {
      findings.push(f);
      byRule[f.ruleId] = (byRule[f.ruleId] ?? 0) + 1;
    }
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;

  return {
    filesScanned: sorted.length,
    totalFindings: findings.length,
    errorCount,
    warningCount,
    suppressedCount,
    passedStrict: errorCount === 0,
    byRule,
    findings,
  };
}
