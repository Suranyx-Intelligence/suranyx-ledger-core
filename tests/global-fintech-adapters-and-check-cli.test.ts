import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  OfxSecurityError,
  auditFinancialFileContent,
  formatAuditReportMarkdown,
  formatAuditReportText,
  looksLikeOfxDocument,
  parseOfxBrowserSafe,
} from "../src/check/index.js";
import { ingestFinancialDocument } from "../src/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLES = path.join(ROOT, "examples", "samples");
const CLI_PATH = path.join(ROOT, "dist", "cli.js");

function readSample(name: string): string {
  return fs.readFileSync(path.join(SAMPLES, name), "utf8");
}

function runCli(args: readonly string[]) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 15_000,
  });
}

describe("Global fintech & OFX/QFX browser-safe auditor (@suranyx/ledger-core/check)", () => {
  it("audits Stripe Balance CSV with exact Amount - Fee === Net (0n drift)", () => {
    const report = auditFinancialFileContent(readSample("stripe-balance-usd.csv"), "stripe-balance-usd.csv");
    expect(report.detectedFormat).toBe("stripe-balance");
    expect(report.passedStrict).toBe(true);
    expect(report.postedCount).toBe(4);
    expect(report.conservationChecksRun).toBe(4);
    expect(report.totalDriftMinor).toBe(0n);
    expect(report.currencySummaries[0]?.currency).toBe("USD");
    expect(report.currencySummaries[0]?.feesMinor).toBe(1_075n);
  });

  it("catches Stripe fee-net drift to the exact cent", () => {
    const bad = [
      "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description",
      "txn_bad_1,charge,100.00,3.20,96.79,usd,2026-12-01 09:00:00,Drift Test",
    ].join("\n");
    const report = auditFinancialFileContent(bad, "stripe-bad.csv");
    expect(report.detectedFormat).toBe("stripe-balance");
    expect(report.passedStrict).toBe(false);
    expect(report.conservationViolations.length).toBe(1);
    expect(report.conservationViolations[0]?.check).toBe("FEE_NET_MISMATCH");
    expect(report.conservationViolations[0]?.driftMinor).toBe(1n);
  });

  it("audits PayPal EUR Activity CSV with quoted negative fees and skips Pending rows", () => {
    const report = auditFinancialFileContent(readSample("paypal-activity-eur.csv"), "paypal-activity-eur.csv");
    expect(report.detectedFormat).toBe("paypal-activity");
    expect(report.passedStrict).toBe(true);
    expect(report.postedCount).toBe(3);
    expect(report.skippedRowsCount).toBe(1);
    expect(report.totalDriftMinor).toBe(0n);
    expect(report.currencySummaries[0]?.currency).toBe("EUR");
    expect(report.currencySummaries[0]?.feesMinor).toBe(2_350n);
  });

  it("catches PayPal Gross + Fee !== Net drift", () => {
    const bad = [
      "Date,Name,Type,Status,Currency,Gross,Fee,Net,Balance,Transaction ID",
      '2026-12-01,"Northstar","Payment","Completed","EUR","200.00","-6.00","193.50","193.50","PP-BAD-1"',
    ].join("\n");
    const report = auditFinancialFileContent(bad, "paypal.csv");
    expect(report.detectedFormat).toBe("paypal-activity");
    expect(report.passedStrict).toBe(false);
    expect(report.conservationViolations[0]?.driftMinor).toBe(50n);
  });

  it("audits Wise Business GBP CSV with running balance conservation", () => {
    const report = auditFinancialFileContent(readSample("wise-business-gbp.csv"), "wise-business-gbp.csv");
    expect(report.detectedFormat).toBe("wise-business");
    expect(report.passedStrict).toBe(true);
    expect(report.postedCount).toBe(4);
    expect(report.conservationChecksRun).toBe(3);
    expect(report.totalDriftMinor).toBe(0n);
    expect(report.currencySummaries[0]?.currency).toBe("GBP");
    expect(report.currencySummaries[0]?.feesMinor).toBe(335n);
  });

  it("catches Wise running balance drift within a single currency", () => {
    const bad = [
      "TransferWise ID,Date,Amount,Currency,Description,Payment Reference,Running Balance,Exchange From,Exchange To,Total fees",
      "T-1,01-12-2026,100.00,GBP,Deposit,REF-1,1000.00,,,0.00",
      "T-2,02-12-2026,-20.00,GBP,Spend,REF-2,975.00,,,0.00",
    ].join("\n");
    const report = auditFinancialFileContent(bad, "wise-bad.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.conservationViolations[0]?.check).toBe("RUNNING_BALANCE_DRIFT");
    expect(report.conservationViolations[0]?.driftMinor).toBe(500n);
  });

  it("keeps Wise multi-currency buckets strictly isolated without false drift", () => {
    const report = auditFinancialFileContent(readSample("wise-multicurrency.csv"), "wise-multicurrency.csv");
    expect(report.detectedFormat).toBe("wise-business");
    expect(report.mixedCurrencyDetected).toBe(true);
    expect(report.currencySummaries.map((c) => c.currency)).toEqual(["EUR", "GBP", "INR", "USD"]);
    expect(report.passedStrict).toBe(true);
  });

  it("audits Revolut Business USD CSV excluding REVERTED rows cleanly", () => {
    const report = auditFinancialFileContent(readSample("revolut-business-usd.csv"), "revolut-business-usd.csv");
    expect(report.detectedFormat).toBe("revolut-business");
    expect(report.passedStrict).toBe(true);
    expect(report.postedCount).toBe(3);
    expect(report.skippedRowsCount).toBe(1);
    expect(report.totalDriftMinor).toBe(0n);
  });

  it("catches Revolut running balance drift when fee is misapplied", () => {
    const bad = [
      "Date completed (UTC),Type,Description,Reference,Amount,Fee,Balance,Currency,State",
      "2026-12-01,TRANSFER,Seed,R1,1000.00,0.00,1000.00,USD,COMPLETED",
      "2026-12-02,CARD_PAYMENT,Host,R2,-100.00,5.00,900.00,USD,COMPLETED",
    ].join("\n");
    const report = auditFinancialFileContent(bad, "revolut-bad.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.conservationViolations[0]?.driftMinor).toBe(-500n);
  });

  it("parses OFX 1.x SGML statement with masked ACCTID and exact 0n ledger balance", () => {
    const ofx = readSample("generic-bank-usd.ofx");
    expect(looksLikeOfxDocument(ofx)).toBe(true);
    const parsed = parseOfxBrowserSafe(ofx);
    expect(parsed.version).toBe("OFX_1_SGML");
    expect(parsed.currency).toBe("USD");
    expect(parsed.maskedAccountId).toBe("****9876");
    expect(parsed.transactions.length).toBe(4);
    expect(parsed.openingBalanceMinor).toBe(1_000_000n);
    expect(parsed.closingBalanceMinor).toBe(1_400_000n);

    const report = auditFinancialFileContent(ofx, "generic-bank-usd.ofx");
    expect(report.detectedFormat).toBe("ofx-qfx");
    expect(report.passedStrict).toBe(true);
    expect(report.maskedAccountId).toBe("****9876");
    expect(report.totalDriftMinor).toBe(0n);
  });

  it("parses OFX 2.x XML statements and catches LEDGERBAL drift", () => {
    const ofx2 = `<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS>
    <CURDEF>EUR</CURDEF>
    <BANKACCTFROM><ACCTID>DE89370400440532013000</ACCTID></BANKACCTFROM>
    <OPENINGBAL><BALAMT>500.00</BALAMT></OPENINGBAL>
    <BANKTRANLIST>
      <STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261201</DTPOSTED><TRNAMT>250.00</TRNAMT><FITID>F1</FITID><NAME>Northstar</NAME><MEMO>INV-1</MEMO></STMTTRN>
      <STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261202</DTPOSTED><TRNAMT>-50.00</TRNAMT><FITID>F2</FITID><NAME>Helios</NAME><MEMO>HOST-1</MEMO></STMTTRN>
    </BANKTRANLIST>
    <LEDGERBAL><BALAMT>700.00</BALAMT></LEDGERBAL>
  </STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;
    const ok = auditFinancialFileContent(ofx2, "bank.qfx");
    expect(ok.detectedFormat).toBe("ofx-qfx");
    expect(ok.maskedAccountId).toBe("****3000");
    expect(ok.passedStrict).toBe(true);
    expect(ok.totalDriftMinor).toBe(0n);

    const drifted = ofx2.replace("<BALAMT>700.00</BALAMT>", "<BALAMT>701.00</BALAMT>");
    const bad = auditFinancialFileContent(drifted, "bank-drift.ofx");
    expect(bad.passedStrict).toBe(false);
    expect(bad.conservationViolations[0]?.check).toBe("LEDGER_BALANCE_DRIFT");
    expect(bad.conservationViolations[0]?.driftMinor).toBe(-100n);
  });

  it("hard-rejects XXE / DOCTYPE / ENTITY payloads in both OFX parsers and Node adapter", () => {
    const xxeSgml = `OFXHEADER:100\n<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>\n<OFX><STMTTRN><TRNAMT>10.00</TRNAMT></STMTTRN></OFX>`;
    const xxeXml = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD</CURDEF><STMTTRN><TRNTYPE>CREDIT</TRNTYPE><TRNAMT>10.00</TRNAMT></STMTTRN></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    expect(() => parseOfxBrowserSafe(xxeSgml)).toThrow(OfxSecurityError);
    expect(() => parseOfxBrowserSafe(xxeXml)).toThrow(OfxSecurityError);

    const r1 = auditFinancialFileContent(xxeSgml, "evil.ofx");
    expect(r1.passedStrict).toBe(false);
    expect(r1.securityScan.securityErrors[0]).toContain("OFX_XXE_BLOCKED");

    const r2 = auditFinancialFileContent(xxeXml, "evil.qfx");
    expect(r2.passedStrict).toBe(false);
    expect(r2.securityScan.securityErrors[0]).toContain("OFX_XXE_BLOCKED");

    expect(() => ingestFinancialDocument(xxeSgml, { fileName: "evil.ofx" })).toThrow();
    expect(() => ingestFinancialDocument(xxeXml, { fileName: "evil.ofx" })).toThrow();
  });

  it("rejects empty documents and unsupported XML schemas cleanly without crashing", () => {
    const empty = auditFinancialFileContent("   ", "empty.csv");
    expect(empty.passedStrict).toBe(false);
    expect(empty.securityScan.securityErrors[0]).toContain("EMPTY_DOCUMENT");

    const badXml = auditFinancialFileContent("<root><foo/></root>", "weird.xml");
    expect(badXml.passedStrict).toBe(false);
    expect(badXml.securityScan.securityErrors[0]).toContain("UNSUPPORTED_XML_SCHEMA");

    const camt = auditFinancialFileContent("<Document xmlns='urn:iso:std:iso:20022:tech:xsd:camt.053.001.02'><BkToCstmrStmt/></Document>", "camt.xml");
    expect(camt.detectedFormat).toBe("iso20022-camt053");
    expect(camt.passedStrict).toBe(true);

    const camtXxe = auditFinancialFileContent("<!DOCTYPE a [<!ENTITY x 'y'>]><Document>camt.053</Document>", "camt.xml");
    expect(camtXxe.passedStrict).toBe(false);
    expect(camtXxe.securityScan.securityErrors[0]).toContain("XML_XXE_BLOCKED");
  });

  it("detects both duplicate txn IDs and duplicate (date, currency, amount, description) signatures", () => {
    const csv = [
      "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description",
      "id_1,charge,50.00,1.50,48.50,usd,2026-12-01,Cloud Plan",
      "id_1,charge,50.00,1.50,48.50,usd,2026-12-02,Cloud Plan",
      "id_2,charge,75.00,2.00,73.00,usd,2026-12-03,Duplicate Merchant",
      "id_3,charge,75.00,2.00,73.00,usd,2026-12-03,Duplicate Merchant",
    ].join("\n");
    const report = auditFinancialFileContent(csv, "dups.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.duplicateCharges.map((d) => d.kind)).toEqual([
      "DUPLICATE_TXN_ID",
      "DUPLICATE_SIGNATURE",
    ]);
  });

  it("flags DDE formula injection and duplicate+drift negative fixtures", () => {
    const dde = auditFinancialFileContent(readSample("hostile-dde.csv"), "hostile-dde.csv");
    expect(dde.passedStrict).toBe(false);
    expect(dde.securityScan.ddeThreats.length).toBeGreaterThan(0);

    const neg = auditFinancialFileContent(readSample("duplicate-and-drift.csv"), "duplicate-and-drift.csv");
    expect(neg.passedStrict).toBe(false);
    expect(neg.duplicateCharges.length).toBe(1);
    expect(neg.conservationViolations.length).toBe(1);
    expect(neg.totalDriftMinor).toBe(5n);
  });

  it("formats crisp text and GitHub PR Markdown audit reports", () => {
    const report = auditFinancialFileContent(readSample("stripe-balance-usd.csv"), "stripe-balance-usd.csv");
    const txt = formatAuditReportText(report);
    expect(txt).toContain("PASS");
    expect(txt).toContain("stripe-balance");
    expect(txt).toContain("drift=0n");

    const md = formatAuditReportMarkdown(report);
    expect(md).toContain("### PASS — Financial File Audit: `stripe-balance-usd.csv`");
    expect(md).toContain("| `USD` |");
    expect(md).toContain("| Conservation Drift | `0n` (0 violation(s)) |");
  });

  it("auto-detects Mercury, Chase, HDFC, and generic CSV cleanly", () => {
    expect(auditFinancialFileContent(readSample("mercury-usd.csv"), "mercury-usd.csv").detectedFormat).toBe("mercury-usd");
    expect(auditFinancialFileContent(readSample("indian-bank-hdfc.csv"), "indian-bank-hdfc.csv").detectedFormat).toBe("hdfc-india");

    const chase = [
      "Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #",
      "CREDIT,12/01/2026,ACH CLIENT,1000.00,ACH_CREDIT,5000.00,",
      "DEBIT,12/02/2026,HOSTING,-100.00,DEBIT_CARD,4900.00,",
    ].join("\n");
    const chaseReport = auditFinancialFileContent(chase, "chase.csv");
    expect(chaseReport.detectedFormat).toBe("chase-business");
    expect(chaseReport.passedStrict).toBe(true);

    const generic = ["Date,Memo,Amount,Currency", "2026-12-01,SaaS,10.00,USD"].join("\n");
    expect(auditFinancialFileContent(generic, "generic.csv").detectedFormat).toBe("generic-csv");
  });

  it("Node ingestFinancialDocument auto-detects modern Stripe Balance CSV & Revolut bank code", () => {
    const stripeBundle = ingestFinancialDocument(readSample("stripe-balance-usd.csv"), {
      fileName: "stripe-balance-usd.csv",
    });
    expect(stripeBundle.detectedFormat).toBe("STRIPE_SETTLEMENT_CSV");
    expect(stripeBundle.paymentSettlements.length).toBe(4);
    expect(stripeBundle.conservationPassed).toBe(true);
  });

  it("detects OFX duplicate FITID entries cleanly", () => {
    const dupOfx = readSample("generic-bank-usd.ofx").replace("OFX-20261202-02", "OFX-20261201-01");
    const report = auditFinancialFileContent(dupOfx, "dup.ofx");
    expect(report.passedStrict).toBe(false);
    expect(report.duplicateCharges[0]?.kind).toBe("DUPLICATE_TXN_ID");
  });

  it.each([
    "stripe-balance-usd.csv",
    "paypal-activity-eur.csv",
    "wise-business-gbp.csv",
    "revolut-business-usd.csv",
    "generic-bank-usd.ofx",
  ])("CLI check %s --strict exits 0", (file) => {
    const res = runCli(["check", path.join("examples", "samples", file), "--strict"]);
    expect(res.status, res.stderr || res.stdout).toBe(0);
    expect(res.stdout).toContain("PASS");
  });

  it.each([
    "hostile-dde.csv",
    "duplicate-and-drift.csv",
  ])("CLI check %s --strict exits 1", (file) => {
    const res = runCli(["check", path.join("examples", "samples", file), "--strict"]);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("FAIL");
  });

  it("CLI check supports --format json and --format markdown cleanly", () => {
    const jsonRes = runCli(["check", "examples/samples/stripe-balance-usd.csv", "--format", "json"]);
    expect(jsonRes.status).toBe(0);
    expect(jsonRes.stderr).toBe("");
    const parsed = JSON.parse(jsonRes.stdout) as { detectedFormat: string; passedStrict: boolean; totalDriftMinor: string };
    expect(parsed.detectedFormat).toBe("stripe-balance");
    expect(parsed.passedStrict).toBe(true);
    expect(parsed.totalDriftMinor).toBe("0");

    const mdRes = runCli(["check", "examples/samples/generic-bank-usd.ofx", "--format", "markdown"]);
    expect(mdRes.status).toBe(0);
    expect(mdRes.stdout).toContain("### PASS — Financial File Audit: `generic-bank-usd.ofx`");
    expect(mdRes.stdout).toContain("| `USD` |");
  });

  it("CLI check handles missing file and missing arg cleanly with exit 1", () => {
    const missing = runCli(["check", "examples/samples/does-not-exist.csv"]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("File not found");

    const noArg = runCli(["check"]);
    expect(noArg.status).toBe(1);
    expect(noArg.stderr).toContain("Usage:");

    const dirArg = runCli(["check", "examples/samples"]);
    expect(dirArg.status).toBe(1);
    expect(dirArg.stderr).toContain("not a directory");
  });

  it("CLI --help features init-agent, studio, scan, and check as the top commands", () => {
    const res = runCli([]);
    expect(res.status).toBe(0);
    const lines = res.stdout.split(/\r?\n/);
    const cmdIdx = lines.findIndex((l) => l.trim() === "Commands:");
    expect(lines[cmdIdx + 1]).toContain("suranyx-ledger init-agent");
    expect(lines[cmdIdx + 2]).toContain("suranyx-ledger studio [dir]");
    expect(lines[cmdIdx + 3]).toContain("suranyx-ledger scan [path]");
    expect(lines[cmdIdx + 4]).toContain("suranyx-ledger check <file>");
  });

  it("non-strict CLI check exits 0 even on duplicate-and-drift.csv while reporting FAIL", () => {
    const res = runCli(["check", "examples/samples/duplicate-and-drift.csv"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("FAIL");
  });

  it("handles BOM-prefixed CSVs and non-ASCII decimal strings cleanly", () => {
    const withBom = "\uFEFF" + readSample("stripe-balance-usd.csv");
    const report = auditFinancialFileContent(withBom, "bom.csv");
    expect(report.detectedFormat).toBe("stripe-balance");
    expect(report.passedStrict).toBe(true);
  });

  it("handles Windows CRLF line endings cleanly inside OFX 1.x SGML", () => {
    const crlfOfx = readSample("generic-bank-usd.ofx").replace(/\n/g, "\r\n");
    const report = auditFinancialFileContent(crlfOfx, "crlf.ofx");
    expect(report.detectedFormat).toBe("ofx-qfx");
    expect(report.passedStrict).toBe(true);
    expect(report.totalDriftMinor).toBe(0n);
  });

  it("handles OFX statement missing opening/closing balances without false drift", () => {
    const minimal = `OFXHEADER:100\n<OFX><CURDEF>USD<ACCTID>11223344<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>42.00<FITID>M1<NAME>Test</STMTTRN></OFX>`;
    const report = auditFinancialFileContent(minimal, "min.ofx");
    expect(report.detectedFormat).toBe("ofx-qfx");
    expect(report.passedStrict).toBe(true);
    expect(report.conservationChecksRun).toBe(0);
  });

  it("rejects empty OFX without STMTTRN blocks cleanly", () => {
    const emptyOfx = `OFXHEADER:100\n<OFX><CURDEF>USD<BANKTRANLIST></BANKTRANLIST></OFX>`;
    const report = auditFinancialFileContent(emptyOfx, "empty.ofx");
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.securityErrors[0]).toContain("OFX_PARSE_ERROR");
  });

  it("preserves exact negative values in PayPal and Stripe without false DDE alerts", () => {
    const stripeReport = auditFinancialFileContent(readSample("stripe-balance-usd.csv"), "stripe.csv");
    expect(stripeReport.securityScan.ddeThreats.length).toBe(0);
    const paypalReport = auditFinancialFileContent(readSample("paypal-activity-eur.csv"), "paypal.csv");
    expect(paypalReport.securityScan.ddeThreats.length).toBe(0);
  });

  it("rejects single-row CSV without data rows", () => {
    const headerOnly = "id,Type,Amount,Fee,Net,Currency\n";
    const report = auditFinancialFileContent(headerOnly, "header.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.securityErrors[0]).toContain("CSV_INSUFFICIENT_ROWS");
  });

  it("handles semicolon-delimited CSVs automatically", () => {
    const semi = "Date;Description;Amount;Currency\n2026-12-01;Northstar;125.00;EUR\n";
    const report = auditFinancialFileContent(semi, "semi.csv");
    expect(report.passedStrict).toBe(true);
    expect(report.postedCount).toBe(1);
    expect(report.currencySummaries[0]?.currency).toBe("EUR");
  });

  it("handles unknown 3-letter ISO currency safely in text formatter", () => {
    const csv = "Date,Description,Amount,Currency\n2026-12-01,Client,100.00,CHF\n";
    const report = auditFinancialFileContent(csv, "chf.csv");
    expect(report.passedStrict).toBe(true);
    expect(report.currencySummaries[0]?.formattedNetFlow).toBe("CHF 100.00");
  });

  it("detects embedded newline CSV DDE threats cleanly", () => {
    const csv = 'Date,Note,Amount,Currency\n2026-12-01,"safe\n=CMD",10.00,USD\n';
    const report = auditFinancialFileContent(csv, "nl.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.ddeThreats[0]?.reason).toContain("EMBEDDED_NEWLINE");
  });

  it("handles OFX lowercase tags and HTML entities cleanly", () => {
    const lowerOfx = `ofxheader:100\n<ofx><curdef>gbp<acctid>55667788<stmttrn><trntype>credit<dtposted>20261201<trnamt>99.50<fitid>L1<name>Northstar &amp; Co</stmttrn></ofx>`;
    const parsed = parseOfxBrowserSafe(lowerOfx);
    expect(parsed.currency).toBe("GBP");
    expect(parsed.transactions[0]?.name).toBe("Northstar & Co");
  });

  it("ignores blank rows inside CSV statements", () => {
    const csv = "Date,Description,Amount,Currency\n2026-12-01,A,10.00,USD\n\n   ,   ,   ,   \n2026-12-02,B,20.00,USD\n";
    const report = auditFinancialFileContent(csv, "blanks.csv");
    expect(report.passedStrict).toBe(true);
    expect(report.postedCount).toBe(2);
    expect(report.currencySummaries[0]?.inflowsMinor).toBe(3_000n);
  });

  it("flags invisible zero-width obfuscation inside CSV narration cells", () => {
    const csv = "Date,Description,Amount,Currency\n2026-12-01,\u200B=1+1,10.00,USD\n";
    const report = auditFinancialFileContent(csv, "zw.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.ddeThreats[0]?.reason).toContain("INVISIBLE_OBFUSCATION");
  });

  it("flags full-width Unicode formula prefix inside CSV narration cells", () => {
    const csv = "Date,Description,Amount,Currency\n2026-12-01,\uFF1DHYPERLINK,10.00,USD\n";
    const report = auditFinancialFileContent(csv, "fw.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.ddeThreats[0]?.reason).toContain("UNICODE_FULLWIDTH_PREFIX");
  });

  it("audits generic-bank-usd.ofx via MCP-compatible JSON serialization (zero BigInt crash)", () => {
    const report = auditFinancialFileContent(readSample("generic-bank-usd.ofx"), "generic-bank-usd.ofx");
    const serialized = JSON.stringify(report, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(JSON.parse(serialized).totalDriftMinor).toBe("0");
  });

  it("handles oversized OFX payload rejection via OfxSecurityError", () => {
    const huge = "OFXHEADER:100\n<OFX>" + "A".repeat(10 * 1024 * 1024 + 10) + "</OFX>";
    expect(() => parseOfxBrowserSafe(huge)).toThrow(OfxSecurityError);
  });

  it("catches CSV column-limit bomb and returns structured failure without throwing", () => {
    const bombCsv = "a,".repeat(12_000) + "end\n" + "1,".repeat(12_000) + "2\n";
    const report = auditFinancialFileContent(bombCsv, "column-bomb.csv");
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.securityErrors.some((e) => e.includes("UPLOAD_COLUMN_LIMIT_EXCEEDED"))).toBe(true);
  });
});
