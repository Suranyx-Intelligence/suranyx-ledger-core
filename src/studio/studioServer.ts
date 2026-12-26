/**
 * @suranyx/ledger-core/studio — Zero-Dependency Hardened Localhost Studio Server
 *
 * Strictly Node built-ins (`node:http`, `node:fs`, `node:path`) only — zero external deps,
 * zero telemetry, zero `Math.*`, zero non-loopback binding.
 *
 * Security invariants:
 *   1. Binds strictly to `127.0.0.1` (refuses `0.0.0.0` or external hosts).
 *   2. DNS-rebinding defense: rejects non-loopback `Host` headers (`403`).
 *   3. Cross-origin defense: rejects foreign `Origin` headers on `POST /api/*` (`403`).
 *   4. Requires `Content-Type: application/json` on `POST /api/*`.
 *   5. Hard-caps request body size at `5 * 1024 * 1024` bytes (`413`).
 *   6. Realpath workspace containment on `/api/scan-workspace` (blocks `..`, symlinks, dotfiles, `.env*`).
 *   7. Strict CSP + `X-Content-Type-Options: nosniff` + `X-Frame-Options: DENY` on HTML responses.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { verifyAgentFinancialOutput, type GuardrailClaimInput, type MonetaryInput } from "../ai/index.js";
import { parseDecimalToMinorUnits } from "../cfir/moneyMinor.js";
import {
  auditFinancialFileContent,
  formatAuditReportMarkdown,
  formatAuditReportText,
} from "../check/index.js";
import {
  GLOBAL_TAX_DISCLAIMER,
  evaluateGlobalTaxScenario,
  formatMoneyMinorExact,
  type GlobalCorporatePreset,
  type GlobalCurrencyCode,
} from "../global/index.js";
import {
  HashChainedLedger,
  exportLedgerToQuickBooksIif,
  exportLedgerToXeroManualJournalCsv,
  generateBalanceSheet,
  generateIncomeStatement,
  generateTrialBalance,
  type HashChainedEntry,
  type HashChainedPostInput,
  type LedgerAccountType,
  type LedgerSide,
} from "../ledger/index.js";
import {
  calculateCashRunway,
  calculateSaasGrowthMetrics,
  type MetricsCurrencyCode,
} from "../metrics/index.js";
import { money } from "../money/index.js";
import {
  generateCheckAuditCertificateHtml,
  generateScanAuditCertificateHtml,
  verifyAuditCertificateHtml,
} from "../report/index.js";
import {
  autoFixFinancialSource,
  formatScanReportMarkdown,
  formatScanReportSarif,
  scanFinancialFiles,
  type ScanSourceFileInput,
  type SupportedCurrencyCode,
} from "../scan/index.js";
import { parseRupeeStringToPaise } from "../tax/index.js";
import { getStudioFixturesPayload } from "./studioFixtures.js";
import { renderStudioHtml } from "./studioHtml.js";

const STUDIO_VERSION = "0.3.0";
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const SCAN_SUPPORTED_EXTS = new Set([
  ".ts", ".tsx", ".mts", ".cts",
  ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".sql",
]);
const SCAN_SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".turbo",
  "coverage", "__pycache__", ".venv", "vendor",
]);
const SCAN_MAX_FILE_BYTES = 1024 * 1024;

const STRICT_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";

export interface StartStudioOptions {
  readonly port?: number;
  readonly host?: string;
  readonly workspaceDir?: string;
}

export interface StudioServerHandle {
  readonly server: http.Server;
  readonly url: string;
  readonly port: number;
  readonly workspaceDir: string;
  readonly close: () => Promise<void>;
}

/**
 * BigInt-safe JSON serializer converting all `bigint` values into decimal strings.
 */
export function serializeBigIntJson(value: unknown, space?: number): string {
  return JSON.stringify(
    value,
    (_key, v) => (typeof v === "bigint" ? v.toString() : v),
    space
  );
}

class StudioHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "StudioHttpError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPathInsideRoot(candidateAbs: string, rootAbs: string): boolean {
  const normRoot = rootAbs.endsWith(path.sep) ? rootAbs : `${rootAbs}${path.sep}`;
  if (process.platform === "win32") {
    const cr = candidateAbs.toLowerCase();
    const rr = rootAbs.toLowerCase();
    const nr = normRoot.toLowerCase();
    return cr === rr || cr.startsWith(nr);
  }
  return candidateAbs === rootAbs || candidateAbs.startsWith(normRoot);
}

function assertLoopbackHost(rawHost: string | undefined): void {
  if (!rawHost) {
    throw new StudioHttpError(403, "Forbidden: missing Host header.");
  }
  const lower = rawHost.trim().toLowerCase();
  const ok =
    lower === "127.0.0.1" ||
    lower === "localhost" ||
    /^127\.0\.0\.1:\d{1,5}$/.test(lower) ||
    /^localhost:\d{1,5}$/.test(lower);
  if (!ok) {
    throw new StudioHttpError(403, "Forbidden: non-loopback Host header rejected (DNS-rebinding defense).");
  }
}

function assertAllowedOrigin(rawOrigin: string | undefined, port: number): void {
  if (!rawOrigin) return;
  const trimmed = rawOrigin.trim().toLowerCase();
  if (
    trimmed !== `http://127.0.0.1:${port}` &&
    trimmed !== `http://localhost:${port}`
  ) {
    throw new StudioHttpError(403, "Forbidden: cross-origin POST request rejected.");
  }
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    return Promise.reject(new StudioHttpError(415, "Content-Type must be application/json."));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        reject(new StudioHttpError(413, `Request payload exceeds ${MAX_BODY_BYTES} byte limit.`));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        resolve({});
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        reject(new StudioHttpError(400, "Malformed JSON request body."));
        return;
      }
      if (!isRecord(parsed)) {
        reject(new StudioHttpError(400, "JSON request body must be an object."));
        return;
      }
      resolve(parsed);
    });

    req.on("error", () => {
      if (settled) return;
      settled = true;
      reject(new StudioHttpError(400, "Failed to read request body."));
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = serializeBigIntJson(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  });
  res.end(body);
}

/**
 * Deterministically walks `workspaceDir` (canonical realpath containment) skipping
 * `.env*`, dotfiles, heavy build dirs, minified/declaration files, and files `> 1 MB`.
 */
export function scanWorkspaceDirectory(
  workspaceDir: string,
  options?: { readonly ignoreRules?: readonly string[]; readonly maxFiles?: number; readonly subPath?: string }
): ReturnType<typeof scanFinancialFiles> {
  const realRoot = fs.realpathSync(path.resolve(workspaceDir));
  let scanRoot = realRoot;

  if (options?.subPath !== undefined && options.subPath.trim() !== "") {
    const rawSub = options.subPath.trim();
    if (rawSub.includes("\0") || rawSub.includes("..") || path.isAbsolute(rawSub)) {
      throw new StudioHttpError(403, "Forbidden: subPath escapes workspace root.");
    }
    const candidate = path.resolve(realRoot, rawSub);
    if (!isPathInsideRoot(candidate, realRoot) || !fs.existsSync(candidate)) {
      throw new StudioHttpError(403, "Forbidden: invalid or out-of-workspace subPath.");
    }
    const realCandidate = fs.realpathSync(candidate);
    if (!isPathInsideRoot(realCandidate, realRoot)) {
      throw new StudioHttpError(403, "Forbidden: symlink subPath escapes workspace root.");
    }
    const base = path.basename(realCandidate);
    if (base.startsWith(".") || base.toLowerCase().startsWith(".env")) {
      throw new StudioHttpError(403, "Forbidden: dotfiles and .env files cannot be scanned.");
    }
    scanRoot = realCandidate;
  }

  const maxFiles =
    typeof options?.maxFiles === "number" && Number.isInteger(options.maxFiles) && options.maxFiles >= 1 && options.maxFiles <= 20_000
      ? options.maxFiles
      : 2000;

  const collected: ScanSourceFileInput[] = [];
  const visit = (absPath: string): void => {
    if (collected.length >= maxFiles) return;
    let lstat: fs.Stats;
    try {
      lstat = fs.lstatSync(absPath);
    } catch {
      return;
    }
    if (lstat.isSymbolicLink()) {
      let resolved: string;
      try {
        resolved = fs.realpathSync(absPath);
      } catch {
        return;
      }
      if (!isPathInsideRoot(resolved, realRoot)) return;
    }
    const base = path.basename(absPath);
    if (base.startsWith(".") || base.toLowerCase().startsWith(".env")) return;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      if (SCAN_SKIP_DIRS.has(base)) return;
      let entries: string[];
      try {
        entries = fs.readdirSync(absPath).sort();
      } catch {
        return;
      }
      for (const entry of entries) {
        if (collected.length >= maxFiles) break;
        visit(path.join(absPath, entry));
      }
      return;
    }
    if (!stat.isFile() || stat.size > SCAN_MAX_FILE_BYTES) return;
    const lower = absPath.toLowerCase();
    if (lower.endsWith(".min.js") || lower.endsWith(".d.ts")) return;
    if (!SCAN_SUPPORTED_EXTS.has(path.extname(lower))) return;

    let realFile: string;
    try {
      realFile = fs.realpathSync(absPath);
    } catch {
      return;
    }
    if (!isPathInsideRoot(realFile, realRoot)) return;

    let content = "";
    try {
      content = fs.readFileSync(realFile, "utf8");
    } catch {
      return;
    }
    const rel = path.relative(realRoot, realFile).replace(/\\/g, "/");
    collected.push({ filePath: rel || base, content });
  };

  visit(scanRoot);
  return scanFinancialFiles(collected, { ignoreRules: options?.ignoreRules });
}

function parseMajorToMinorSafe(raw: unknown, fallback = "0"): bigint {
  const s = typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
  const cleaned = s.replace(/[,\s]/g, "").replace(/^\$/, "");
  if (!/^\d+(?:\.\d{0,2})?$/.test(cleaned)) {
    throw new StudioHttpError(400, `Invalid major decimal amount: "${s}"`);
  }
  const [w = "0", f = ""] = cleaned.split(".");
  return BigInt(w || "0") * 100n + BigInt(f.padEnd(2, "0"));
}

const VALID_STUDIO_CURRENCIES = new Set<GlobalCurrencyCode>([
  "USD", "EUR", "GBP", "INR", "AED", "SGD", "JPY",
]);

function buildValidatedLedgerFromEntries(rawEntries: unknown, defaultCurrency: GlobalCurrencyCode): HashChainedLedger {
  if (!Array.isArray(rawEntries)) {
    throw new StudioHttpError(400, "Parameter 'entries' must be an array.");
  }
  const ledger = new HashChainedLedger();
  const validTypes = new Set<LedgerAccountType>(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]);

  for (let i = 0; i < rawEntries.length; i += 1) {
    const item = rawEntries[i];
    if (!isRecord(item) || !Array.isArray(item.lines)) {
      throw new StudioHttpError(400, `Entry at index ${i} must be an object with a lines array.`);
    }
    const postInput: HashChainedPostInput = {
      idempotencyKey: typeof item.idempotencyKey === "string" && item.idempotencyKey.trim() ? item.idempotencyKey.trim() : `entry-${i + 1}`,
      postedAtIso: typeof item.postedAtIso === "string" && item.postedAtIso.trim() ? item.postedAtIso.trim() : "2026-12-01T00:00:00Z",
      description: typeof item.description === "string" && item.description.trim() ? item.description.trim() : `Entry #${i + 1}`,
      ...(typeof item.reference === "string" && item.reference.trim() ? { reference: item.reference.trim() } : {}),
      lines: item.lines.map((rawLine, li) => {
        if (!isRecord(rawLine)) {
          throw new StudioHttpError(400, `Line ${li + 1} of entry ${i + 1} must be an object.`);
        }
        const acctType = String(rawLine.accountType ?? "ASSET").toUpperCase() as LedgerAccountType;
        const side = String(rawLine.side ?? "").toUpperCase() as LedgerSide;
        const amtStr = String(rawLine.amountMinor ?? "").trim();
        if (!validTypes.has(acctType) || (side !== "DEBIT" && side !== "CREDIT") || !/^\d+$/.test(amtStr)) {
          throw new StudioHttpError(400, `Invalid line ${li + 1} in entry ${i + 1}.`);
        }
        return {
          accountCode: String(rawLine.accountCode ?? "").trim(),
          accountName: String(rawLine.accountName ?? rawLine.accountCode ?? "").trim(),
          accountType: acctType,
          side,
          amountMinor: BigInt(amtStr),
          currency: String(rawLine.currency ?? defaultCurrency).trim().toUpperCase(),
        };
      }),
    };
    try {
      ledger.post(postInput);
    } catch (err) {
      throw new StudioHttpError(400, err instanceof Error ? err.message : "Failed to post ledger entry.");
    }
  }
  return ledger;
}

function handleAutofixRequest(body: Record<string, unknown>) {
  if (typeof body.source !== "string" || !body.source.trim()) {
    throw new StudioHttpError(400, "Parameter 'source' (non-empty string) is required.");
  }
  const filePath =
    typeof body.filePath === "string" && body.filePath.trim() ? body.filePath.trim() : "snippet.ts";
  const ignoreRules = Array.isArray(body.ignoreRules)
    ? body.ignoreRules.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
    : undefined;
  const onlyRules = Array.isArray(body.onlyRules)
    ? body.onlyRules.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
    : undefined;
  const currencyRaw = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : undefined;
  const currency =
    currencyRaw && VALID_STUDIO_CURRENCIES.has(currencyRaw as GlobalCurrencyCode)
      ? (currencyRaw as SupportedCurrencyCode)
      : undefined;

  const result = autoFixFinancialSource(body.source, filePath, {
    ...(ignoreRules ? { ignoreRules } : {}),
    ...(onlyRules ? { onlyRules } : {}),
    ...(currency ? { currency } : {}),
  });
  return {
    filePath: result.filePath,
    changed: result.changed,
    appliedCount: result.appliedCount,
    appliedFixes: result.appliedFixes,
    fixedSource: result.fixedSource,
    unifiedDiff: result.unifiedDiff,
    remainingFindings: result.remainingFindings,
    manualFindings: result.manualFindings,
  };
}

function handleMetricsRequest(body: Record<string, unknown>) {
  const rawCur = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD";
  if (!VALID_STUDIO_CURRENCIES.has(rawCur as GlobalCurrencyCode)) {
    throw new StudioHttpError(400, `Unsupported currency "${rawCur}". Expected one of USD, EUR, GBP, INR, AED, SGD, JPY.`);
  }
  const currency = rawCur as MetricsCurrencyCode;

  const parseField = (val: unknown, label: string, allowNegative: boolean): bigint => {
    if (typeof val !== "string" || !val.trim()) {
      throw new StudioHttpError(400, `Parameter '${label}' must be a non-empty decimal string.`);
    }
    let minor: bigint;
    try {
      minor = parseDecimalToMinorUnits(val.trim(), currency).amountMinor;
    } catch (err) {
      throw new StudioHttpError(400, `Invalid '${label}': ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!allowNegative && minor < 0n) {
      throw new StudioHttpError(400, `Parameter '${label}' cannot be negative.`);
    }
    return minor;
  };

  const cashBalanceMinor = parseField(body.cashBalance, "cashBalance", true);
  const monthlyGrossBurnMinor = parseField(body.monthlyGrossBurn, "monthlyGrossBurn", false);
  const monthlyRevenueMinor =
    body.monthlyRevenue !== undefined && String(body.monthlyRevenue).trim() !== ""
      ? parseField(String(body.monthlyRevenue), "monthlyRevenue", false)
      : 0n;

  const hasGrowth =
    body.startingMrr !== undefined ||
    body.newMrr !== undefined ||
    body.expansionMrr !== undefined ||
    body.contractionMrr !== undefined ||
    body.churnedMrr !== undefined;

  let growth = null;
  if (hasGrowth) {
    const parseOpt = (val: unknown, label: string) =>
      val !== undefined && String(val).trim() !== "" ? parseField(String(val), label, false) : 0n;
    const parseOptInt = (val: unknown, label: string): number | undefined => {
      if (val === undefined || val === null || val === "") return undefined;
      const n = Number(val);
      if (!Number.isSafeInteger(n) || n < 0) {
        throw new StudioHttpError(400, `Parameter '${label}' must be a non-negative integer.`);
      }
      return n;
    };
    const startingCustomers = parseOptInt(body.startingCustomers, "startingCustomers");
    const churnedCustomers = parseOptInt(body.churnedCustomers, "churnedCustomers");
    try {
      growth = calculateSaasGrowthMetrics({
        currency,
        startingMrrMinor: parseOpt(body.startingMrr, "startingMrr"),
        newMrrMinor: parseOpt(body.newMrr, "newMrr"),
        expansionMrrMinor: parseOpt(body.expansionMrr, "expansionMrr"),
        contractionMrrMinor: parseOpt(body.contractionMrr, "contractionMrr"),
        churnedMrrMinor: parseOpt(body.churnedMrr, "churnedMrr"),
        ...(startingCustomers !== undefined ? { startingCustomers } : {}),
        ...(churnedCustomers !== undefined ? { churnedCustomers } : {}),
      });
    } catch (err) {
      throw new StudioHttpError(400, err instanceof Error ? err.message : "Invalid growth metrics input.");
    }
  }

  let runway;
  try {
    runway = calculateCashRunway({
      currency,
      cashBalanceMinor,
      monthlyGrossBurnMinor,
      monthlyRevenueMinor,
      ...(growth ? { netNewArrMinor: growth.netNewArrMinor } : {}),
    });
  } catch (err) {
    throw new StudioHttpError(400, err instanceof Error ? err.message : "Invalid runway input.");
  }

  return { runway, growth };
}

function handleLedgerExportRequest(body: Record<string, unknown>) {
  const format = typeof body.format === "string" ? body.format.trim().toLowerCase() : "";
  if (format !== "qbo-iif" && format !== "xero-csv") {
    throw new StudioHttpError(400, "Parameter 'format' must be 'qbo-iif' or 'xero-csv'.");
  }
  const rawCur = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD";
  if (!VALID_STUDIO_CURRENCIES.has(rawCur as GlobalCurrencyCode)) {
    throw new StudioHttpError(400, `Unsupported currency "${rawCur}".`);
  }
  const currency = rawCur as GlobalCurrencyCode;
  const ledger = buildValidatedLedgerFromEntries(body.entries, currency);
  const entries = ledger.getEntries();
  if (entries.length === 0) {
    throw new StudioHttpError(400, "Provide at least one balanced journal entry to export.");
  }
  try {
    if (format === "qbo-iif") {
      const content = exportLedgerToQuickBooksIif(entries, { defaultCurrency: currency });
      return {
        format: "qbo-iif",
        filename: "suranyx-ledger-quickbooks.iif",
        mimeType: "text/plain; charset=utf-8",
        content,
        entryCount: entries.length,
      };
    }
    const content = exportLedgerToXeroManualJournalCsv(entries, { defaultCurrency: currency });
    return {
      format: "xero-csv",
      filename: "suranyx-ledger-xero.csv",
      mimeType: "text/csv; charset=utf-8",
      content,
      entryCount: entries.length,
    };
  } catch (err) {
    throw new StudioHttpError(400, err instanceof Error ? err.message : "Accounting export failed.");
  }
}

function handleCertificateRequest(body: Record<string, unknown>) {
  const kind = typeof body.kind === "string" ? body.kind.trim().toLowerCase() : "";
  if (kind === "check") {
    if (typeof body.content !== "string") {
      throw new StudioHttpError(400, "Parameter 'content' (string) is required for kind='check'.");
    }
    const filenameHint =
      typeof body.filenameHint === "string" && body.filenameHint.trim()
        ? body.filenameHint.trim()
        : "statement.csv";
    const report = auditFinancialFileContent(body.content, filenameHint);
    const html = generateCheckAuditCertificateHtml(report);
    const verified = verifyAuditCertificateHtml(html);
    return {
      kind: "check",
      filename: "suranyx-check-audit-certificate.html",
      sha256: verified.expectedSha256,
      verified: verified.valid,
      html,
    };
  }
  if (kind === "scan") {
    if (!Array.isArray(body.files)) {
      throw new StudioHttpError(400, "Parameter 'files' (array) is required for kind='scan'.");
    }
    const files: ScanSourceFileInput[] = body.files.map((item, i) => {
      if (!isRecord(item) || typeof item.filePath !== "string" || typeof item.content !== "string") {
        throw new StudioHttpError(400, `files[${i}] must contain string filePath and content.`);
      }
      return { filePath: item.filePath, content: item.content };
    });
    const ignoreRules = Array.isArray(body.ignoreRules)
      ? body.ignoreRules.filter((r): r is string => typeof r === "string")
      : undefined;
    const report = scanFinancialFiles(files, { ignoreRules });
    const html = generateScanAuditCertificateHtml(report);
    const verified = verifyAuditCertificateHtml(html);
    return {
      kind: "scan",
      filename: "suranyx-scan-audit-certificate.html",
      sha256: verified.expectedSha256,
      verified: verified.valid,
      html,
    };
  }
  throw new StudioHttpError(400, "Parameter 'kind' must be 'check' or 'scan'.");
}

function handleLedgerEvaluate(body: Record<string, unknown>) {
  const rawCurrency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD";
  const currency = rawCurrency as GlobalCurrencyCode;
  const ledger = buildValidatedLedgerFromEntries(body.entries, currency);

  const cleanEntries = ledger.getEntries();
  let entriesToVerify: readonly HashChainedEntry[] = cleanEntries;
  let brokenAtIndex: number | undefined;

  if (body.tamperEntryIndex !== undefined && body.tamperEntryIndex !== null) {
    const idx = Number(body.tamperEntryIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= cleanEntries.length) {
      throw new StudioHttpError(400, `tamperEntryIndex out of bounds (0..${cleanEntries.length - 1}).`);
    }
    const deltaStr = typeof body.tamperDeltaMinor === "string" && /^-?\d+$/.test(body.tamperDeltaMinor.trim())
      ? body.tamperDeltaMinor.trim()
      : "1";
    const delta = BigInt(deltaStr);
    entriesToVerify = cleanEntries.map((e, ei) =>
      ei === idx
        ? {
            ...e,
            lines: e.lines.map((l, li) => (li === 0 ? { ...l, amountMinor: l.amountMinor + delta } : l)),
          }
        : e
    );
  }

  const verify = ledger.verifyChain(entriesToVerify);
  if (!verify.valid && verify.brokenAtSeq !== undefined) {
    brokenAtIndex = verify.brokenAtSeq - 1;
  }

  const tb = generateTrialBalance(cleanEntries, currency);
  const pnl = generateIncomeStatement(cleanEntries, currency);
  const bs = generateBalanceSheet(cleanEntries, currency);
  const fmt = (v: bigint): string => formatMoneyMinorExact(v, currency);

  return {
    chain: {
      ...verify,
      ...(brokenAtIndex !== undefined ? { brokenAtIndex } : {}),
    },
    entries: entriesToVerify,
    trialBalance: {
      ...tb,
      rows: tb.rows.map((r) => ({
        ...r,
        formattedDebits: fmt(r.debitsMinor),
        formattedCredits: fmt(r.creditsMinor),
      })),
    },
    incomeStatement: {
      ...pnl,
      formattedTotalRevenue: fmt(pnl.totalRevenueMinor),
      formattedTotalExpenses: fmt(pnl.totalExpensesMinor),
      formattedNetIncome: fmt(pnl.netIncomeMinor),
    },
    balanceSheet: {
      ...bs,
      formattedTotalAssets: fmt(bs.totalAssetsMinor),
      formattedTotalLiabilities: fmt(bs.totalLiabilitiesMinor),
      formattedBaseEquity: fmt(bs.baseEquityMinor),
      formattedRetainedEarnings: fmt(bs.retainedEarningsMinor),
      formattedTotalEquity: fmt(bs.totalEquityMinor),
      formattedTotalLiabilitiesAndEquity: fmt(bs.totalLiabilitiesAndEquityMinor),
    },
  };
}

function handleTaxRequest(body: Record<string, unknown>) {
  const jurisdiction = typeof body.jurisdiction === "string" ? body.jurisdiction.toUpperCase() : "US";
  let result: unknown;

  if (jurisdiction === "US") {
    result = evaluateGlobalTaxScenario({
      jurisdiction: "US",
      netProfitCents: parseMajorToMinorSafe(body.profit, "150000"),
      reasonableSalaryCents: body.salary !== undefined ? parseMajorToMinorSafe(body.salary) : undefined,
    });
  } else if (jurisdiction === "UK") {
    const profitPence = parseMajorToMinorSafe(body.profit, "120000");
    result = evaluateGlobalTaxScenario({
      jurisdiction: "UK",
      netProfitPence: profitPence,
      annualTurnoverPence: body.turnover !== undefined ? parseMajorToMinorSafe(body.turnover) : profitPence,
    });
  } else if (jurisdiction === "EU_GLOBAL") {
    const rawCur = typeof body.currency === "string" ? body.currency.toUpperCase() : "EUR";
    const currency: Exclude<GlobalCurrencyCode, "JPY"> =
      rawCur === "USD" || rawCur === "GBP" || rawCur === "INR" || rawCur === "AED" || rawCur === "SGD" || rawCur === "EUR"
        ? rawCur
        : "EUR";
    const presetRaw = typeof body.preset === "string" ? body.preset.toUpperCase() : "EU_CUSTOM";
    const preset: GlobalCorporatePreset =
      presetRaw === "UAE_CT_9" || presetRaw === "SINGAPORE_CT_17" ? presetRaw : "EU_CUSTOM";
    result = evaluateGlobalTaxScenario({
      jurisdiction: "EU_GLOBAL",
      preset,
      currency,
      netProfitMinor: parseMajorToMinorSafe(body.profit, "500000"),
      vatRateBps: typeof body.vatBps === "number" && Number.isInteger(body.vatBps) ? BigInt(body.vatBps) : 2_000n,
      vatMode: body.vatMode === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE",
    });
  } else if (jurisdiction === "IN") {
    const revenueStr = typeof body.revenue === "string" ? body.revenue : typeof body.profit === "string" ? body.profit : "4500000";
    const expensesStr = typeof body.expenses === "string" ? body.expenses : "800000";
    result = evaluateGlobalTaxScenario({
      jurisdiction: "IN",
      indiaInput: {
        annualGrossRevenuePaise: parseRupeeStringToPaise(revenueStr),
        annualBusinessExpensesPaise: parseRupeeStringToPaise(expensesStr),
        category: "PROFESSION",
        digitalReceiptsPercentBps: 10_000n,
      },
    });
  } else {
    throw new StudioHttpError(400, "jurisdiction must be one of US, UK, EU_GLOBAL, or IN.");
  }

  let allocation: { input: string; ratios: number[]; parts: string[]; exactSum: string } | undefined;
  if (typeof body.allocateAmount === "string" && body.allocateAmount.trim()) {
    try {
      const cur = typeof body.allocateCurrency === "string" && body.allocateCurrency.trim()
        ? (body.allocateCurrency.trim().toUpperCase() as GlobalCurrencyCode)
        : undefined;
      const m = cur ? money(body.allocateAmount.trim(), cur) : money(body.allocateAmount.trim());
      const ratios = Array.isArray(body.allocateRatios)
        ? body.allocateRatios.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0)
        : [1, 1, 1];
      const parts = m.allocate(ratios.length > 0 ? ratios : [1, 1, 1]);
      allocation = {
        input: m.format(),
        ratios: ratios.length > 0 ? ratios : [1, 1, 1],
        parts: parts.map((p) => p.format()),
        exactSum: m.format(),
      };
    } catch (err) {
      throw new StudioHttpError(400, err instanceof Error ? err.message : "Invalid allocation input.");
    }
  }

  return {
    disclaimer: GLOBAL_TAX_DISCLAIMER,
    tax: result,
    ...(allocation ? { allocation } : {}),
  };
}

/**
 * Starts the local-only, zero-dependency Suranyx Ledger Studio HTTP server on `127.0.0.1`.
 */
export async function startStudioServer(
  options: StartStudioOptions = {}
): Promise<StudioServerHandle> {
  const host = options.host ?? "127.0.0.1";
  if (host !== "127.0.0.1") {
    throw new Error(`Refusing to bind Studio to non-loopback host "${host}". Only 127.0.0.1 is allowed.`);
  }
  const requestedPort = options.port ?? 4173;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    throw new Error(`Invalid port: ${String(requestedPort)}. Expected 0..65535.`);
  }
  const resolvedWorkspace = fs.realpathSync(path.resolve(options.workspaceDir ?? process.cwd()));
  const workspaceDirName = path.basename(resolvedWorkspace) || "workspace";

  let boundPort = requestedPort;

  const server = http.createServer(async (req, res) => {
    try {
      assertLoopbackHost(req.headers.host);
      const method = (req.method ?? "GET").toUpperCase();
      const urlObj = new URL(req.url ?? "/", `http://127.0.0.1:${boundPort}`);
      const pathname = urlObj.pathname;

      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        const html = renderStudioHtml(STUDIO_VERSION, workspaceDirName);
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": STRICT_CSP,
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
          "Referrer-Policy": "no-referrer",
        });
        res.end(html);
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
          status: "ok",
          version: STUDIO_VERSION,
          workspaceDirName,
          mode: "local-only",
          telemetry: false,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/fixtures") {
        sendJson(res, 200, getStudioFixturesPayload());
        return;
      }

      if (method === "POST" && pathname.startsWith("/api/")) {
        assertAllowedOrigin(req.headers.origin, boundPort);
        const body = await readJsonBody(req);

        if (pathname === "/api/check") {
          if (typeof body.content !== "string") {
            throw new StudioHttpError(400, "Parameter 'content' (string) is required.");
          }
          const filenameHint =
            typeof body.filenameHint === "string" && body.filenameHint.trim()
              ? body.filenameHint.trim()
              : "statement.csv";
          const report = auditFinancialFileContent(body.content, filenameHint);
          sendJson(res, 200, {
            report,
            text: formatAuditReportText(report),
            markdown: formatAuditReportMarkdown(report),
          });
          return;
        }

        if (pathname === "/api/scan") {
          if (!Array.isArray(body.files)) {
            throw new StudioHttpError(400, "Parameter 'files' (array) is required.");
          }
          const files: ScanSourceFileInput[] = body.files.map((item, i) => {
            if (!isRecord(item) || typeof item.filePath !== "string" || typeof item.content !== "string") {
              throw new StudioHttpError(400, `files[${i}] must contain string filePath and content.`);
            }
            return { filePath: item.filePath, content: item.content };
          });
          const ignoreRules = Array.isArray(body.ignoreRules)
            ? body.ignoreRules.filter((r): r is string => typeof r === "string")
            : undefined;
          const report = scanFinancialFiles(files, { ignoreRules });
          sendJson(res, 200, {
            report,
            markdown: formatScanReportMarkdown(report),
            sarif: formatScanReportSarif(report, STUDIO_VERSION),
          });
          return;
        }

        if (pathname === "/api/scan-workspace") {
          const ignoreRules = Array.isArray(body.ignoreRules)
            ? body.ignoreRules.filter((r): r is string => typeof r === "string")
            : undefined;
          const subPath = typeof body.subPath === "string" ? body.subPath : undefined;
          const report = scanWorkspaceDirectory(resolvedWorkspace, { ignoreRules, subPath });
          sendJson(res, 200, {
            report,
            markdown: formatScanReportMarkdown(report),
            sarif: formatScanReportSarif(report, STUDIO_VERSION),
          });
          return;
        }

        if (pathname === "/api/autofix") {
          sendJson(res, 200, handleAutofixRequest(body));
          return;
        }

        if (pathname === "/api/metrics") {
          sendJson(res, 200, handleMetricsRequest(body));
          return;
        }

        if (pathname === "/api/ledger/evaluate") {
          sendJson(res, 200, handleLedgerEvaluate(body));
          return;
        }

        if (pathname === "/api/ledger/export") {
          sendJson(res, 200, handleLedgerExportRequest(body));
          return;
        }

        if (pathname === "/api/certificate") {
          sendJson(res, 200, handleCertificateRequest(body));
          return;
        }

        if (pathname === "/api/guardrail") {
          const groundTruth = isRecord(body.groundTruthFacts)
            ? (body.groundTruthFacts as Record<string, MonetaryInput>)
            : isRecord(body.groundTruth)
              ? (body.groundTruth as Record<string, MonetaryInput>)
              : undefined;
          const claims = Array.isArray(body.claims)
            ? (body.claims.filter(isRecord).map((c) => ({
                label: typeof c.label === "string" ? c.label : "claim",
                claimed: (c.claimed as MonetaryInput) ?? "",
                ...(c.expected !== undefined ? { expected: c.expected as MonetaryInput } : {}),
                ...(typeof c.currency === "string" ? { currency: c.currency as GlobalCurrencyCode } : {}),
              })) as GuardrailClaimInput[])
            : undefined;
          const verdict = verifyAgentFinancialOutput({
            ...(typeof body.agentText === "string" ? { agentText: body.agentText } : {}),
            ...(groundTruth ? { groundTruth } : {}),
            ...(claims ? { claims } : {}),
          });
          sendJson(res, 200, verdict);
          return;
        }

        if (pathname === "/api/tax") {
          sendJson(res, 200, handleTaxRequest(body));
          return;
        }
      }

      sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
    } catch (err) {
      if (err instanceof StudioHttpError) {
        sendJson(res, err.status, { error: err.message });
        return;
      }
      sendJson(res, 400, { error: err instanceof Error ? err.message : "Bad request." });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      server.removeListener("error", reject);
      const addr = server.address();
      if (addr && typeof addr === "object") {
        boundPort = addr.port;
      }
      resolve();
    });
  });

  const url = `http://127.0.0.1:${boundPort}`;
  return {
    server,
    url,
    port: boundPort,
    workspaceDir: resolvedWorkspace,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
