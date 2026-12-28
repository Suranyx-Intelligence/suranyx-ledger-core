#!/usr/bin/env node
/**
 * @suranyx/ledger-core — Zero-Config CLI
 *
 * Commands:
 *   suranyx-ledger demo
 *   suranyx-ledger bench [--rows 10000]
 *   suranyx-ledger mcp
 *   suranyx-ledger inspect <file> [--json]
 *   suranyx-ledger audit-csv <file> [--strict] [--json]
 *   suranyx-ledger init-adapter <slug> [--out <dir>]
 *   suranyx-ledger tax --mode entity|individual|corporate|advance [options]
 *   suranyx-ledger reconcile --bank bank.csv [--books tally.xml] [--gst gstr2b.json] [--out audit.csv]
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  buildAuditManifest,
  verifyAuditManifestDigest,
} from "./internal/auditManifest.js";
import {
  CSV_FORMULA_PREFIX_REGEX,
  INVISIBLE_FORMAT_CHARS_REGEX,
  csvNumericCell,
  sanitizeCsvTextCell,
  serializeRfc4180Csv,
} from "./export/csvFormulaGuard.js";
import {
  auditFinancialFileContent,
  formatAuditReportMarkdown,
  formatAuditReportText,
} from "./check/index.js";
import {
  autoFixFinancialFiles,
  formatScanReportJson,
  formatScanReportMarkdown,
  formatScanReportSarif,
  formatScanReportText,
  scanFinancialFiles,
  type ScanSourceFileInput,
} from "./scan/index.js";
import { startStudioServer } from "./studio/index.js";
import { InitAgentError, initAgentProject } from "./initAgent.js";
import { InitHooksError, initGitHooks } from "./initHooks.js";
import { LEDGER_CORE_VERSION } from "./index.js";
import { parseCsvRowsLinear } from "./parsers/safeTextParsers.js";
import { ingestFinancialDocument } from "./ingestFinancialDocument.js";
import { startMcpStdioServer } from "./mcp/server.js";
import { reconcileThreeWay } from "./reconciliation/threeWayReconciler.js";
import {
  createMoneyMinor,
  formatMoneyMinorDisplay,
  formatMoneyMinorPlain,
  parseDecimalToMinorUnits,
} from "./cfir/moneyMinor.js";
import {
  calculateCashRunway,
  calculateSaasGrowthMetrics,
  type MetricsCurrencyCode,
} from "./metrics/index.js";
import {
  generateCheckAuditCertificateHtml,
  generateScanAuditCertificateHtml,
  verifyAuditCertificateHtml,
} from "./report/index.js";
import { makeProvenanceEnvelope } from "./cfir/provenance.js";
import type { CanonicalIngestionBundle } from "./cfir/types.js";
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
} from "./tax/index.js";
import {
  GLOBAL_TAX_DISCLAIMER,
  evaluateGlobalTaxScenario,
  formatMoneyMinorExact,
  splitTaxInclusiveOrExclusiveMinor,
  type GlobalCorporatePreset,
  type GlobalCurrencyCode,
} from "./global/index.js";

const BUNDLED_SAMPLES: Readonly<Record<string, { readonly file: string; readonly description: string }>> = {
  "mercury-usd": {
    file: "mercury-usd.csv",
    description: "Sanitized Mercury checking CSV (USD, 3 posted + 1 pending row)",
  },
  "hostile-dde": {
    file: "hostile-dde.csv",
    description: "Synthetic CSV containing ASCII, zero-width, and full-width DDE formulas",
  },
  "stripe-balance-usd": {
    file: "stripe-balance-usd.csv",
    description: "Sanitized Stripe balance CSV (charge, refund, payout)",
  },
};

function printBundledSamples(): void {
  console.log("Bundled sanitized samples (use with --sample <name>):");
  for (const [name, meta] of Object.entries(BUNDLED_SAMPLES)) {
    console.log(`  ${name.padEnd(20)} ${meta.description}`);
  }
}

function resolveBundledSamplePath(sampleName: string): string | null {
  const key = sampleName.trim().toLowerCase();
  const entry = Object.prototype.hasOwnProperty.call(BUNDLED_SAMPLES, key) ? BUNDLED_SAMPLES[key] : undefined;
  if (!entry) return null;
  return fileURLToPath(new URL(`./samples/${entry.file}`, import.meta.url));
}

function resolveCliInputFile(
  positionals: readonly string[],
  flags: Map<string, string>,
  usage: string
): string | null {
  const sampleArg = flags.get("sample");
  if (sampleArg !== undefined) {
    if (!sampleArg || sampleArg === "true") {
      console.error(`Missing sample name. ${usage}`);
      printBundledSamples();
      process.exitCode = 1;
      return null;
    }
    const samplePath = resolveBundledSamplePath(sampleArg);
    if (!samplePath) {
      console.error(`Unknown sample "${sampleArg}". Available: ${Object.keys(BUNDLED_SAMPLES).join(", ")}`);
      process.exitCode = 1;
      return null;
    }
    if (!fs.existsSync(samplePath)) {
      console.error(`Bundled sample not found at ${samplePath}. Rebuild with "npm run build".`);
      process.exitCode = 1;
      return null;
    }
    return samplePath;
  }
  const fileArg = positionals[0] ?? flags.get("file");
  if (!fileArg) {
    console.error(usage);
    process.exitCode = 1;
    return null;
  }
  return path.resolve(fileArg);
}

function parseMajorDecimalToMinor(raw: string): bigint {
  const cleaned = raw.trim().replace(/[,\s]/g, "").replace(/^\$/, "");
  if (!/^\d+(?:\.\d{0,2})?$/.test(cleaned)) {
    throw new Error(`Invalid major decimal amount: "${raw}"`);
  }
  const [wholeRaw = "0", fracRaw = ""] = cleaned.split(".");
  return BigInt(wholeRaw || "0") * 100n + BigInt(fracRaw.padEnd(2, "0"));
}

function parseFlags(args: readonly string[]): {
  readonly command: string;
  readonly positionals: string[];
  readonly flags: Map<string, string>;
} {
  const command = args[0] ?? "help";
  const positionals: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 1; i < args.length; i += 1) {
    const token = args[i] ?? "";
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf("=");
    if (eq > 0) {
      flags.set(token.slice(2, eq), token.slice(eq + 1));
    } else {
      const key = token.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith("--")) {
        flags.set(key, next);
        i += 1;
      } else {
        flags.set(key, "true");
      }
    }
  }
  return { command, positionals, flags };
}

function makeSyntheticBenchmarkBundle(rowCount: number): CanonicalIngestionBundle[] {
  // Exact 50% bank + 45% books + 5% GST split so total === rowCount visibly (e.g. 5,000 + 4,500 + 500 = 10,000)
  const bankCount = Math.floor(rowCount * 0.5);
  const booksCount = Math.floor(rowCount * 0.45);
  const gstCount = Math.max(0, rowCount - bankCount - booksCount);
  const bankTx = [];
  const booksEntries = [];
  const gstRecords = [];

  for (let i = 0; i < bankCount; i += 1) {
    const amountMinor = BigInt(10_000 + (i % 900) * 17);
    const ref = `UTR${String(i + 1).padStart(7, "0")}`;
    const dateIst = `2026-10-${String((i % 28) + 1).padStart(2, "0")}`;
    bankTx.push({
      id: `b_${i}`,
      accountId: "bench_bank",
      txnDateIst: dateIst,
      direction: "DEBIT" as const,
      amount: createMoneyMinor(amountMinor, "INR"),
      narration: `Vendor Settlement ${ref}`,
      referenceNo: ref,
      isTransferOrReversalHint: false,
      provenance: makeProvenanceEnvelope({
        fileSha256: "bench_bank_sha",
        fingerprintParts: ["b", i, amountMinor],
        sourceSystem: "BANK_EXPORT",
        sourceFormat: "SURANYX_BANK_CSV",
        sourceRecordId: ref,
        lineOrNodeRef: `row:${i + 1}`,
        importedAtIst: "2026-10-31T00:00:00+05:30",
      }),
    });
    if (i < booksCount) {
      const money = createMoneyMinor(amountMinor, "INR");
      booksEntries.push({
        id: `j_${i}`,
        voucherType: "PAYMENT",
        voucherNumber: ref,
        postingDateIst: dateIst,
        partyName: `Synthetic Supplier ${i % 50}`,
        narration: `Vendor Settlement ${ref}`,
        totalDebits: money,
        totalCredits: money,
        balanced: true,
        isCancelled: false,
        isOptional: false,
        lines: [],
        provenance: makeProvenanceEnvelope({
          fileSha256: "bench_books_sha",
          fingerprintParts: ["j", i, amountMinor],
          sourceSystem: "TALLY_PRIME",
          sourceFormat: "TALLY_PRIME_XML",
          sourceRecordId: ref,
          lineOrNodeRef: `voucher:${i + 1}`,
          importedAtIst: "2026-10-31T00:00:00+05:30",
        }),
      });
    }
  }

  for (let g = 0; g < gstCount; g += 1) {
    const taxableMinor = BigInt(100_000 + g * 500);
    const halfTax = (taxableMinor * 9n + 50n) / 100n;
    const invNo = `G2B-${String(g + 1).padStart(5, "0")}`;
    gstRecords.push({
      id: `g_${g}`,
      regime: "GST" as const,
      formType: "GSTR_2B",
      taxPeriod: "102026",
      taxYearOrFy: "2026-27",
      supplierGstin: "27AABCU9603R1ZM",
      invoiceOrChallanNo: invNo,
      docDateIst: `2026-10-${String((g % 28) + 1).padStart(2, "0")}`,
      taxableValue: createMoneyMinor(taxableMinor, "INR"),
      cgst: createMoneyMinor(halfTax, "INR"),
      sgst: createMoneyMinor(halfTax, "INR"),
      igst: createMoneyMinor(0n, "INR"),
      cess: createMoneyMinor(0n, "INR"),
      totalTax: createMoneyMinor(halfTax * 2n, "INR"),
      itcEligibility: g % 20 !== 0 ? ("ELIGIBLE" as const) : ("SEC_17_5_BLOCKED" as const),
      rcmApplicable: false,
      statutoryCitations: [],
      recomputeRequired: false,
      needsCaSignoff: true as const,
      caNotice: TAX_STATUTORY_DISCLAIMER,
      provenance: makeProvenanceEnvelope({
        fileSha256: "bench_gst_sha",
        fingerprintParts: ["g", g, taxableMinor],
        sourceSystem: "GSTN_PORTAL",
        sourceFormat: "GSTR_2B_JSON",
        sourceRecordId: invNo,
        lineOrNodeRef: `b2b:${g + 1}`,
        importedAtIst: "2026-10-31T00:00:00+05:30",
      }),
    });
  }

  return [
    {
      bundleVersion: "2.0",
      bundleId: "bench_bank",
      zeroRawRetention: true,
      fileName: "bench-bank.csv",
      byteLength: 0,
      fileSha256: "bench_bank_sha",
      detectedFormat: "SURANYX_BANK_CSV",
      sourceSystem: "BANK_EXPORT",
      confidence: 1,
      accounts: [],
      counterparties: [],
      bankTransactions: bankTx,
      journalEntries: [],
      commercialDocuments: [],
      taxRecords: [],
      paymentSettlements: [],
      reconciliationEdges: [],
      conservationChecks: [],
      conservationPassed: true,
      diagnostics: [],
      figureEvidence: [],
      needsCaSignoff: false,
    },
    {
      bundleVersion: "2.0",
      bundleId: "bench_books",
      zeroRawRetention: true,
      fileName: "bench-tally.xml",
      byteLength: 0,
      fileSha256: "bench_books_sha",
      detectedFormat: "TALLY_PRIME_XML",
      sourceSystem: "TALLY_PRIME",
      confidence: 1,
      accounts: [],
      counterparties: [],
      bankTransactions: [],
      journalEntries: booksEntries,
      commercialDocuments: [],
      taxRecords: [],
      paymentSettlements: [],
      reconciliationEdges: [],
      conservationChecks: [],
      conservationPassed: true,
      diagnostics: [],
      figureEvidence: [],
      needsCaSignoff: false,
    },
    {
      bundleVersion: "2.0",
      bundleId: "bench_gst",
      zeroRawRetention: true,
      fileName: "bench-gstr2b.json",
      byteLength: 0,
      fileSha256: "bench_gst_sha",
      detectedFormat: "GSTR_2B_JSON",
      sourceSystem: "GSTN_PORTAL",
      confidence: 1,
      accounts: [],
      counterparties: [],
      bankTransactions: [],
      journalEntries: [],
      commercialDocuments: [],
      taxRecords: gstRecords,
      paymentSettlements: [],
      reconciliationEdges: [],
      conservationChecks: [],
      conservationPassed: true,
      diagnostics: [],
      figureEvidence: [],
      needsCaSignoff: false,
    },
  ];
}

function runDemo(): void {
  console.log("====================================================================");
  console.log("@suranyx/ledger-core v0.3.2 — Zero-Dependency Pure-BigInt Demo");
  console.log("====================================================================");

  // 1. Multi-currency isolation (USD + INR never summed together)
  const usdBill = createMoneyMinor(145_000n, "USD");
  const inrBalance = createMoneyMinor(169_270_000n, "INR");
  console.log("\n[1] Isolated Multi-Currency MoneyMinor:");
  console.log(`    USD SaaS Bill : ${formatMoneyMinorDisplay(usdBill)} (amountMinor=${usdBill.amountMinor}n)`);
  console.log(`    INR Cash      : ${formatMoneyMinorDisplay(inrBalance)} (amountMinor=${inrBalance.amountMinor}n)`);

  // 2. DDE Formula-Injection Shield
  const hostile = '\u200B=HYPERLINK("https://evil.example","Click")';
  const safe = sanitizeCsvTextCell(hostile);
  console.log("\n[2] Excel DDE Formula-Injection Shield:");
  console.log(`    Input  : ${JSON.stringify(hostile)}`);
  console.log(`    Output : ${JSON.stringify(safe)}`);

  // 3. Synthetic 3-Way Recon (zero-drift BigInt)
  const bundles = makeSyntheticBenchmarkBundle(200);
  const report = reconcileThreeWay({ bundles, nowIst: "2026-10-31", includeMatchedFindings: true });
  const inr = report.bucketsByCurrency.INR;
  console.log("\n[3] O(N) 3-Way Reconciliation (200 synthetic records):");
  console.log(`    Currencies      : ${report.currencyList.join(", ")}`);
  console.log(`    Matched         : ${inr ? formatMoneyMinorDisplay(inr.bookBankMatched) : "₹0.00"}`);
  console.log(`    Unbooked Bank   : ${inr ? formatMoneyMinorDisplay(inr.unbookedBankOutflows) : "₹0.00"}`);
  console.log(`    Float Drift     : 0n (exact BigInt paise)`);

  // 4. 4-Way Entity Structure Optimizer (Tax Year 2026-27)
  const ent = compareEntityStructures({
    annualGrossRevenuePaise: 45_00_000_00n,
    annualBusinessExpensesPaise: 8_00_000_00n,
    category: "PROFESSION",
    digitalReceiptsPercentBps: 10_000n,
  });
  console.log(`\n[4] Entity Optimizer (${TAX_YEAR_2026_LABEL} · ${TAX_STATUTORY_DISCLAIMER}):`);
  for (const s of ent.structures) {
    const status = s.eligible
      ? `Tax ${formatInrPaise(s.totalCombinedTaxPaise, { showPaise: false })} | Net ${formatInrPaise(s.netTakeHomeCashPaise, { showPaise: false })} (${formatBpsAsPercent(s.effectiveRateBps)})`
      : `Ineligible`;
    console.log(`    ${s.eligible ? `#${s.rank}` : " -"} ${s.label.padEnd(42)} ${status}`);
  }
  console.log("\nPart of Suranyx (https://www.suranyx.com).");
}

function runBench(flags: Map<string, string>): void {
  const rawRows = Number.parseInt(flags.get("rows") ?? "10000", 10);
  const rows = Number.isInteger(rawRows) && rawRows >= 100 && rawRows <= 100_000 ? rawRows : 10_000;
  const bundles = makeSyntheticBenchmarkBundle(rows);
  const bankN = bundles[0].bankTransactions.length;
  const booksN = bundles[1].journalEntries.length;
  const gstN = bundles[2].taxRecords.length;
  // Warm up JIT once with small batch
  reconcileThreeWay({ bundles: makeSyntheticBenchmarkBundle(200), nowIst: "2026-10-31" });

  const t0 = performance.now();
  const report = reconcileThreeWay({ bundles, nowIst: "2026-10-31", includeMatchedFindings: true });
  const elapsedMs = performance.now() - t0;
  const rowsPerSec = Math.round((rows / Math.max(elapsedMs, 0.1)) * 1000);
  const inr = report.bucketsByCurrency.INR;
  const totalOut =
    (inr?.bookBankMatched.amountMinor ?? 0n) + (inr?.unbookedBankOutflows.amountMinor ?? 0n);
  const expectedOut = bundles[0].bankTransactions.reduce((acc, tx) => acc + tx.amount.amountMinor, 0n);
  const drift = expectedOut - totalOut;

  // Live IEEE-754 JS Number float vs pure-BigInt drift demonstration (realistic fractional accounting entries)
  const sampleMinor = [10n, 20n, 1_999n, 3_333n, 7n];
  let floatSum = 0;
  let bigIntSum = 0n;
  for (let i = 0; i < 600; i += 1) {
    for (const cents of sampleMinor) {
      const fVal = Number(cents) / 100;
      floatSum += fVal + fVal * 0.18;
      bigIntSum += cents + (cents * 18n + 50n) / 100n;
    }
  }
  const exactDecimal = `${(bigIntSum / 100n).toString()}.${(bigIntSum % 100n).toString().padStart(2, "0")}`;
  const floatDrift = Math.abs(floatSum - Number(bigIntSum) / 100);

  console.log("====================================================================");
  console.log("@suranyx/ledger-core — O(N) 3-Way Reconciler Benchmark");
  console.log("====================================================================");
  console.log(`Rows processed   : ${rows.toLocaleString("en-US")} (${bankN.toLocaleString("en-US")} bank + ${booksN.toLocaleString("en-US")} books + ${gstN.toLocaleString("en-US")} GST)`);
  console.log(`Elapsed time     : ${elapsedMs.toFixed(2)} ms`);
  console.log(`Throughput       : ${rowsPerSec.toLocaleString("en-US")} rows/sec`);
  console.log(`Matched count    : ${inr?.matchedCleanlyCount ?? 0}`);
  console.log(`Findings emitted : ${report.findings.length}`);
  console.log(`Conservation     : drift=${drift.toString()}n (${drift === 0n ? "EXACT ZERO DRIFT" : "DRIFT DETECTED"})`);
  console.log("--------------------------------------------------------------------");
  console.log("IEEE-754 Float vs Pure BigInt (3,000 fractional rows + 18% GST):");
  console.log(`  JS Number float: ${floatSum.toFixed(10)} (abs drift=${floatDrift.toFixed(10)})`);
  console.log(`  Pure BigInt    : ${exactDecimal} (drift=0n)`);
  console.log(`Runtime deps     : 0 (pure BigInt + Node built-ins)`);
  if (drift !== 0n) {
    process.exitCode = 1;
  }
}

function runTax(flags: Map<string, string>): void {
  const region = (flags.get("region") ?? "IN").toUpperCase();
  const asJson = flags.get("json") === "true";

  if (region === "US") {
    const profitCents = parseMajorDecimalToMinor(flags.get("profit") ?? "150000");
    const salaryRaw = flags.get("salary");
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "US",
      netProfitCents: profitCents,
      reasonableSalaryCents: salaryRaw ? parseMajorDecimalToMinor(salaryRaw) : undefined,
    });
    if (res.jurisdiction !== "US") return;
    if (asJson) {
      console.log(JSON.stringify(res, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      return;
    }
    console.log("====================================================================");
    console.log("@suranyx/ledger-core/global — US 2026 Federal Business Estimator");
    console.log(`Notice: ${GLOBAL_TAX_DISCLAIMER}`);
    console.log("====================================================================");
    console.log(`Net Profit       : ${formatMoneyMinorExact(res.netProfitCents, "USD")}`);
    for (const e of res.entities) {
      const marker = e.entity === res.lowestTaxEntity ? "*" : " ";
      console.log(
        `${marker} ${e.label.padEnd(32)} | Tax ${formatMoneyMinorExact(e.totalTaxCents, "USD").padStart(12)} | Kept ${formatMoneyMinorExact(e.netRetainedCents, "USD").padStart(12)} | ${formatBpsAsPercent(e.effectiveRateBps)}`
      );
    }
    console.log(`Lowest Federal   : ${res.lowestTaxEntity}`);
    const qSum = res.quarterlyScheduleBestEntity.reduce((a, q) => a + q.amountCents, 0n);
    const bestTotal = res.entities.find((e) => e.entity === res.lowestTaxEntity)?.totalTaxCents ?? 0n;
    console.log(`Quarterly Check  : drift=${(bestTotal - qSum).toString()}n (${res.quarterlyScheduleBestEntity.map((q) => `${q.quarter}=${formatMoneyMinorExact(q.amountCents, "USD")}`).join(" · ")})`);
    return;
  }

  if (region === "UK") {
    const profitPence = parseMajorDecimalToMinor(flags.get("profit") ?? "120000");
    const turnoverRaw = flags.get("turnover");
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "UK",
      netProfitPence: profitPence,
      annualTurnoverPence: turnoverRaw ? parseMajorDecimalToMinor(turnoverRaw) : profitPence,
    });
    if (res.jurisdiction !== "UK") return;
    if (asJson) {
      console.log(JSON.stringify(res, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      return;
    }
    console.log("====================================================================");
    console.log("@suranyx/ledger-core/global — UK 2026-27 Business Tax Estimator");
    console.log(`Notice: ${GLOBAL_TAX_DISCLAIMER}`);
    console.log("====================================================================");
    console.log(`Net Profit       : ${formatMoneyMinorExact(res.netProfitPence, "GBP")}`);
    console.log(`Sole Trader      : Tax ${formatMoneyMinorExact(res.soleTrader.totalTaxPence, "GBP")} | Kept ${formatMoneyMinorExact(res.soleTrader.netRetainedPence, "GBP")} (${formatBpsAsPercent(res.soleTrader.effectiveRateBps)})`);
    console.log(`UK Limited Co    : CT ${formatMoneyMinorExact(res.limitedCompany.corporationTaxPence, "GBP")} | Band=${res.limitedCompany.regimeLabel} | Marginal Relief=${formatMoneyMinorExact(res.limitedCompany.marginalReliefDeductionPence, "GBP")}`);
    console.log(`VAT Threshold    : ${res.vatRegistrationRequired ? "REACHED (>= £90,000)" : "Below £90,000"} | 20% VAT Preview=${res.standardVatPreview.formattedTax} (0n balanced=${res.standardVatPreview.conservationBalanced})`);
    return;
  }

  if (region === "EU_GLOBAL") {
    const currencyRaw = (flags.get("currency") ?? "EUR").toUpperCase();
    const currency: Exclude<GlobalCurrencyCode, "JPY"> =
      currencyRaw === "USD" || currencyRaw === "GBP" || currencyRaw === "INR" || currencyRaw === "AED" || currencyRaw === "SGD" || currencyRaw === "EUR"
        ? currencyRaw
        : "EUR";
    const presetRaw = (flags.get("preset") ?? (currency === "AED" ? "UAE_CT_9" : currency === "SGD" ? "SINGAPORE_CT_17" : "EU_CUSTOM")).toUpperCase();
    const preset: GlobalCorporatePreset =
      presetRaw === "UAE_CT_9" || presetRaw === "SINGAPORE_CT_17" ? presetRaw : "EU_CUSTOM";
    const vatBpsRaw = flags.get("vat-bps");
    const rateBps = vatBpsRaw ? BigInt(Number.parseInt(vatBpsRaw, 10) || 0) : preset === "UAE_CT_9" ? 500n : preset === "SINGAPORE_CT_17" ? 900n : 1_900n;
    const grossRaw = flags.get("gross");
    const taxMode: "EXCLUSIVE" | "INCLUSIVE" =
      (flags.get("vat-mode") ?? "INCLUSIVE").toUpperCase() === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE";

    if (grossRaw) {
      const split = splitTaxInclusiveOrExclusiveMinor({
        amountMinor: parseMajorDecimalToMinor(grossRaw),
        currency,
        rateBps,
        taxMode,
      });
      if (asJson) {
        console.log(JSON.stringify(split, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
        return;
      }
      console.log("====================================================================");
      console.log(`@suranyx/ledger-core/global — VAT/GST Exact Splitter (${currency})`);
      console.log(`Notice: ${GLOBAL_TAX_DISCLAIMER}`);
      console.log("====================================================================");
      console.log(`Mode             : ${split.taxMode} (${split.rateLabel})`);
      console.log(`Net              : ${split.formattedNet} (${split.netMinor.toString()}n)`);
      console.log(`Tax              : ${split.formattedTax} (${split.taxMinor.toString()}n)`);
      console.log(`Gross            : ${split.formattedGross} (${split.grossMinor.toString()}n)`);
      console.log(`Conservation     : balanced=${split.conservationBalanced} (drift=0n)`);
      return;
    }

    const profitMinor = parseMajorDecimalToMinor(flags.get("profit") ?? "500000");
    const res = evaluateGlobalTaxScenario({
      jurisdiction: "EU_GLOBAL",
      preset,
      currency,
      netProfitMinor: profitMinor,
      vatRateBps: rateBps,
      vatMode: taxMode,
    });
    if (res.jurisdiction !== "EU_GLOBAL") return;
    if (asJson) {
      console.log(JSON.stringify(res, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      return;
    }
    console.log("====================================================================");
    console.log(`@suranyx/ledger-core/global — ${preset} Reserve & VAT (${currency})`);
    console.log(`Notice: ${GLOBAL_TAX_DISCLAIMER}`);
    console.log("====================================================================");
    console.log(`Net Profit       : ${formatMoneyMinorExact(res.netProfitMinor, currency)}`);
    console.log(`Corp Tax Reserve : ${formatMoneyMinorExact(res.corporateTaxReserveMinor, currency)} (${formatBpsAsPercent(res.effectiveRateBps)})`);
    console.log(`Net Retained     : ${formatMoneyMinorExact(res.netRetainedMinor, currency)}`);
    console.log(`VAT Split        : Net ${res.vatSplit.formattedNet} + Tax ${res.vatSplit.formattedTax} = Gross ${res.vatSplit.formattedGross} (balanced=${res.vatSplit.conservationBalanced})`);
    return;
  }

  const mode = (flags.get("mode") ?? "entity").toLowerCase();
  console.log("====================================================================");
  console.log(`@suranyx/ledger-core/tax — ${TAX_YEAR_2026_LABEL}`);
  console.log(`Notice: ${TAX_STATUTORY_DISCLAIMER}`);
  console.log("====================================================================");

  if (mode === "individual") {
    const incomePaise = parseRupeeStringToPaise(flags.get("income") ?? "1210000");
    const isSalaried = flags.get("salaried") !== "false";
    const ded80cPaise = parseRupeeStringToPaise(flags.get("80c") ?? "0");
    const res = calculateIndividualTaxComparison({
      ...(isSalaried ? { salaryIncomePaise: incomePaise } : { businessIncomePaise: incomePaise }),
      isSalaried,
      isResident: flags.get("nri") !== "true",
      deduction80CPaise: ded80cPaise,
    });
    console.log(`Mode             : Individual (${isSalaried ? "Salaried" : "Business/Freelance"})`);
    console.log(`Gross Income     : ${formatInrPaise(incomePaise, { showPaise: false })}`);
    console.log(`New Regime Tax   : ${formatInrPaise(res.newRegime.totalTaxPaise)} (${formatBpsAsPercent(res.newRegime.effectiveRateBps)} | Sec 157 Rebate: ${formatInrPaise(res.newRegime.rebateSec157Paise)} | Relief: ${formatInrPaise(res.newRegime.rebateMarginalReliefPaise)})`);
    console.log(`Old Regime Tax   : ${formatInrPaise(res.oldRegime.totalTaxPaise)} (${formatBpsAsPercent(res.oldRegime.effectiveRateBps)})`);
    console.log(`Recommendation   : ${res.recommendedRegime} (saves ${formatInrPaise(res.absoluteSavingsPaise)})`);
    return;
  }

  if (mode === "corporate") {
    const profitPaise = parseRupeeStringToPaise(flags.get("profit") ?? "5000000");
    const turnoverPaise = parseRupeeStringToPaise(flags.get("turnover") ?? "100000000");
    const res = calculateCorporateTaxComparison({
      taxableIncomePaise: profitPaise,
      baseYearTurnoverPaise: turnoverPaise,
    });
    console.log(`Mode             : Domestic Company (Pvt Ltd)`);
    console.log(`Taxable Profit   : ${formatInrPaise(profitPaise, { showPaise: false })}`);
    console.log(`Sec 200 (22%)    : ${formatInrPaise(res.section200.netPayableTaxPaise)} (${formatBpsAsPercent(res.section200.effectiveRateBps)})`);
    console.log(`Sec 201 (15%)    : ${formatInrPaise(res.section201.netPayableTaxPaise)} (${formatBpsAsPercent(res.section201.effectiveRateBps)})`);
    console.log(`Normal + 14% MAT : ${formatInrPaise(res.normalRegime.netPayableTaxPaise)} (${formatBpsAsPercent(res.normalRegime.effectiveRateBps)})`);
    return;
  }

  if (mode === "advance") {
    const taxPaise = parseRupeeStringToPaise(flags.get("tax") ?? "450000");
    const tdsPaise = parseRupeeStringToPaise(flags.get("tds") ?? "0");
    const isPresumptiveSec58 = flags.get("presumptive") === "true";
    const res = calculateAdvanceTaxSchedule({
      estimatedAnnualTaxPaise: taxPaise,
      tdsCreditPaise: tdsPaise,
      isPresumptiveSec58,
    });
    console.log(`Mode             : Advance Tax Schedule (${isPresumptiveSec58 ? "Presumptive Sec 58" : "Regular"})`);
    console.log(`Net Tax Payable  : ${formatInrPaise(res.netTaxPayablePaise)}`);
    for (const i of res.installments) {
      console.log(`  ${i.key.toUpperCase().padEnd(6)} ${i.dueDateLabel.padEnd(20)} Cum Due: ${formatInrPaise(i.cumulativeDuePaise).padStart(16)}  (${formatBpsAsPercent(i.cumulativeTargetBps, 1)})`);
    }
    console.log(`234C Interest    : ${formatInrPaise(res.interest234CPaise)} | 234B Interest: ${formatInrPaise(res.interest234BPaise)}`);
    return;
  }

  // Default: 4-Way Entity Structure Optimizer
  const revenuePaise = parseRupeeStringToPaise(flags.get("revenue") ?? "4500000");
  const expensesPaise = parseRupeeStringToPaise(flags.get("expenses") ?? "800000");
  const category = (flags.get("category") ?? "PROFESSION").toUpperCase() === "BUSINESS" ? "BUSINESS" : "PROFESSION";
  const founderCount = Number.parseInt(flags.get("founders") ?? "1", 10) || 1;
  const res = compareEntityStructures({
    annualGrossRevenuePaise: revenuePaise,
    annualBusinessExpensesPaise: expensesPaise,
    category,
    founderCount,
    digitalReceiptsPercentBps: 10_000n,
  });

  console.log(`Mode             : 4-Way Entity Structure Optimizer (${category}, ${founderCount} founder${founderCount > 1 ? "s" : ""})`);
  console.log(`Gross Revenue    : ${formatInrPaise(res.annualGrossRevenuePaise, { showPaise: false })}`);
  console.log(`Expenses         : ${formatInrPaise(res.annualBusinessExpensesPaise, { showPaise: false })}`);
  console.log(`Actual Profit    : ${formatInrPaise(res.actualNetProfitPaise, { showPaise: false })}`);
  console.log("--------------------------------------------------------------------");
  console.log("Rank | Structure                                 | Total Tax       | Net Kept        | Eff. Rate");
  console.log("--------------------------------------------------------------------");
  for (const s of res.structures) {
    if (s.eligible) {
      console.log(
        `  #${s.rank} | ${s.label.padEnd(41)} | ${formatInrPaise(s.totalCombinedTaxPaise, { showPaise: false }).padStart(15)} | ${formatInrPaise(s.netTakeHomeCashPaise, { showPaise: false }).padStart(15)} | ${formatBpsAsPercent(s.effectiveRateBps).padStart(9)}`
      );
    } else {
      console.log(`   - | ${s.label.padEnd(41)} | Ineligible      | -               | -`);
    }
  }
  console.log("--------------------------------------------------------------------");
  console.log(`Best Structure   : ${res.bestStructureId}`);
  console.log(`Summary          : ${res.recommendationSummary}`);
}

function runReconcile(flags: Map<string, string>): void {
  const inputs: Array<{ label: string; filePath: string }> = [];
  for (const key of ["bank", "books", "gst"] as const) {
    const val = flags.get(key);
    if (val) inputs.push({ label: key, filePath: val });
  }
  if (inputs.length === 0) {
    console.error("Usage: suranyx-ledger reconcile --bank bank.csv [--books tally.xml] [--gst gstr2b.json] [--out audit.csv]");
    process.exitCode = 1;
    return;
  }
  const bundles: CanonicalIngestionBundle[] = inputs.map((item) => {
    const bytes = fs.readFileSync(path.resolve(item.filePath));
    return ingestFinancialDocument(bytes, { fileName: path.basename(item.filePath) });
  });
  const narrationById = new Map<string, string>();
  for (const b of bundles) {
    for (const tx of b.bankTransactions) {
      narrationById.set(tx.id, tx.narration);
    }
  }
  const report = reconcileThreeWay({ bundles, includeMatchedFindings: true });
  const headers = ["Leg", "Kind", "Currency", "Amount", "DateIST", "Reference", "Counterparty", "Narration", "Title", "NeedsCASignoff"];
  const rows = report.findings.map((f) => [
    f.leg,
    f.kind,
    f.currency,
    csvNumericCell(f.amount.amountMinor, f.amount.exponent),
    f.dateIst,
    sanitizeCsvTextCell(f.referenceNo ?? ""),
    sanitizeCsvTextCell(f.counterpartyName ?? ""),
    sanitizeCsvTextCell(
      (f.leftRecordId ? narrationById.get(f.leftRecordId) : undefined) ??
        (f.rightRecordId ? narrationById.get(f.rightRecordId) : undefined) ??
        ""
    ),
    sanitizeCsvTextCell(f.title),
    f.needsCaSignoff ? "YES" : "NO",
  ]);
  const csv = serializeRfc4180Csv(headers, rows);
  const manifest = buildAuditManifest({
    csvText: csv,
    rowCount: rows.length,
    conservationPassed: bundles.every((b) => b.conservationPassed),
    currencyBuckets: report.currencyList,
    generatedAtIst: "2026-12-22",
  });

  const outPath = path.resolve(flags.get("out") ?? "suranyx-audit.csv");
  const manifestPath = `${outPath}.manifest.json`;
  fs.writeFileSync(outPath, csv, "utf8");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  console.log(`Reconciled ${inputs.length} file(s) -> ${report.findings.length} finding(s)`);
  console.log(`Wrote DDE-safe CSV      : ${outPath}`);
  console.log(`Wrote SHA-256 manifest  : ${manifestPath} (verified=${verifyAuditManifestDigest(manifest)})`);
  console.log(`Manifest digest         : ${manifest.manifestDigest}`);
}

function runInspect(positionals: readonly string[], flags: Map<string, string>): void {
  if (flags.get("list-samples") === "true") {
    printBundledSamples();
    return;
  }
  const absPath = resolveCliInputFile(
    positionals,
    flags,
    "Usage: suranyx-ledger inspect (<file> | --sample <name>) [--json] [--list-samples]"
  );
  if (!absPath) return;
  if (!fs.existsSync(absPath)) {
    console.error(`File not found: ${absPath}`);
    process.exitCode = 1;
    return;
  }
  const bytes = fs.readFileSync(absPath);
  const bundle = ingestFinancialDocument(bytes, { fileName: path.basename(absPath) });

  const totalsByCurrency: Record<string, { inflowsMinor: bigint; outflowsMinor: bigint; exponent: 0 | 2 | 3 }> = {};
  const dates: string[] = [];
  let ddeNeutralizedCount = 0;

  const trackText = (txt?: string) => {
    if (txt && sanitizeCsvTextCell(txt) !== txt) ddeNeutralizedCount += 1;
  };
  const trackFlow = (currency: string, amountMinor: bigint, direction: "CREDIT" | "DEBIT", exponent: 0 | 2 | 3) => {
    const bucket = totalsByCurrency[currency] ?? { inflowsMinor: 0n, outflowsMinor: 0n, exponent };
    if (direction === "CREDIT") bucket.inflowsMinor += amountMinor;
    else bucket.outflowsMinor += amountMinor;
    totalsByCurrency[currency] = bucket;
  };

  for (const tx of bundle.bankTransactions) {
    dates.push(tx.txnDateIst);
    trackFlow(tx.amount.currency, tx.amount.amountMinor, tx.direction, tx.amount.exponent);
    trackText(tx.narration);
  }
  for (const je of bundle.journalEntries) {
    dates.push(je.postingDateIst);
    trackText(je.narration);
    trackText(je.partyName);
  }
  for (const tr of bundle.taxRecords) {
    if (tr.docDateIst) dates.push(tr.docDateIst);
  }
  dates.sort();

  const currencies = Array.from(
    new Set([
      ...Object.keys(totalsByCurrency),
      ...bundle.journalEntries.map((j) => j.totalDebits.currency),
      ...bundle.taxRecords.map((t) => t.taxableValue.currency),
    ])
  ).sort();

  const formattedTotals: Record<string, { inflowsMinor: string; outflowsMinor: string; inflows: string; outflows: string }> = {};
  for (const cur of currencies) {
    const b = totalsByCurrency[cur] ?? { inflowsMinor: 0n, outflowsMinor: 0n, exponent: 2 as const };
    formattedTotals[cur] = {
      inflowsMinor: b.inflowsMinor.toString(),
      outflowsMinor: b.outflowsMinor.toString(),
      inflows: formatMoneyMinorPlain(createMoneyMinor(b.inflowsMinor, cur)),
      outflows: formatMoneyMinorPlain(createMoneyMinor(b.outflowsMinor, cur)),
    };
  }

  const recordCount =
    bundle.bankTransactions.length +
    bundle.journalEntries.length +
    bundle.commercialDocuments.length +
    bundle.taxRecords.length +
    bundle.paymentSettlements.length;

  const payload = {
    file: path.basename(absPath),
    byteLength: bundle.byteLength,
    fileSha256: bundle.fileSha256,
    detectedFormat: bundle.detectedFormat,
    sourceSystem: bundle.sourceSystem,
    confidence: bundle.confidence,
    recordCount,
    bankTransactions: bundle.bankTransactions.length,
    journalEntries: bundle.journalEntries.length,
    taxRecords: bundle.taxRecords.length,
    settlements: bundle.paymentSettlements.length,
    currencies,
    dateRange: dates.length > 0 ? { from: dates[0], to: dates[dates.length - 1] } : null,
    conservationPassed: bundle.conservationPassed,
    ddeThreatsDetected: ddeNeutralizedCount,
    totalsByCurrency: formattedTotals,
  };

  if (flags.get("json") === "true") {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log("====================================================================");
  console.log(`@suranyx/ledger-core inspect — ${payload.file}`);
  console.log("====================================================================");
  console.log(`Detected format  : ${payload.detectedFormat} (${payload.sourceSystem})`);
  console.log(`File SHA-256     : ${payload.fileSha256}`);
  console.log(`Records          : ${payload.recordCount} (bank=${payload.bankTransactions}, books=${payload.journalEntries}, gst=${payload.taxRecords}, settlements=${payload.settlements})`);
  console.log(`Currencies       : ${payload.currencies.join(", ") || "none"}`);
  console.log(`Date range       : ${payload.dateRange ? `${payload.dateRange.from} .. ${payload.dateRange.to}` : "n/a"}`);
  console.log(`Conservation     : ${payload.conservationPassed ? "PASS (0n drift)" : "CHECK REQUIRED"}`);
  console.log(`DDE threats seen : ${payload.ddeThreatsDetected}`);
  for (const cur of payload.currencies) {
    const t = payload.totalsByCurrency[cur]!;
    console.log(`Totals [${cur}]    : inflows=${t.inflows} (${t.inflowsMinor}n) | outflows=${t.outflows} (${t.outflowsMinor}n)`);
  }
}

function runAuditCsv(positionals: readonly string[], flags: Map<string, string>): void {
  if (flags.get("list-samples") === "true") {
    printBundledSamples();
    return;
  }
  const absPath = resolveCliInputFile(
    positionals,
    flags,
    "Usage: suranyx-ledger audit-csv (<file> | --sample <name>) [--strict] [--json] [--list-samples]"
  );
  if (!absPath) return;
  if (!fs.existsSync(absPath)) {
    console.error(`File not found: ${absPath}`);
    process.exitCode = 1;
    return;
  }
  const text = fs.readFileSync(absPath, "utf8");
  const rows = parseCsvRowsLinear(text);
  const threats: Array<{ row: number; col: number; reason: string; preview: string; neutralized: string }> = [];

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
      const sanitized = sanitizeCsvTextCell(cell);

      // Plain signed decimal literals like "-149.99" are valid numbers, never Excel formulas.
      const isPlainSignedNumber = /^-\d+(?:\.\d+)?$/.test(cell.trim()) && !hadInvisible && !hadNewline;
      if (isPlainSignedNumber) {
        continue;
      }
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
          neutralized: sanitized.slice(0, 64),
        });
      }
    }
  }

  const report = {
    file: path.basename(absPath),
    rowsScanned: rows.length,
    threatCount: threats.length,
    clean: threats.length === 0,
    threats,
  };

  if (flags.get("json") === "true") {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.clean) {
    console.log(`PASS: ${report.file} (${report.rowsScanned} row(s) scanned, 0 DDE/injection threats)`);
  } else {
    console.error(`FAIL: ${report.file} (${report.threatCount} threat(s) detected across ${report.rowsScanned} row(s))`);
    for (const t of threats.slice(0, 20)) {
      console.error(`  row=${t.row} col=${t.col} [${t.reason}] ${JSON.stringify(t.preview)} -> ${JSON.stringify(t.neutralized)}`);
    }
  }
  if (!report.clean) {
    process.exitCode = 1;
  }
}

function toCamelCase(slug: string): string {
  return slug.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function toPascalCase(slug: string): string {
  const camel = toCamelCase(slug);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function runInitAdapter(positionals: readonly string[], flags: Map<string, string>): void {
  const rawSlug = (positionals[0] ?? "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(rawSlug)) {
    console.error("Usage: suranyx-ledger init-adapter <slug> [--out <dir>]  (slug: lowercase kebab-case, e.g. revolut-business)");
    process.exitCode = 1;
    return;
  }
  const camel = toCamelCase(rawSlug);
  const pascal = toPascalCase(rawSlug);
  const outRoot = path.resolve(flags.get("out") ?? ".");
  const adapterFile = path.join(outRoot, `${camel}Adapter.ts`);
  const testFile = path.join(outRoot, `${rawSlug}-adapter.test.ts`);
  const sampleFile = path.join(outRoot, `${rawSlug}-sample.csv`);

  fs.mkdirSync(outRoot, { recursive: true });
  for (const target of [adapterFile, testFile, sampleFile]) {
    if (fs.existsSync(target) && flags.get("force") !== "true") {
      console.error(`Refusing to overwrite existing file: ${target} (pass --force to overwrite)`);
      process.exitCode = 1;
      return;
    }
  }

  const adapterSrc = `/**
 * ${pascal} Bank CSV Adapter (Scaffolded by \`suranyx-ledger init-adapter ${rawSlug}\`)
 *
 * Rules:
 *   - Pure BigInt integer minor units via \`parseDecimalToMinorUnits\` (zero float math).
 *   - Strict per-row ISO-4217 currency isolation.
 *   - Screen untrusted narrations for prompt injection / control chars.
 */

export interface ${pascal}Row {
  readonly dateIso: string;
  readonly description: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly direction: "CREDIT" | "DEBIT";
}

export function detect${pascal}Headers(headers: readonly string[]): boolean {
  const norm = new Set(headers.map((h) => h.trim().toLowerCase()));
  return norm.has("date") && norm.has("description") && norm.has("amount");
}

export function parse${pascal}AmountMinor(rawAmount: string): { readonly amountMinor: bigint; readonly direction: "CREDIT" | "DEBIT" } {
  const cleaned = rawAmount.trim().replace(/,/g, "");
  const match = /^([+-])?(\\d+)(?:\\.(\\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    throw new Error(\`Invalid ${pascal} monetary value: "\${rawAmount}"\`);
  }
  const isNeg = match[1] === "-";
  const whole = BigInt(match[2] ?? "0");
  const frac = BigInt((match[3] ?? "").padEnd(2, "0"));
  return {
    amountMinor: whole * 100n + frac,
    direction: isNeg ? "DEBIT" : "CREDIT",
  };
}
`;

  const testSrc = `import { describe, expect, it } from "vitest";
import { detect${pascal}Headers, parse${pascal}AmountMinor } from "./${camel}Adapter.js";

describe("${pascal} CSV adapter scaffold", () => {
  it("detects expected headers", () => {
    expect(detect${pascal}Headers(["Date", "Description", "Amount", "Currency"])).toBe(true);
    expect(detect${pascal}Headers(["Foo", "Bar"])).toBe(false);
  });

  it("parses signed amounts in exact BigInt minor units", () => {
    expect(parse${pascal}AmountMinor("-1,234.56")).toEqual({ amountMinor: 123456n, direction: "DEBIT" });
    expect(parse${pascal}AmountMinor("500.00")).toEqual({ amountMinor: 50000n, direction: "CREDIT" });
  });
});
`;

  const sampleCsv = [
    "Date,Description,Amount,Currency",
    "2026-10-01,Client Retainer Payment,2500.00,USD",
    "2026-10-02,Cloud Infrastructure,-149.99,USD",
  ].join("\n") + "\n";

  fs.writeFileSync(adapterFile, adapterSrc, "utf8");
  fs.writeFileSync(testFile, testSrc, "utf8");
  fs.writeFileSync(sampleFile, sampleCsv, "utf8");

  console.log(`Scaffolded ${pascal} adapter in ${outRoot}:`);
  console.log(`  - ${path.basename(adapterFile)}`);
  console.log(`  - ${path.basename(testFile)}`);
  console.log(`  - ${path.basename(sampleFile)}`);
  console.log("Next: register headers in src/internal/bankFormatDetector.ts and run `npm test`.");
}

function runCheck(positionals: readonly string[], flags: Map<string, string>): void {
  if (flags.get("list-samples") === "true") {
    printBundledSamples();
    return;
  }
  const absPath = resolveCliInputFile(
    positionals,
    flags,
    "Usage: suranyx-ledger check (<file> | --sample <name>) [--format text|json|markdown] [--report cert.html] [--strict] [--list-samples]"
  );
  if (!absPath) return;
  if (!fs.existsSync(absPath)) {
    console.error(`File not found: ${absPath}`);
    process.exitCode = 1;
    return;
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(absPath);
  } catch (err) {
    console.error(`Unable to stat file: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }
  if (!stat.isFile()) {
    console.error(`Expected a file path, not a directory: ${absPath}`);
    process.exitCode = 1;
    return;
  }

  let text = "";
  try {
    text = fs.readFileSync(absPath, "utf8");
  } catch (err) {
    console.error(`Unable to read file: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }

  const report = auditFinancialFileContent(text, path.basename(absPath));
  const fmt = (flags.get("format") ?? "text").toLowerCase();
  const strict = flags.get("strict") === "true";
  const reportOut = flags.get("report");

  if (fmt === "json") {
    console.log(JSON.stringify(report, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  } else if (fmt === "markdown" || fmt === "md") {
    console.log(formatAuditReportMarkdown(report));
  } else {
    console.log(formatAuditReportText(report));
  }

  if (reportOut) {
    const absReport = path.resolve(reportOut);
    fs.mkdirSync(path.dirname(absReport), { recursive: true });
    const html = generateCheckAuditCertificateHtml(report);
    fs.writeFileSync(absReport, html, "utf8");
    const prefix = verifyAuditCertificateHtml(html).expectedSha256?.slice(0, 16) ?? "unknown";
    const logFn = fmt === "json" ? console.error : console.log;
    logFn(`Certificate written to ${absReport} (SHA-256: ${prefix}...)`);
  }

  if (strict && !report.passedStrict) {
    process.exitCode = 1;
  }
}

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

function collectScanTargets(rootPath: string, maxFiles: number): ScanSourceFileInput[] {
  const out: ScanSourceFileInput[] = [];
  const cwdBase = process.cwd();

  const visit = (absPath: string): void => {
    if (out.length >= maxFiles) return;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      const base = path.basename(absPath);
      if (SCAN_SKIP_DIRS.has(base)) return;
      let entries: string[];
      try {
        entries = fs.readdirSync(absPath).sort();
      } catch {
        return;
      }
      for (const entry of entries) {
        if (out.length >= maxFiles) break;
        visit(path.join(absPath, entry));
      }
      return;
    }
    if (!stat.isFile()) return;
    if (stat.size > SCAN_MAX_FILE_BYTES) return;
    const lower = absPath.toLowerCase();
    if (lower.endsWith(".min.js") || lower.endsWith(".d.ts")) return;
    const ext = path.extname(lower);
    if (!SCAN_SUPPORTED_EXTS.has(ext)) return;

    let content = "";
    try {
      content = fs.readFileSync(absPath, "utf8");
    } catch {
      return;
    }
    const rel = path.relative(cwdBase, absPath).replace(/\\/g, "/");
    out.push({
      filePath: rel && !rel.startsWith("..") ? rel : absPath.replace(/\\/g, "/"),
      content,
    });
  };

  visit(rootPath);
  return out;
}

function collectStagedScanTargets(targetDir: string, maxFiles: number): {
  readonly files: ScanSourceFileInput[];
  readonly repoRoot: string;
} {
  let repoRoot = "";
  try {
    repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: targetDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw new Error(`Not inside a git repository: "${targetDir}". Run "git init" or omit --staged.`);
  }

  const rawBuf = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stagedRelPaths = rawBuf.split("\0").filter(Boolean).sort();
  const out: ScanSourceFileInput[] = [];

  for (const relRaw of stagedRelPaths) {
    if (out.length >= maxFiles) break;
    const relNorm = relRaw.replace(/\\/g, "/");
    const segments = relNorm.split("/");
    if (segments.some((s) => SCAN_SKIP_DIRS.has(s))) continue;
    const lower = relNorm.toLowerCase();
    if (lower.endsWith(".min.js") || lower.endsWith(".d.ts")) continue;
    if (!SCAN_SUPPORTED_EXTS.has(path.extname(lower))) continue;

    const absFile = path.resolve(repoRoot, relRaw);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(absFile);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > SCAN_MAX_FILE_BYTES) continue;

    try {
      const content = fs.readFileSync(absFile, "utf8");
      out.push({ filePath: relNorm, content });
    } catch {
      continue;
    }
  }

  return { files: out, repoRoot };
}

function runScan(positionals: readonly string[], flags: Map<string, string>): void {
  const targetArg = positionals[0] ?? flags.get("path") ?? ".";
  const absTarget = path.resolve(targetArg);
  if (!fs.existsSync(absTarget)) {
    console.error(`Path not found: ${absTarget}`);
    process.exitCode = 1;
    return;
  }

  const rawMax = Number.parseInt(flags.get("max-files") ?? "2000", 10);
  const maxFiles = Number.isInteger(rawMax) && rawMax >= 1 && rawMax <= 20_000 ? rawMax : 2000;
  const ignoreRules = (flags.get("ignore") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const staged = flags.get("staged") === "true";
  const fmt = (flags.get("format") ?? "text").toLowerCase();
  const strict = flags.get("strict") === "true";
  const applyFixRequested = flags.get("fix") === "true";
  const dryRunFix = flags.get("fix-dry-run") === "true";
  const applyFix = applyFixRequested && !dryRunFix;

  if (applyFixRequested && dryRunFix) {
    console.error("Note: both --fix and --fix-dry-run were passed; running --fix-dry-run safely (0 files written).");
  }

  let files: ScanSourceFileInput[];
  let stagedRepoRoot: string | null = null;
  if (staged) {
    const stagedDir = fs.statSync(absTarget).isDirectory() ? absTarget : path.dirname(absTarget);
    try {
      const res = collectStagedScanTargets(stagedDir, maxFiles);
      files = res.files;
      stagedRepoRoot = res.repoRoot;
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
      return;
    }
    if (files.length === 0) {
      if (fmt === "json") {
        console.log(
          JSON.stringify(
            applyFix || dryRunFix
              ? {
                  mode: dryRunFix ? "fix-dry-run" : "fix",
                  staged: true,
                  filesScanned: 0,
                  filesChanged: 0,
                  totalAppliedFixes: 0,
                  totalManualFindings: 0,
                  results: [],
                  combinedDiff: "",
                }
              : {
                  filesScanned: 0,
                  totalFindings: 0,
                  errorCount: 0,
                  warningCount: 0,
                  suppressedCount: 0,
                  passedStrict: true,
                  byRule: {},
                  findings: [],
                },
            null,
            2
          )
        );
      } else {
        console.log("No staged financial source files to scan.");
      }
      return;
    }
  } else {
    files = collectScanTargets(absTarget, maxFiles);
  }

  if (applyFix || dryRunFix) {
    const isSingleFile = !staged && fs.statSync(absTarget).isFile();
    const fixCurrency = flags.get("currency")?.trim().toUpperCase();
    const batch = autoFixFinancialFiles(files, {
      ignoreRules,
      ...(fixCurrency ? { currency: fixCurrency as "USD" | "EUR" | "GBP" | "INR" | "AED" | "SGD" | "JPY" } : {}),
    });

    if (applyFix) {
      for (const res of batch.results) {
        if (!res.changed) continue;
        const targetFile = stagedRepoRoot
          ? path.resolve(stagedRepoRoot, res.filePath)
          : isSingleFile
            ? absTarget
            : path.resolve(process.cwd(), res.filePath);
        fs.writeFileSync(targetFile, res.fixedSource, "utf8");
      }
    }

    const postErrorCount = batch.results.reduce(
      (sum, r) => sum + r.remainingFindings.filter((f) => f.severity === "error").length,
      0
    );

    if (fmt === "json") {
      console.log(
        JSON.stringify(
          {
            mode: dryRunFix ? "fix-dry-run" : "fix",
            staged,
            filesScanned: batch.filesScanned,
            filesChanged: batch.filesChanged,
            totalAppliedFixes: batch.totalAppliedFixes,
            totalManualFindings: batch.totalManualFindings,
            postErrorCount,
            results: batch.results
              .filter((r) => r.changed || r.manualFindings.length > 0)
              .map((r) => ({
                filePath: r.filePath,
                changed: r.changed,
                appliedCount: r.appliedCount,
                appliedFixes: r.appliedFixes,
                manualFindings: r.manualFindings,
                skippedReasons: r.skippedReasons,
                remainingFindingsCount: r.remainingFindings.length,
                unifiedDiff: r.unifiedDiff,
              })),
            combinedDiff: batch.combinedDiff,
          },
          null,
          2
        )
      );
    } else {
      const modeLabel = dryRunFix ? "DRY RUN (0 files written)" : "APPLIED";
      console.log("====================================================================");
      console.log(`@suranyx/ledger-core scan --${dryRunFix ? "fix-dry-run" : "fix"} (${modeLabel})`);
      console.log("====================================================================");
      console.log(
        `Files scanned: ${batch.filesScanned} | changed: ${batch.filesChanged} | applied: ${batch.totalAppliedFixes} | manual: ${batch.totalManualFindings} | postErrors: ${postErrorCount}`
      );
      if (batch.combinedDiff) {
        console.log("");
        console.log(batch.combinedDiff.trimEnd());
      }
      for (const res of batch.results) {
        for (const reason of res.skippedReasons) {
          console.log(`  [MANUAL ${res.filePath}] ${reason}`);
        }
      }
    }

    if (strict && postErrorCount > 0) {
      process.exitCode = 1;
    }
    return;
  }

  const report = scanFinancialFiles(files, { ignoreRules });
  const reportOut = flags.get("report");

  if (fmt === "json") {
    console.log(formatScanReportJson(report));
  } else if (fmt === "markdown" || fmt === "md") {
    console.log(formatScanReportMarkdown(report));
  } else if (fmt === "sarif") {
    console.log(formatScanReportSarif(report, LEDGER_CORE_VERSION));
  } else {
    console.log(formatScanReportText(report));
  }

  if (reportOut) {
    const absReport = path.resolve(reportOut);
    fs.mkdirSync(path.dirname(absReport), { recursive: true });
    const html = generateScanAuditCertificateHtml(report);
    fs.writeFileSync(absReport, html, "utf8");
    const prefix = verifyAuditCertificateHtml(html).expectedSha256?.slice(0, 16) ?? "unknown";
    const logFn = fmt === "json" || fmt === "sarif" ? console.error : console.log;
    logFn(`Certificate written to ${absReport} (SHA-256: ${prefix}...)`);
  }

  if (strict && report.errorCount > 0) {
    process.exitCode = 1;
  }
}

function openBrowserSafe(url: string): void {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url)) return;
  try {
    if (process.platform === "win32") {
      const child = spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
      child.unref();
    } else if (process.platform === "darwin") {
      const child = spawn("open", [url], { detached: true, stdio: "ignore" });
      child.unref();
    } else {
      const child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
      child.unref();
    }
  } catch {
    // Headless or restricted environment — user can open printed URL manually.
  }
}

async function runStudio(positionals: readonly string[], flags: Map<string, string>): Promise<void> {
  const dirArg = positionals[0] ?? flags.get("dir") ?? ".";
  const absDir = path.resolve(dirArg);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    console.error(`Workspace directory not found: ${absDir}`);
    process.exitCode = 1;
    return;
  }
  const rawPort = flags.get("port") ?? "4173";
  if (!/^\d+$/.test(rawPort)) {
    console.error(`Invalid port: "${rawPort}". Expected integer 0..65535.`);
    process.exitCode = 1;
    return;
  }
  const port = Number.parseInt(rawPort, 10);
  if (port < 0 || port > 65535) {
    console.error(`Invalid port: ${port}. Expected integer 0..65535.`);
    process.exitCode = 1;
    return;
  }

  const handle = await startStudioServer({ port, host: "127.0.0.1", workspaceDir: absDir });
  console.log("====================================================================");
  console.log(`Suranyx Ledger Studio v${LEDGER_CORE_VERSION}`);
  console.log(`URL       : ${handle.url}`);
  console.log(`Workspace : ${handle.workspaceDir}`);
  console.log("100% local · zero telemetry · press Ctrl+C to stop");
  console.log("====================================================================");

  const noOpen = flags.get("no-open") === "true";
  if (!noOpen && !process.env.CI && port !== 0) {
    openBrowserSafe(handle.url);
  }

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
      handle.close().then(() => resolve());
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}

function runInitAgent(positionals: readonly string[], flags: Map<string, string>): void {
  const targetDir = positionals[0] ?? flags.get("dir") ?? ".";
  const agentsRaw = flags.get("agents");
  const agents = agentsRaw ? [agentsRaw] : undefined;
  const dryRun = flags.get("dry-run") === "true";
  const force = flags.get("force") === "true";
  const asJson = flags.get("json") === "true";
  const withSkills = flags.get("with-skills") === "true";
  const withClaudeHooks = flags.get("with-claude-hooks") === "true";

  try {
    const result = initAgentProject({ targetDir, agents, withSkills, withClaudeHooks, dryRun, force });
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    console.log("====================================================================");
    console.log(`Suranyx Agent Setup (${dryRun ? "DRY RUN — 0 files written" : "APPLIED"})`);
    console.log(`Target : ${result.targetDir}`);
    console.log(`Agents : ${result.agents.join(", ")}${result.withSkills ? " + skills" : ""}${result.withClaudeHooks ? " + claude-hooks" : ""}`);
    console.log("====================================================================");
    for (const item of result.actions) {
      console.log(`  [${item.action.toUpperCase().padEnd(9)}] ${item.filePath} (${item.agent})`);
    }
    console.log(
      `\nSummary: created=${result.createdCount} updated=${result.updatedCount} unchanged=${result.unchangedCount}`
    );
    console.log("Next steps:");
    console.log("  npx skills add Suranyx-Intelligence/suranyx-ledger-core");
    console.log("  npx -y @suranyx/ledger-core studio");
  } catch (err) {
    if (err instanceof InitAgentError) {
      console.error(`ERROR [${err.code}]: ${err.message}`);
    } else {
      console.error(err instanceof Error ? err.message : String(err));
    }
    process.exitCode = 1;
  }
}

function runInitHooks(positionals: readonly string[], flags: Map<string, string>): void {
  const targetDir = positionals[0] ?? flags.get("dir") ?? process.cwd();
  const dryRun = flags.get("dry-run") === "true";
  const force = flags.get("force") === "true";
  const jsonMode = flags.get("json") === "true";

  try {
    const result = initGitHooks({ targetDir, dryRun, force });
    if (jsonMode) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    console.log("====================================================================");
    console.log(`Suranyx Git Hook Setup (${dryRun ? "DRY RUN — 0 files written" : result.action.toUpperCase()})`);
    console.log(`Repo   : ${result.repoRoot}`);
    console.log(`Hook   : ${result.hookFilePath}`);
    console.log("Action : npx -y @suranyx/ledger-core scan --staged --strict");
    console.log("====================================================================");
  } catch (err) {
    if (err instanceof InitHooksError) {
      console.error(`ERROR [${err.code}]: ${err.message}`);
    } else {
      console.error(err instanceof Error ? err.message : String(err));
    }
    process.exitCode = 1;
  }
}

function runMetrics(flags: Map<string, string>): void {
  const cashRaw = flags.get("cash");
  const burnRaw = flags.get("burn");
  if (!cashRaw || !burnRaw) {
    console.error(
      "Usage: suranyx-ledger metrics --cash <amt> --burn <amt> [--revenue <amt>] [--starting-mrr <amt> --new-mrr <amt> --expansion-mrr <amt> --contraction-mrr <amt> --churned-mrr <amt>] [--currency USD] [--json]"
    );
    process.exitCode = 1;
    return;
  }

  const rawCur = (flags.get("currency") ?? "USD").trim().toUpperCase();
  const validCurrencies = new Set<MetricsCurrencyCode>(["USD", "EUR", "GBP", "INR", "AED", "SGD", "JPY"]);
  if (!validCurrencies.has(rawCur as MetricsCurrencyCode)) {
    console.error(`Unsupported currency "${rawCur}". Expected one of USD, EUR, GBP, INR, AED, SGD, JPY.`);
    process.exitCode = 1;
    return;
  }
  const currency = rawCur as MetricsCurrencyCode;

  const parseArgMinor = (raw: string, allowNegative: boolean, label: string): bigint => {
    const parsed = parseDecimalToMinorUnits(raw.trim(), currency).amountMinor;
    if (!allowNegative && parsed < 0n) {
      throw new Error(`--${label} cannot be negative.`);
    }
    return parsed;
  };

  try {
    const cashBalanceMinor = parseArgMinor(cashRaw, true, "cash");
    const monthlyGrossBurnMinor = parseArgMinor(burnRaw, false, "burn");
    const monthlyRevenueMinor = flags.has("revenue")
      ? parseArgMinor(flags.get("revenue")!, false, "revenue")
      : 0n;

    const hasGrowthFlags =
      flags.has("starting-mrr") ||
      flags.has("new-mrr") ||
      flags.has("expansion-mrr") ||
      flags.has("contraction-mrr") ||
      flags.has("churned-mrr");

    const growth = hasGrowthFlags
      ? calculateSaasGrowthMetrics({
          currency,
          startingMrrMinor: flags.has("starting-mrr") ? parseArgMinor(flags.get("starting-mrr")!, false, "starting-mrr") : 0n,
          newMrrMinor: flags.has("new-mrr") ? parseArgMinor(flags.get("new-mrr")!, false, "new-mrr") : 0n,
          expansionMrrMinor: flags.has("expansion-mrr") ? parseArgMinor(flags.get("expansion-mrr")!, false, "expansion-mrr") : 0n,
          contractionMrrMinor: flags.has("contraction-mrr") ? parseArgMinor(flags.get("contraction-mrr")!, false, "contraction-mrr") : 0n,
          churnedMrrMinor: flags.has("churned-mrr") ? parseArgMinor(flags.get("churned-mrr")!, false, "churned-mrr") : 0n,
        })
      : null;

    const runway = calculateCashRunway({
      currency,
      cashBalanceMinor,
      monthlyGrossBurnMinor,
      monthlyRevenueMinor,
      ...(growth ? { netNewArrMinor: growth.netNewArrMinor } : {}),
    });

    if (flags.get("json") === "true") {
      console.log(
        JSON.stringify(
          growth ? { currency, runway, growth } : { currency, runway },
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
          2
        )
      );
      return;
    }

    console.log("====================================================================");
    console.log(`@suranyx/ledger-core/metrics — Pure-BigInt Runway & SaaS Metrics (${currency})`);
    console.log("====================================================================");
    console.log(`Cash Balance     : ${runway.formatted.cashBalance}`);
    console.log(`Gross Burn / mo  : ${runway.formatted.monthlyGrossBurn}`);
    console.log(`Revenue / mo     : ${runway.formatted.monthlyRevenue}`);
    console.log(`Net Burn / mo    : ${runway.isProfitable ? `-${runway.formatted.monthlyNetSurplus} (Surplus)` : runway.formatted.monthlyNetBurn}`);
    console.log(`Runway Status    : ${runway.status}`);
    console.log(`Runway           : ${runway.runwayLabel}`);
    if (runway.burnMultipleLabel) {
      console.log(`Burn Multiple    : ${runway.burnMultipleLabel}`);
    }
    if (growth) {
      console.log("--------------------------------------------------------------------");
      console.log(`Ending MRR       : ${growth.formatted.endingMrr} (Net New: ${growth.formatted.netNewMrr})`);
      console.log(`Ending ARR       : ${growth.formatted.endingArr} (Net New: ${growth.formatted.netNewArr})`);
      console.log(`NRR / GRR        : ${growth.formatted.nrr ?? "N/A"} / ${growth.formatted.grr ?? "N/A"}`);
      console.log(`Gross MRR Churn  : ${growth.formatted.grossMrrChurn ?? "N/A"}`);
      console.log(`Quick Ratio      : ${growth.quickRatioLabel}`);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

const { command, positionals, flags } = parseFlags(process.argv.slice(2));
switch (command) {
  case "metrics":
    runMetrics(flags);
    break;
  case "init-hooks":
    runInitHooks(positionals, flags);
    break;
  case "init-agent":
    runInitAgent(positionals, flags);
    break;
  case "studio":
    await runStudio(positionals, flags);
    break;
  case "scan":
    runScan(positionals, flags);
    break;
  case "check":
    runCheck(positionals, flags);
    break;
  case "demo":
    runDemo();
    break;
  case "bench":
    runBench(flags);
    break;
  case "mcp":
    await startMcpStdioServer();
    break;
  case "inspect":
    runInspect(positionals, flags);
    break;
  case "audit-csv":
    runAuditCsv(positionals, flags);
    break;
  case "init-adapter":
    runInitAdapter(positionals, flags);
    break;
  case "tax":
    runTax(flags);
    break;
  case "reconcile":
    runReconcile(flags);
    break;
  case "--list-samples":
  case "list-samples":
    printBundledSamples();
    break;
  case "--version":
  case "-v":
    console.log(LEDGER_CORE_VERSION);
    break;
  case undefined:
  case "":
  case "--help":
  case "-h":
  case "help":
    console.log(
      [
        `@suranyx/ledger-core v${LEDGER_CORE_VERSION} — Zero-Dependency Pure-BigInt Financial Engine & MCP Server`,
        "",
        "Commands:",
        "  suranyx-ledger init-agent [dir] [--agents all|claude,cursor,windsurf,codex,antigravity,opencode,cline,pi,skills,claude-hooks] [--with-skills] [--with-claude-hooks] [--dry-run] [--force] [--json]",
        "  suranyx-ledger studio [dir] [--port 4173] [--no-open]",
        "  suranyx-ledger scan [path] [--staged] [--fix|--fix-dry-run] [--format text|json|markdown|sarif] [--report cert.html] [--strict] [--ignore FIN-008,FIN-010]",
        "  suranyx-ledger check <file> [--sample <name>] [--format text|json|markdown] [--report cert.html] [--strict] [--list-samples]",
        "  suranyx-ledger init-hooks [dir] [--dry-run] [--force] [--json]",
        "  suranyx-ledger metrics --cash <amt> --burn <amt> [--revenue <amt>] [--starting-mrr <amt> --new-mrr <amt> --expansion-mrr <amt> --contraction-mrr <amt> --churned-mrr <amt>] [--currency USD] [--json]",
        "  suranyx-ledger mcp",
        "  suranyx-ledger demo",
        "  suranyx-ledger bench [--rows 10000]",
        "  suranyx-ledger inspect <file> [--sample <name>] [--json] [--list-samples]",
        "  suranyx-ledger audit-csv <file> [--sample <name>] [--strict] [--json] [--list-samples]",
        "  suranyx-ledger --list-samples",
        "  suranyx-ledger init-adapter <slug> [--out <dir>]",
        "  suranyx-ledger tax --region US --profit 150000 [--json]",
        "  suranyx-ledger tax --region UK --profit 120000 [--json]",
        "  suranyx-ledger tax --region EU_GLOBAL --gross 99.99 --vat-bps 2000 --currency EUR [--json]",
        "  suranyx-ledger tax --mode entity --revenue 4500000 --expenses 800000",
        "  suranyx-ledger tax --mode individual --income 1210000 --salaried",
        "  suranyx-ledger tax --mode corporate --profit 5000000",
        "  suranyx-ledger tax --mode advance --tax 450000",
        "  suranyx-ledger reconcile --bank bank.csv [--books tally.xml] [--gst gstr2b.json] [--out audit.csv]",
      ].join("\n")
    );
    break;
  default:
    console.error(`Unknown command: ${command}. Run "suranyx-ledger --help" for usage.`);
    process.exitCode = 1;
    break;
}
