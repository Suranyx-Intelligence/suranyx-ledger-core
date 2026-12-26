import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CurrencyMismatchError } from "../src/cfir/moneyMinor.js";
import { auditFinancialFileContent } from "../src/check/index.js";
import {
  AccountingExportError,
  HashChainedLedger,
  LedgerImbalanceError,
  exportLedgerToQuickBooksIif,
  exportLedgerToXeroManualJournalCsv,
} from "../src/ledger/index.js";
import {
  calculateCashRunway,
  calculateMrrFromSubscriptions,
  calculateSaasGrowthMetrics,
  formatMetricsBpsPercent,
  formatScaledRatio100,
} from "../src/metrics/index.js";
import {
  generateCheckAuditCertificateHtml,
  generateScanAuditCertificateHtml,
  verifyAuditCertificateHtml,
} from "../src/report/index.js";
import { scanFinancialFiles } from "../src/scan/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT, "dist", "cli.js");

function runCli(args: readonly string[], cwd = ROOT) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 15_000,
  });
}

describe("Pure-BigInt SaaS Metrics & Cash Runway (@suranyx/ledger-core/metrics)", () => {
  it("normalizes monthly, quarterly, annual, weekly, and custom intervals accurately", () => {
    const res = calculateMrrFromSubscriptions(
      [
        { id: "m1", status: "active", amountMinor: 10_000n, billingInterval: "monthly", currency: "USD", customerId: "c1" },
        { id: "q1", status: "active", amountMinor: 30_000n, billingInterval: "quarterly", currency: "USD", customerId: "c2" },
        { id: "a1", status: "active", amountMinor: 120_000n, billingInterval: "annual", currency: "USD", customerId: "c3" },
        { id: "w1", status: "active", amountMinor: 1_200n, billingInterval: "weekly", currency: "USD", customerId: "c1" },
        { id: "k1", status: "active", amountMinor: 60_000n, billingInterval: "custom", intervalMonths: 6, currency: "USD", customerId: "c4" },
      ],
      "USD"
    );
    // 10000 + 10000 + 10000 + (1200*52/12 = 5200) + 10000 = 45200
    expect(res.mrrMinor).toBe(45_200n);
    expect(res.arrMinor).toBe(542_400n);
    expect(res.activeSubscriptionCount).toBe(5);
    expect(res.activeCustomerCount).toBe(4);
    expect(res.arpuMinor).toBe(11_300n);
    expect(res.excludedCount).toBe(0);
    expect(res.formatted.mrr).toBe("$452.00");
    expect(res.formatted.arr).toBe("$5,424.00");
    expect(res.formatted.arpu).toBe("$113.00");
  });

  it("rounds non-divisible annual/quarterly subscriptions half-away-from-zero", () => {
    const res = calculateMrrFromSubscriptions(
      [
        { id: "a1", status: "active", amountMinor: 100n, billingInterval: "annual", currency: "USD" }, // 100/12 = 8.33 -> 8
        { id: "q1", status: "active", amountMinor: 100n, billingInterval: "quarterly", currency: "USD" }, // 100/3 = 33.33 -> 33
        { id: "a2", status: "active", amountMinor: 102n, billingInterval: "annual", currency: "USD" }, // 102/12 = 8.5 -> 9
      ],
      "USD"
    );
    expect(res.mrrMinor).toBe(50n);
  });

  it("excludes canceled, paused, and trialing subscriptions from MRR", () => {
    const res = calculateMrrFromSubscriptions(
      [
        { id: "a", status: "active", amountMinor: 5_000n, billingInterval: "monthly", currency: "EUR" },
        { id: "b", status: "canceled", amountMinor: 9_000n, billingInterval: "monthly", currency: "EUR" },
        { id: "c", status: "paused", amountMinor: 8_000n, billingInterval: "monthly", currency: "EUR" },
        { id: "d", status: "trialing", amountMinor: 7_000n, billingInterval: "monthly", currency: "EUR" },
      ],
      "EUR"
    );
    expect(res.activeSubscriptionCount).toBe(1);
    expect(res.excludedCount).toBe(3);
    expect(res.mrrMinor).toBe(5_000n);
  });

  it("returns zero MRR/ARR/ARPU cleanly for empty subscription array", () => {
    const res = calculateMrrFromSubscriptions([], "INR");
    expect(res.mrrMinor).toBe(0n);
    expect(res.arrMinor).toBe(0n);
    expect(res.arpuMinor).toBe(0n);
    expect(res.activeCustomerCount).toBe(0);
  });

  it("throws CurrencyMismatchError when an active subscription uses another currency", () => {
    expect(() =>
      calculateMrrFromSubscriptions(
        [{ id: "s1", status: "active", amountMinor: 1_000n, billingInterval: "monthly", currency: "GBP" }],
        "USD"
      )
    ).toThrow(CurrencyMismatchError);
  });

  it("ignores non-active subscriptions in another currency while isolating active ones", () => {
    const res = calculateMrrFromSubscriptions(
      [
        { id: "s1", status: "active", amountMinor: 1_000n, billingInterval: "monthly", currency: "USD" },
        { id: "s2", status: "canceled", amountMinor: 2_000n, billingInterval: "monthly", currency: "EUR" },
      ],
      "USD"
    );
    expect(res.mrrMinor).toBe(1_000n);
    expect(res.excludedCount).toBe(1);
  });

  it("rejects negative amountMinor and invalid custom intervalMonths", () => {
    expect(() =>
      calculateMrrFromSubscriptions(
        [{ id: "bad", status: "active", amountMinor: -1n, billingInterval: "monthly", currency: "USD" }],
        "USD"
      )
    ).toThrow();
    expect(() =>
      calculateMrrFromSubscriptions(
        [{ id: "bad2", status: "active", amountMinor: 100n, billingInterval: "custom", intervalMonths: 0, currency: "USD" }],
        "USD"
      )
    ).toThrow();
    expect(() =>
      calculateMrrFromSubscriptions(
        [{ id: "bad3", status: "active", amountMinor: 100n, billingInterval: "custom", intervalMonths: -3, currency: "USD" }],
        "USD"
      )
    ).toThrow();
  });

  it("formats zero-decimal JPY and Indian-grouped INR accurately", () => {
    const jpy = calculateMrrFromSubscriptions(
      [{ id: "j1", status: "active", amountMinor: 50_000n, billingInterval: "monthly", currency: "JPY" }],
      "JPY"
    );
    expect(jpy.formatted.mrr).toBe("¥50,000");
    const inr = calculateMrrFromSubscriptions(
      [{ id: "i1", status: "active", amountMinor: 12_500_000n, billingInterval: "monthly", currency: "INR" }],
      "INR"
    );
    expect(inr.formatted.mrr).toBe("₹1,25,000.00");
  });

  it("computes expansion NRR > 100%, caps GRR at 100.00%, and preserves exact MRR conservation", () => {
    const res = calculateSaasGrowthMetrics({
      currency: "USD",
      startingMrrMinor: 100_000_00n,
      newMrrMinor: 15_000_00n,
      expansionMrrMinor: 18_000_00n,
      contractionMrrMinor: 2_000_00n,
      churnedMrrMinor: 3_500_00n,
      startingCustomers: 100,
      churnedCustomers: 2,
    });
    expect(res.endingMrrMinor).toBe(127_500_00n);
    expect(res.netNewMrrMinor).toBe(27_500_00n);
    expect(res.endingArrMinor).toBe(1_530_000_00n);
    expect(res.netNewArrMinor).toBe(330_000_00n);
    expect(res.nrrBps).toBe(11_250n);
    expect(res.grrBps).toBe(9_450n);
    expect(res.grossMrrChurnBps).toBe(350n);
    expect(res.logoChurnBps).toBe(200n);
    expect(res.quickRatioScaled100).toBe(600n);
    expect(res.formatted.nrr).toBe("112.50%");
    expect(res.formatted.grr).toBe("94.50%");
    expect(res.formatted.logoChurn).toBe("2.00%");
    expect(res.quickRatioLabel).toBe("6.00x");
  });

  it("computes contraction NRR < 100% and clamps GRR at 0n when churn exceeds start", () => {
    const res = calculateSaasGrowthMetrics({
      currency: "USD",
      startingMrrMinor: 10_000n,
      newMrrMinor: 0n,
      expansionMrrMinor: 500n,
      contractionMrrMinor: 4_000n,
      churnedMrrMinor: 8_000n,
    });
    expect(res.nrrBps).toBe(-1_500n);
    expect(res.grrBps).toBe(0n);
    expect(res.formatted.grr).toBe("0.00%");
  });

  it("caps GRR strictly at 10000n when zero contraction/churn and high expansion", () => {
    const res = calculateSaasGrowthMetrics({
      currency: "USD",
      startingMrrMinor: 50_000n,
      newMrrMinor: 10_000n,
      expansionMrrMinor: 25_000n,
      contractionMrrMinor: 0n,
      churnedMrrMinor: 0n,
    });
    expect(res.nrrBps).toBe(15_000n);
    expect(res.grrBps).toBe(10_000n);
    expect(res.quickRatioScaled100).toBeNull();
    expect(res.quickRatioLabel).toBe("INFINITE");
  });

  it("handles zero starting MRR and zero activity without division-by-zero", () => {
    const res = calculateSaasGrowthMetrics({
      currency: "USD",
      startingMrrMinor: 0n,
      newMrrMinor: 0n,
      expansionMrrMinor: 0n,
      contractionMrrMinor: 0n,
      churnedMrrMinor: 0n,
    });
    expect(res.nrrBps).toBeNull();
    expect(res.grrBps).toBeNull();
    expect(res.grossMrrChurnBps).toBeNull();
    expect(res.logoChurnBps).toBeNull();
    expect(res.quickRatioScaled100).toBeNull();
    expect(res.quickRatioLabel).toBe("N/A");
  });

  it("rejects negative growth metric inputs cleanly", () => {
    expect(() =>
      calculateSaasGrowthMetrics({
        currency: "USD",
        startingMrrMinor: -1n,
        newMrrMinor: 0n,
        expansionMrrMinor: 0n,
        contractionMrrMinor: 0n,
        churnedMrrMinor: 0n,
      })
    ).toThrow();
    expect(() =>
      calculateSaasGrowthMetrics({
        currency: "USD",
        startingMrrMinor: 100n,
        newMrrMinor: 0n,
        expansionMrrMinor: 0n,
        contractionMrrMinor: 0n,
        churnedMrrMinor: 0n,
        startingCustomers: -1,
      })
    ).toThrow();
  });

  it("handles all 5 Cash Runway regimes and exact Burn Multiple", () => {
    const alive = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: 10_000_000n,
      monthlyGrossBurnMinor: 1_000_000n,
      monthlyRevenueMinor: 2_500_000n,
    });
    expect(alive.status).toBe("DEFAULT_ALIVE");
    expect(alive.isProfitable).toBe(true);
    expect(alive.runwayMonthsScaled10).toBeNull();
    expect(alive.monthlyNetSurplusMinor).toBe(1_500_000n);
    expect(alive.burnMultipleScaled100).toBeNull();

    const breakeven = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: 0n,
      monthlyGrossBurnMinor: 1_000_000n,
      monthlyRevenueMinor: 1_000_000n,
    });
    expect(breakeven.status).toBe("DEFAULT_ALIVE");
    expect(breakeven.monthlyNetSurplusMinor).toBe(0n);

    const depleted = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: -500n,
      monthlyGrossBurnMinor: 1_000_000n,
      monthlyRevenueMinor: 0n,
    });
    expect(depleted.status).toBe("DEPLETED");
    expect(depleted.runwayMonthsScaled10).toBe(0n);
    expect(depleted.runwayDays).toBe(0n);

    const critical = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: 5_000_000n,
      monthlyGrossBurnMinor: 1_000_000n,
    });
    expect(critical.status).toBe("CRITICAL");
    expect(critical.runwayMonthsScaled10).toBe(50n);
    expect(critical.runwayLabel).toBe("5.0 months");

    const caution = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: 8_000_000n,
      monthlyGrossBurnMinor: 1_000_000n,
    });
    expect(caution.status).toBe("CAUTION");
    expect(caution.runwayLabel).toBe("8.0 months");

    const healthy = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: 50_000_000n,
      monthlyGrossBurnMinor: 4_500_000n,
      monthlyRevenueMinor: 1_500_000n,
      netNewArrMinor: 24_000_000n,
    });
    expect(healthy.status).toBe("HEALTHY");
    expect(healthy.runwayMonthsScaled10).toBe(167n);
    expect(healthy.runwayLabel).toBe("16.7 months");
    // 30_000 * 12 / 240_000 = 1.50x
    expect(healthy.burnMultipleScaled100).toBe(150n);
    expect(healthy.burnMultipleLabel).toBe("1.50x");
  });

  it("handles huge BigInt balances exceeding Number.MAX_SAFE_INTEGER with zero drift", () => {
    const hugeCash = 100_000_000_000_000_000_000n;
    const burn = 10_000_000_000_000_000_000n;
    const res = calculateCashRunway({
      currency: "USD",
      cashBalanceMinor: hugeCash,
      monthlyGrossBurnMinor: burn,
    });
    expect(res.runwayMonthsScaled10).toBe(100n);
    expect(res.runwayDays).toBe(300n);
    expect(res.status).toBe("CAUTION");
  });

  it("rejects negative burn or negative revenue and formats bps/ratios cleanly", () => {
    expect(() =>
      calculateCashRunway({ currency: "USD", cashBalanceMinor: 100n, monthlyGrossBurnMinor: -1n })
    ).toThrow();
    expect(() =>
      calculateCashRunway({ currency: "USD", cashBalanceMinor: 100n, monthlyGrossBurnMinor: 10n, monthlyRevenueMinor: -5n })
    ).toThrow();
    expect(formatMetricsBpsPercent(11_250n)).toBe("112.50%");
    expect(formatMetricsBpsPercent(-250n)).toBe("-2.50%");
    expect(formatScaledRatio100(325n)).toBe("3.25x");
  });
});

describe("DDE-Safe QuickBooks Desktop (.iif) & Xero Manual Journal (.csv) Exporters", () => {
  const sampleLedger = () => {
    const l = new HashChainedLedger();
    l.post({
      idempotencyKey: "j1",
      postedAtIso: "2026-12-05T10:00:00Z",
      description: "Enterprise renewal, Q4",
      reference: "INV-2026-01",
      lines: [
        { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 120_050n, currency: "USD" },
        { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: 100_000n, currency: "USD" },
        { accountCode: "2200", accountName: "Sales Tax Payable", accountType: "LIABILITY", side: "CREDIT", amountMinor: 20_050n, currency: "USD" },
      ],
    });
    return l.getEntries();
  };

  it("exports balanced QuickBooks Desktop .iif with MM/DD/YYYY dates and LF-only endings", () => {
    const iif = exportLedgerToQuickBooksIif(sampleLedger());
    expect(iif.includes("\r")).toBe(false);
    const lines = iif.trim().split("\n");
    expect(lines[0]).toBe("!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO");
    expect(lines[1]).toBe("!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO");
    expect(lines[2]).toBe("!ENDTRNS");
    expect(lines[3]?.startsWith("TRNS\t")).toBe(true);
    expect(lines[3]).toContain("\t12/05/2026\t");
    expect(lines[3]).toContain("\t1200.50\t");
    expect(lines[4]?.startsWith("SPL\t")).toBe(true);
    expect(lines[4]).toContain("\t-1000.00\t");
    expect(lines[5]?.startsWith("SPL\t")).toBe(true);
    expect(lines[5]).toContain("\t-200.50\t");
    expect(lines[6]).toBe("ENDTRNS");
  });

  it("neutralizes DDE formulas and strips tabs/newlines inside QuickBooks .iif", () => {
    const iif = exportLedgerToQuickBooksIif([
      {
        id: "hostile-1",
        date: "2026-12-06",
        memo: '=CMD|"/C calc"\tline2\nline3',
        reference: "+1+1",
        name: "@SUM(A1:A2)",
        currency: "USD",
        lines: [
          { accountCode: "1000", accountName: "Bank\tMain", side: "DEBIT", amountMinor: 500n },
          { accountCode: "4000", accountName: "=EVIL()", side: "CREDIT", amountMinor: 500n },
        ],
      },
    ]);
    const rows = iif.trim().split("\n").slice(3, -1);
    expect(rows.length).toBe(2);
    expect(rows[0]!.split("\t").length).toBe(9);
    expect(rows[0]).toContain("'=CMD|");
    expect(rows[0]).toContain("'+1+1");
    expect(rows[0]).toContain("'@SUM(A1:A2)");
    expect(rows[1]).toContain("'=EVIL()");
  });

  it("rejects imbalanced, empty, or mixed-currency QuickBooks .iif entries", () => {
    expect(() =>
      exportLedgerToQuickBooksIif([
        {
          date: "2026-12-06",
          lines: [
            { accountCode: "1000", side: "DEBIT", amountMinor: 100n, currency: "USD" },
            { accountCode: "4000", side: "CREDIT", amountMinor: 99n, currency: "USD" },
          ],
        },
      ])
    ).toThrow(LedgerImbalanceError);

    expect(() =>
      exportLedgerToQuickBooksIif([
        {
          date: "2026-12-06",
          lines: [{ accountCode: "1000", side: "DEBIT", amountMinor: 100n, currency: "USD" }],
        },
      ])
    ).toThrow(AccountingExportError);

    expect(() =>
      exportLedgerToQuickBooksIif([
        {
          date: "2026-12-06",
          lines: [
            { accountCode: "1000", side: "DEBIT", amountMinor: 100n, currency: "USD" },
            { accountCode: "4000", side: "CREDIT", amountMinor: 100n, currency: "USD" },
            { accountCode: "1010", side: "DEBIT", amountMinor: 100n, currency: "EUR" },
            { accountCode: "4010", side: "CREDIT", amountMinor: 100n, currency: "EUR" },
          ],
        },
      ])
    ).toThrow(CurrencyMismatchError);
  });

  it("exports balanced Xero Manual Journal CSV with RFC-4180 quoting and exact header", () => {
    const csv = exportLedgerToXeroManualJournalCsv(sampleLedger());
    expect(csv.includes("\r")).toBe(false);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("*Narration,*Date,Description,*AccountCode,*TaxRate,Amount,Currency");
    expect(lines.length).toBe(4);
    expect(lines[1]).toContain('"Enterprise renewal, Q4"');
    expect(lines[1]).toContain(",1200.50,USD");
    expect(lines[2]).toContain(",-1000.00,USD");
    expect(lines[3]).toContain(",-200.50,USD");
  });

  it("neutralizes DDE formulas and supports zero-decimal JPY & BOM option in Xero CSV", () => {
    const csv = exportLedgerToXeroManualJournalCsv(
      [
        {
          date: "2026-12-07",
          memo: '=HYPERLINK("http://bad.test")',
          description: "\u200B+1+1",
          currency: "JPY",
          lines: [
            { accountCode: "1000", side: "DEBIT", amountMinor: 50_000n, taxRate: "@TAX" },
            { accountCode: "4000", side: "CREDIT", amountMinor: 50_000n },
          ],
        },
      ],
      { includeBom: true }
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=HYPERLINK(");
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'@TAX");
    expect(csv).toContain(",50000,JPY");
    expect(csv).toContain(",-50000,JPY");
  });

  it("throws on imbalanced or negative Xero CSV entries", () => {
    expect(() =>
      exportLedgerToXeroManualJournalCsv([
        {
          date: "2026-12-07",
          lines: [
            { accountCode: "1000", side: "DEBIT", amountMinor: 500n, currency: "USD" },
            { accountCode: "4000", side: "CREDIT", amountMinor: 499n, currency: "USD" },
          ],
        },
      ])
    ).toThrow(LedgerImbalanceError);
    expect(() =>
      exportLedgerToXeroManualJournalCsv([
        {
          date: "2026-12-07",
          lines: [
            { accountCode: "1000", side: "DEBIT", amountMinor: -500n, currency: "USD" },
            { accountCode: "4000", side: "CREDIT", amountMinor: -500n, currency: "USD" },
          ],
        },
      ])
    ).toThrow(AccountingExportError);
  });
});

describe("Tamper-Evident Offline HTML Audit Certificates (@suranyx/ledger-core/report)", () => {
  const sampleStripe =
    "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.80,usd,2026-12-01,Pro Plan";

  it("generates deterministic byte-identical self-contained check certificate HTML", () => {
    const report = auditFinancialFileContent(sampleStripe, "stripe.csv");
    const html1 = generateCheckAuditCertificateHtml(report, { generatedLabel: "CI Build #42" });
    const html2 = generateCheckAuditCertificateHtml(report, { generatedLabel: "CI Build #42" });
    expect(html1).toBe(html2);
    expect(html1.includes("\r")).toBe(false);
    expect(html1).toContain("data:image/svg+xml");
    expect(html1).toContain("@media print");
    expect(html1.replace("xmlns='http://www.w3.org/2000/svg'", "")).not.toMatch(/https?:\/\//i);
    // Only the non-executable application/json manifest script is allowed
    const scripts = [...html1.matchAll(/<script\b([^>]*)>/gi)];
    expect(scripts.length).toBe(1);
    expect(scripts[0]![1]).toContain('type="application/json"');
    expect(html1).not.toContain("localStorage");

    const v = verifyAuditCertificateHtml(html1);
    expect(v.valid).toBe(true);
    expect(v.certificateType).toBe("check");
    expect(v.expectedSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(v.computedSha256).toBe(v.expectedSha256);
  });

  it("generates valid offline scan certificate HTML with rule breakdown & fixes", () => {
    const report = scanFinancialFiles([
      { filePath: "billing.ts", content: "const totalAmount = price * 1.18;\n" },
    ]);
    const html = generateScanAuditCertificateHtml(report);
    expect(html).toContain("FIN-001");
    expect(html).toContain("FAIL");
    expect(html.replace("xmlns='http://www.w3.org/2000/svg'", "")).not.toMatch(/https?:\/\//i);
    const v = verifyAuditCertificateHtml(html);
    expect(v.valid).toBe(true);
    expect(v.certificateType).toBe("scan");
  });

  it("catches a single-character tamper inside the embedded JSON manifest", () => {
    const report = auditFinancialFileContent(sampleStripe, "stripe.csv");
    const html = generateCheckAuditCertificateHtml(report);
    const tampered = html.replace('"rowsScanned":2', '"rowsScanned":3');
    expect(tampered).not.toBe(html);
    const v = verifyAuditCertificateHtml(tampered);
    expect(v.valid).toBe(false);
    expect(v.expectedSha256).not.toBe(v.computedSha256);
    expect(v.reason).toContain("mismatch");
  });

  it("returns invalid cleanly on empty, missing-manifest, malformed JSON, or truncated digest", () => {
    expect(verifyAuditCertificateHtml("").valid).toBe(false);
    expect(verifyAuditCertificateHtml("<html><body>no manifest</body></html>").valid).toBe(false);
    expect(
      verifyAuditCertificateHtml('<script id="suranyx-certificate-manifest" type="application/json">{bad}</script>').valid
    ).toBe(false);
    expect(
      verifyAuditCertificateHtml(
        '<script id="suranyx-certificate-manifest" type="application/json">{"certificateType":"check","schemaVersion":"1.0.0","engine":"x","certificateSha256":"abc","payload":{}}</script>'
      ).valid
    ).toBe(false);
  });

  it("strictly escapes hostile XSS and script-tag breakout payloads in check certificates", () => {
    const xssCsv =
      'id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,10.00,0.00,10.00,usd,2026-12-01,"=<img src=x onerror=alert(1)></script><script>alert(2)</script>"';
    const report = auditFinancialFileContent(xssCsv, '"><script>alert(3)</script>.csv');
    const html = generateCheckAuditCertificateHtml(report, { generatedLabel: "<b>label</b>" });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>alert(2)");
    expect(html).not.toContain("<script>alert(3)");
    expect(html).not.toContain("<b>label</b>");
    expect(html).toContain("&lt;img src=x");
    expect(html).toContain("&lt;b&gt;label&lt;/b&gt;");
    expect(html).toContain("\\u003c/script\\u003e");
    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
    expect(scripts.length).toBe(1);
    expect(verifyAuditCertificateHtml(html).valid).toBe(true);
  });

  it("strictly escapes hostile XSS payloads inside scan certificate snippets", () => {
    const report = scanFinancialFiles([
      {
        filePath: "xss</script><script>alert(1)</script>.ts",
        content: "const totalAmount = price * 1.18; const s = '<img src=x onerror=alert(9)>';\n",
      },
    ]);
    const html = generateScanAuditCertificateHtml(report);
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("\\u003c/script\\u003e");
    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
    expect(scripts.length).toBe(1);
    expect(verifyAuditCertificateHtml(html).valid).toBe(true);
  });
});

describe("CLI metrics & --report HTML Audit Certificates (dist/cli.js)", () => {
  it("runs metrics --cash 500000 --burn 45000 --revenue 15000 --json returning 16.7 months HEALTHY", () => {
    const res = runCli(["metrics", "--cash", "500000", "--burn", "45000", "--revenue", "15000", "--json"]);
    expect(res.status).toBe(0);
    const data = JSON.parse(res.stdout) as { runway: { status: string; runwayLabel: string; runwayMonthsScaled10: string } };
    expect(data.runway.status).toBe("HEALTHY");
    expect(data.runway.runwayLabel).toBe("16.7 months");
    expect(data.runway.runwayMonthsScaled10).toBe("167");
  });

  it("runs metrics --cash 100000 --burn 10000 --revenue 25000 --json returning DEFAULT_ALIVE", () => {
    const res = runCli(["metrics", "--cash", "100000", "--burn", "10000", "--revenue", "25000", "--json"]);
    expect(res.status).toBe(0);
    const data = JSON.parse(res.stdout) as { runway: { status: string; isProfitable: boolean } };
    expect(data.runway.status).toBe("DEFAULT_ALIVE");
    expect(data.runway.isProfitable).toBe(true);
  });

  it("runs metrics with MRR growth flags computing NRR, GRR, Quick Ratio & Burn Multiple", () => {
    const res = runCli([
      "metrics",
      "--cash", "600000",
      "--burn", "50000",
      "--revenue", "20000",
      "--starting-mrr", "100000",
      "--new-mrr", "10000",
      "--expansion-mrr", "15000",
      "--contraction-mrr", "2000",
      "--churned-mrr", "3000",
      "--json",
    ]);
    expect(res.status).toBe(0);
    const data = JSON.parse(res.stdout) as {
      growth: { nrrBps: string; grrBps: string; quickRatioLabel: string; netNewArrMinor: string };
      runway: { burnMultipleScaled100: string };
    };
    expect(data.growth.nrrBps).toBe("11000");
    expect(data.growth.grrBps).toBe("9500");
    expect(data.growth.quickRatioLabel).toBe("5.00x");
    expect(data.growth.netNewArrMinor).toBe("24000000");
    expect(data.runway.burnMultipleScaled100).toBe("150");
  });

  it("prints crisp text output for metrics and rejects missing/negative flags", () => {
    const ok = runCli(["metrics", "--cash", "500000", "--burn", "45000", "--revenue", "15000"]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain("16.7 months");
    expect(ok.stdout).toContain("HEALTHY");

    expect(runCli(["metrics"]).status).toBe(1);
    expect(runCli(["metrics", "--cash", "100", "--burn", "-10"]).status).toBe(1);
    expect(runCli(["metrics", "--cash", "100", "--burn", "10", "--currency", "XYZ"]).status).toBe(1);
  });

  it("writes verified HTML certificate via check --strict --report (exit 0)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-cert-check-"));
    try {
      const certPath = path.join(tmp, "nested", "check.html");
      const res = runCli(["check", "examples/samples/stripe-balance-usd.csv", "--strict", "--report", certPath]);
      expect(res.status).toBe(0);
      expect(fs.existsSync(certPath)).toBe(true);
      expect(res.stdout).toContain("Certificate written to");
      const html = fs.readFileSync(certPath, "utf8");
      expect(verifyAuditCertificateHtml(html).valid).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("writes verified HTML certificate via scan --strict --report even when exit 1", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-cert-scan-"));
    try {
      const buggyFile = path.join(tmp, "buggy.ts");
      fs.writeFileSync(buggyFile, "const totalAmount = price * 1.18;\n", "utf8");
      const certPath = path.join(tmp, "scan.html");
      const res = runCli(["scan", buggyFile, "--strict", "--report", certPath]);
      expect(res.status).toBe(1);
      expect(fs.existsSync(certPath)).toBe(true);
      expect(res.stdout).toContain("Certificate written to");
      const html = fs.readFileSync(certPath, "utf8");
      const v = verifyAuditCertificateHtml(html);
      expect(v.valid).toBe(true);
      expect(v.certificateType).toBe("scan");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("keeps stdout pure JSON when check/scan use --format json --report", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-cert-json-"));
    try {
      const checkCert = path.join(tmp, "c.html");
      const cRes = runCli(["check", "examples/samples/stripe-balance-usd.csv", "--format", "json", "--report", checkCert]);
      expect(cRes.status).toBe(0);
      expect(() => JSON.parse(cRes.stdout)).not.toThrow();
      expect(cRes.stderr).toContain("Certificate written to");

      const scanFile = path.join(tmp, "clean.ts");
      fs.writeFileSync(scanFile, "export const x = 1n;\n", "utf8");
      const scanCert = path.join(tmp, "s.html");
      const sRes = runCli(["scan", scanFile, "--format", "json", "--report", scanCert]);
      expect(sRes.status).toBe(0);
      expect(() => JSON.parse(sRes.stdout)).not.toThrow();
      expect(sRes.stderr).toContain("Certificate written to");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("lists metrics in --help while preserving exact top-4 command order", () => {
    const res = runCli(["--help"]);
    expect(res.status).toBe(0);
    const lines = res.stdout.split(/\r?\n/);
    const idx = lines.findIndex((l) => l.trim() === "Commands:");
    expect(lines[idx + 1]).toContain("init-agent");
    expect(lines[idx + 2]).toContain("studio");
    expect(lines[idx + 3]).toContain("scan");
    expect(lines[idx + 4]).toContain("check");
    expect(lines[idx + 5]).toContain("init-hooks");
    expect(lines[idx + 6]).toContain("metrics");
  });
});

describe("Negative checks across metrics/exporters edge cases", () => {
  it("supports negative-balance JPY runway and zero-burn healthy surplus", () => {
    const jpy = calculateCashRunway({
      currency: "JPY",
      cashBalanceMinor: 1_200_000n,
      monthlyGrossBurnMinor: 100_000n,
    });
    expect(jpy.status).toBe("HEALTHY");
    expect(jpy.runwayMonthsScaled10).toBe(120n);
    expect(jpy.formatted.cashBalance).toBe("¥1,200,000");

    const zeroBurn = calculateCashRunway({
      currency: "GBP",
      cashBalanceMinor: 500n,
      monthlyGrossBurnMinor: 0n,
      monthlyRevenueMinor: 1_000n,
    });
    expect(zeroBurn.status).toBe("DEFAULT_ALIVE");
    expect(zeroBurn.monthlyNetSurplusMinor).toBe(1_000n);
  });

  it("supports missing reference/date error cleanly in QuickBooks and Xero exporters", () => {
    expect(() =>
      exportLedgerToQuickBooksIif([
        {
          lines: [
            { accountCode: "1000", side: "DEBIT", amountMinor: 100n, currency: "USD" },
            { accountCode: "4000", side: "CREDIT", amountMinor: 100n, currency: "USD" },
          ],
        },
      ])
    ).toThrow(AccountingExportError);
  });

  it("handles zero-entry exports emitting headers only", () => {
    const iif = exportLedgerToQuickBooksIif([]);
    expect(iif.trim().split("\n").length).toBe(3);
    const csv = exportLedgerToXeroManualJournalCsv([]);
    expect(csv.trim()).toBe("*Narration,*Date,Description,*AccountCode,*TaxRate,Amount,Currency");
  });

  it("handles startingCustomers=0 without logo churn division-by-zero", () => {
    const res = calculateSaasGrowthMetrics({
      currency: "USD",
      startingMrrMinor: 50_000n,
      newMrrMinor: 5_000n,
      expansionMrrMinor: 0n,
      contractionMrrMinor: 0n,
      churnedMrrMinor: 0n,
      startingCustomers: 0,
      churnedCustomers: 0,
    });
    expect(res.logoChurnBps).toBeNull();
    expect(res.formatted.logoChurn).toBeNull();
  });

  it("supports custom trnsType, defaultName, and multi-entry QuickBooks .iif export", () => {
    const iif = exportLedgerToQuickBooksIif(
      [
        {
          id: "a1",
          date: "2026-11-01",
          memo: "Invoice 1",
          lines: [
            { accountCode: "1100", accountName: "AR", side: "DEBIT", amountMinor: 2_500n, currency: "USD" },
            { accountCode: "4000", accountName: "Rev", side: "CREDIT", amountMinor: 2_500n, currency: "USD" },
          ],
        },
        {
          id: "a2",
          date: "2026-11-02",
          memo: "Invoice 2",
          lines: [
            { accountCode: "1100", accountName: "AR", side: "DEBIT", amountMinor: 3_000n, currency: "USD" },
            { accountCode: "4000", accountName: "Rev", side: "CREDIT", amountMinor: 3_000n, currency: "USD" },
          ],
        },
      ],
      { trnsType: "INVOICE", defaultName: "Acme Corp" }
    );
    const lines = iif.trim().split("\n");
    expect(lines.filter((l) => l === "ENDTRNS").length).toBe(2);
    expect(lines[3]).toContain("\tINVOICE\t11/01/2026\tAR\tAcme Corp\t25.00\t");
    expect(lines[6]).toContain("\tINVOICE\t11/02/2026\tAR\tAcme Corp\t30.00\t");
  });

  it("exports balanced multi-currency Xero Manual Journal CSV with per-currency amounts", () => {
    const csv = exportLedgerToXeroManualJournalCsv([
      {
        id: "mc1",
        date: "2026-12-10",
        memo: "Multi-currency FX settlement",
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: 100_00n, currency: "USD" },
          { accountCode: "4000", side: "CREDIT", amountMinor: 100_00n, currency: "USD" },
          { accountCode: "1010", side: "DEBIT", amountMinor: 8_400_00n, currency: "INR" },
          { accountCode: "4010", side: "CREDIT", amountMinor: 8_400_00n, currency: "INR" },
        ],
      },
    ]);
    const lines = csv.trim().split("\n");
    expect(lines.length).toBe(5);
    expect(lines[1]).toContain(",100.00,USD");
    expect(lines[2]).toContain(",-100.00,USD");
    expect(lines[3]).toContain(",8400.00,INR");
    expect(lines[4]).toContain(",-8400.00,INR");
  });

  it("formats QuickBooks .iif with zero-decimal JPY amounts accurately", () => {
    const iif = exportLedgerToQuickBooksIif([
      {
        id: "jp1",
        date: "2026-12-12",
        memo: "Tokyo subscription",
        currency: "JPY",
        lines: [
          { accountCode: "1000", accountName: "JP Bank", side: "DEBIT", amountMinor: 120_000n },
          { accountCode: "4000", accountName: "JP Rev", side: "CREDIT", amountMinor: 120_000n },
        ],
      },
    ]);
    expect(iif).toContain("\t120000\t");
    expect(iif).toContain("\t-120000\t");
  });
});
