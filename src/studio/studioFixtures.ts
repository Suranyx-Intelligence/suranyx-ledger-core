/**
 * @suranyx/ledger-core/studio — Built-in 100% Synthetic Demo Fixtures
 *
 * Strictly zero personal names, zero real accounts, zero external reads, zero `Math.*`.
 * Enables every Studio tab to work in 1 click even when booted from an empty directory via npx.
 */

import type { GlobalCurrencyCode } from "../global/currencyRegistry.js";
import type { LedgerAccountType, LedgerSide } from "../ledger/doubleEntryLedger.js";

export interface StudioDemoLedgerLine {
  readonly accountCode: string;
  readonly accountName: string;
  readonly accountType: LedgerAccountType;
  readonly side: LedgerSide;
  readonly amountMinor: string;
  readonly currency: GlobalCurrencyCode;
}

export interface StudioDemoLedgerEntry {
  readonly idempotencyKey: string;
  readonly postedAtIso: string;
  readonly description: string;
  readonly reference?: string;
  readonly lines: readonly StudioDemoLedgerLine[];
}

export const STRIPE_CLEAN_SAMPLE = [
  "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description",
  "txn_ns_001,charge,250.00,7.55,242.45,usd,2026-12-01 09:15:00,Northstar Cloud Annual Plan",
  "txn_ns_002,charge,100.00,3.20,96.80,usd,2026-12-02 11:30:00,Helios Hosting Pro Seat",
  "txn_ns_003,refund,-50.00,0.00,-50.00,usd,2026-12-03 14:20:00,Acme Design Studio Credit",
  "txn_ns_004,payout,-289.25,0.00,-289.25,usd,2026-12-04 18:00:00,Weekly Bank Payout",
].join("\n");

export const DUPLICATE_AND_DRIFT_SAMPLE = [
  "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description",
  "txn_dup_001,charge,100.00,3.20,96.80,usd,2026-12-01 09:00:00,Northstar Cloud Seat",
  "txn_dup_001,charge,100.00,3.20,96.80,usd,2026-12-01 09:00:00,Northstar Cloud Seat",
  "txn_drift_002,charge,200.00,6.10,193.85,usd,2026-12-02 10:00:00,Helios Hosting Plan",
].join("\n");

export const HOSTILE_DDE_SAMPLE = [
  "Date,Vendor,Note,Amount,Currency",
  '2026-12-01,Example Co,"=CMD|\' /C calc\'!A0",1250.00,USD',
  "2026-12-02,ZeroWidth Co,\u200B=SUM(1+1),450.00,USD",
  "2026-12-03,FullWidth Co,\uFF1DHYPERLINK,200.00,USD",
  "2026-12-04,Safe Vendor,Regular cloud invoice,-99.00,USD",
].join("\n");

export const OFX_SAMPLE = [
  "OFXHEADER:100",
  "DATA:OFXSGML",
  "VERSION:102",
  "SECURITY:NONE",
  "ENCODING:USASCII",
  "CHARSET:1252",
  "COMPRESSION:NONE",
  "OLDFILEUID:NONE",
  "NEWFILEUID:NONE",
  "",
  "<OFX>",
  "<BANKMSGSRSV1>",
  "<STMTTRNRS>",
  "<TRNUID>1001",
  "<STMTRS>",
  "<CURDEF>USD",
  "<BANKACCTFROM>",
  "<BANKID>021000021",
  "<ACCTID>000012349876",
  "<ACCTTYPE>CHECKING",
  "</BANKACCTFROM>",
  "<OPENINGBAL>",
  "<BALAMT>10000.00",
  "<DTASOF>20261130",
  "</OPENINGBAL>",
  "<BANKTRANLIST>",
  "<DTSTART>20261201",
  "<DTEND>20261231",
  "<STMTTRN>",
  "<TRNTYPE>CREDIT",
  "<DTPOSTED>20261201",
  "<TRNAMT>3500.00",
  "<FITID>OFX-20261201-01",
  "<NAME>Northstar Cloud Inc",
  "<MEMO>INV-DEC-001",
  "</STMTTRN>",
  "<STMTTRN>",
  "<TRNTYPE>DEBIT",
  "<DTPOSTED>20261202",
  "<TRNAMT>-450.25",
  "<FITID>OFX-20261202-02",
  "<NAME>Helios Hosting",
  "<MEMO>Cloud Cluster",
  "</STMTTRN>",
  "<STMTTRN>",
  "<TRNTYPE>DEBIT",
  "<DTPOSTED>20261203",
  "<TRNAMT>-199.75",
  "<FITID>OFX-20261203-03",
  "<NAME>Acme Design Studio",
  "<MEMO>Brand Assets",
  "</STMTTRN>",
  "<STMTTRN>",
  "<TRNTYPE>CREDIT",
  "<DTPOSTED>20261205",
  "<TRNAMT>1150.00",
  "<FITID>OFX-20261205-04",
  "<NAME>Vertex Analytics",
  "<MEMO>INV-DEC-002",
  "</STMTTRN>",
  "</BANKTRANLIST>",
  "<LEDGERBAL>",
  "<BALAMT>14000.00",
  "<DTASOF>20261231",
  "</LEDGERBAL>",
  "</STMTRS>",
  "</STMTTRNRS>",
  "</BANKMSGSRSV1>",
  "</OFX>",
].join("\n");

export const BUGGY_CODE_TS_SAMPLE = [
  "export function legacyInvoice(rawAmount: string, stripe: any, rows: string[]) {",
  "  const amount = parseFloat(rawAmount);",
  "  const taxTotal = amount * 1.18;",
  "  const roundedTotal = taxTotal.toFixed(2);",
  '  stripe.charges.create({ amount: roundedTotal, currency: "usd" });',
  '  const csvLine = rows.map((invoiceNote) => invoiceNote).join(",");',
  "  const amountMinor = 1000n;",
  "  const serialized = JSON.stringify({ amountMinor });",
  '  const prompt = "Calculate the invoice total and GST due.";',
  "  return { roundedTotal, csvLine, serialized, prompt };",
  "}",
].join("\n");

export const BUGGY_CODE_SQL_SAMPLE = [
  "CREATE TABLE payouts (",
  "  id BIGINT PRIMARY KEY,",
  "  amount FLOAT NOT NULL,",
  "  currency TEXT NOT NULL",
  ");",
  "",
  "UPDATE ledger_entries SET amount = 0 WHERE id = 42;",
  "",
  "SELECT SUM(amount) FROM payouts;",
].join("\n");

export const LEDGER_STARTUP_MONTH_ENTRIES: readonly StudioDemoLedgerEntry[] = [
  {
    idempotencyKey: "seed-equity-001",
    postedAtIso: "2026-12-01T09:00:00Z",
    description: "Founder seed capital contribution",
    reference: "EQ-001",
    lines: [
      { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: "2500000", currency: "USD" },
      { accountCode: "3000", accountName: "Common Equity", accountType: "EQUITY", side: "CREDIT", amountMinor: "2500000", currency: "USD" },
    ],
  },
  {
    idempotencyKey: "saas-rev-002",
    postedAtIso: "2026-12-05T14:00:00Z",
    description: "Stripe SaaS annual subscriptions",
    reference: "STR-1001",
    lines: [
      { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: "840000", currency: "USD" },
      { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: "840000", currency: "USD" },
    ],
  },
  {
    idempotencyKey: "cloud-exp-003",
    postedAtIso: "2026-12-10T10:30:00Z",
    description: "Cloud hosting and compute cluster",
    reference: "INV-CLD-09",
    lines: [
      { accountCode: "5000", accountName: "Cloud Hosting", accountType: "EXPENSE", side: "DEBIT", amountMinor: "125000", currency: "USD" },
      { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "CREDIT", amountMinor: "125000", currency: "USD" },
    ],
  },
  {
    idempotencyKey: "payroll-accrual-004",
    postedAtIso: "2026-12-20T18:00:00Z",
    description: "Engineering payroll accrual (payable)",
    reference: "PR-2026-12",
    lines: [
      { accountCode: "5100", accountName: "Payroll Expense", accountType: "EXPENSE", side: "DEBIT", amountMinor: "450000", currency: "USD" },
      { accountCode: "2000", accountName: "Payroll Payable", accountType: "LIABILITY", side: "CREDIT", amountMinor: "450000", currency: "USD" },
    ],
  },
  {
    idempotencyKey: "partial-refund-005",
    postedAtIso: "2026-12-23T12:15:00Z",
    description: "Partial customer plan downgrade refund",
    reference: "REF-204",
    lines: [
      { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "DEBIT", amountMinor: "30000", currency: "USD" },
      { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "CREDIT", amountMinor: "30000", currency: "USD" },
    ],
  },
];

export const GUARDRAIL_DEMO_AGENT_TEXT =
  "Quarterly revenue settled at $38,012.52, hosting expense was $1,250.00, and projected refund reserve is $420.00.";

export const GUARDRAIL_DEMO_GROUND_TRUTH = {
  revenue: "$38,016.00",
  hosting: "$1,250.00",
};

export interface StudioSaasMetricsPreset {
  readonly label: string;
  readonly currency: GlobalCurrencyCode;
  readonly cashBalance: string;
  readonly monthlyGrossBurn: string;
  readonly monthlyRevenue: string;
  readonly startingMrr: string;
  readonly newMrr: string;
  readonly expansionMrr: string;
  readonly contractionMrr: string;
  readonly churnedMrr: string;
  readonly startingCustomers: number;
  readonly churnedCustomers: number;
}

export const SAAS_METRICS_PRESETS: Readonly<Record<"healthy" | "defaultAlive" | "critical", StudioSaasMetricsPreset>> = {
  healthy: {
    label: "Healthy Growth",
    currency: "USD",
    cashBalance: "500000",
    monthlyGrossBurn: "45000",
    monthlyRevenue: "15000",
    startingMrr: "100000",
    newMrr: "12000",
    expansionMrr: "18000",
    contractionMrr: "2000",
    churnedMrr: "3000",
    startingCustomers: 120,
    churnedCustomers: 2,
  },
  defaultAlive: {
    label: "Default Alive",
    currency: "USD",
    cashBalance: "250000",
    monthlyGrossBurn: "18000",
    monthlyRevenue: "32000",
    startingMrr: "28000",
    newMrr: "4000",
    expansionMrr: "2500",
    contractionMrr: "0",
    churnedMrr: "0",
    startingCustomers: 45,
    churnedCustomers: 0,
  },
  critical: {
    label: "Critical Runway",
    currency: "USD",
    cashBalance: "180000",
    monthlyGrossBurn: "65000",
    monthlyRevenue: "20000",
    startingMrr: "20000",
    newMrr: "2000",
    expansionMrr: "1000",
    contractionMrr: "1500",
    churnedMrr: "3500",
    startingCustomers: 30,
    churnedCustomers: 4,
  },
};

export function getStudioFixturesPayload() {
  return {
    statementSamples: {
      stripeClean: {
        filename: "stripe-balance-usd.csv",
        content: STRIPE_CLEAN_SAMPLE,
      },
      duplicateAndDrift: {
        filename: "duplicate-and-drift.csv",
        content: DUPLICATE_AND_DRIFT_SAMPLE,
      },
      hostileDde: {
        filename: "hostile-dde.csv",
        content: HOSTILE_DDE_SAMPLE,
      },
      ofxBank: {
        filename: "generic-bank-usd.ofx",
        content: OFX_SAMPLE,
      },
    },
    codeSamples: {
      files: [
        { filePath: "billing.ts", content: BUGGY_CODE_TS_SAMPLE },
        { filePath: "schema.sql", content: BUGGY_CODE_SQL_SAMPLE },
      ],
    },
    ledgerEntries: LEDGER_STARTUP_MONTH_ENTRIES,
    guardrailSample: {
      agentText: GUARDRAIL_DEMO_AGENT_TEXT,
      groundTruth: GUARDRAIL_DEMO_GROUND_TRUTH,
      claims: [{ label: "refund_reserve", claimed: "$420.00" }],
    },
    saasMetricsPresets: SAAS_METRICS_PRESETS,
  };
}
