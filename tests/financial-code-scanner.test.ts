import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  FINANCIAL_SCAN_RULES,
  FINANCIAL_SCAN_RULES_BY_ID,
  formatScanReportJson,
  formatScanReportMarkdown,
  formatScanReportSarif,
  formatScanReportText,
  scanFinancialFiles,
  scanFinancialSource,
} from "../src/scan/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = path.join(ROOT, "examples", "samples", "scan-fixtures");
const CLI_PATH = path.join(ROOT, "dist", "cli.js");

function runCli(args: readonly string[]) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 15_000,
  });
}

describe("Financial code bug scanner (@suranyx/ledger-core/scan)", () => {
  it("exposes exactly 10 unique deterministic rules (FIN-001..FIN-010)", () => {
    expect(FINANCIAL_SCAN_RULES.map((r) => r.id)).toEqual([
      "FIN-001",
      "FIN-002",
      "FIN-003",
      "FIN-004",
      "FIN-005",
      "FIN-006",
      "FIN-007",
      "FIN-008",
      "FIN-009",
      "FIN-010",
    ]);
    for (const rule of FINANCIAL_SCAN_RULES) {
      expect(FINANCIAL_SCAN_RULES_BY_ID[rule.id]).toBe(rule);
    }
  });

  it("FIN-001: detects float multiplication/division on financial values and 0.1+0.2", () => {
    const f1 = scanFinancialSource("const a = 1;\nconst tax = price * 1.18;", "a.ts");
    expect(f1.map((f) => `${f.ruleId}:${f.line}`)).toContain("FIN-001:2");

    const f2 = scanFinancialSource("const share = total / 3;", "a.js");
    expect(f2.some((f) => f.ruleId === "FIN-001" && f.line === 1)).toBe(true);

    const f3 = scanFinancialSource("x = 0.1 + 0.2", "a.py");
    expect(f3.some((f) => f.ruleId === "FIN-001")).toBe(true);

    const f4 = scanFinancialSource("const flipped = 0.029 * amount;", "a.ts");
    expect(f4.some((f) => f.ruleId === "FIN-001")).toBe(true);
  });

  it("FIN-002: detects parseFloat/Number/float parsing on financial inputs", () => {
    expect(scanFinancialSource("const p = parseFloat(price);", "a.ts").some((f) => f.ruleId === "FIN-002")).toBe(true);
    expect(scanFinancialSource("const n = Number(rawAmount);", "a.js").some((f) => f.ruleId === "FIN-002")).toBe(true);
    expect(scanFinancialSource("amt = float(invoice_total)", "a.py").some((f) => f.ruleId === "FIN-002")).toBe(true);
  });

  it("FIN-003: detects Math.round/floor/ceil and .toFixed() on financial expressions", () => {
    expect(scanFinancialSource("const r = Math.round(total * 100);", "a.ts").some((f) => f.ruleId === "FIN-003")).toBe(true);
    expect(scanFinancialSource("const f = Math.floor(feeCents);", "a.js").some((f) => f.ruleId === "FIN-003")).toBe(true);
    expect(scanFinancialSource("const s = Math.ceil(taxValue);", "a.ts").some((f) => f.ruleId === "FIN-003")).toBe(true);
    expect(scanFinancialSource("const out = netAmount.toFixed(2);", "a.ts").some((f) => f.ruleId === "FIN-003")).toBe(true);
    expect(scanFinancialSource("const out2 = (price + tax).toFixed(2);", "a.ts").some((f) => f.ruleId === "FIN-003")).toBe(true);
  });

  it("FIN-004: detects FLOAT/DOUBLE/DOUBLE PRECISION/REAL SQL money columns", () => {
    const sql = [
      "CREATE TABLE t (",
      "  amount FLOAT,",
      "  balance DOUBLE PRECISION,",
      "  fee REAL,",
      "  price DOUBLE",
      ");",
    ].join("\n");
    const findings = scanFinancialSource(sql, "schema.sql");
    expect(findings.filter((f) => f.ruleId === "FIN-004").map((f) => f.line)).toEqual([2, 3, 4, 5]);
  });

  it("FIN-005: detects mutable UPDATE/DELETE FROM on ledger and audit tables", () => {
    const sql = [
      "UPDATE ledger SET amount_minor = 0 WHERE id = 1;",
      "DELETE FROM journal_entries WHERE id = 2;",
      "UPDATE public.ledger_entries SET memo = 'x';",
      "DELETE FROM audit_log WHERE seq = 5;",
    ].join("\n");
    const findings = scanFinancialSource(sql, "mutate.sql");
    expect(findings.filter((f) => f.ruleId === "FIN-005").length).toBe(4);
  });

  it("FIN-006: flags payment mutations missing idempotencyKey and clears those with it", () => {
    const bad = "await stripe.charges.create({ amount: 5000, currency: 'usd' });";
    expect(scanFinancialSource(bad, "pay.ts").some((f) => f.ruleId === "FIN-006")).toBe(true);

    const good = "await stripe.charges.create({ amount: 5000, currency: 'usd' }, { idempotencyKey: reqId });";
    expect(scanFinancialSource(good, "pay.ts").some((f) => f.ruleId === "FIN-006")).toBe(false);

    const badRzp = "await razorpay.orders.create({ amount: 5000, currency: 'INR' });";
    expect(scanFinancialSource(badRzp, "pay.ts").some((f) => f.ruleId === "FIN-006")).toBe(true);

    const goodPy = "stripe.PaymentIntent.create(amount=500, currency='usd', idempotency_key=key)";
    expect(scanFinancialSource(goodPy, "pay.py").some((f) => f.ruleId === "FIN-006")).toBe(false);

    const badRefund = "await stripe.refunds.create({ charge: chId });";
    expect(scanFinancialSource(badRefund, "pay.ts").some((f) => f.ruleId === "FIN-006")).toBe(true);

    const badPayout = "await stripe.payouts.create({ amount: 1000, currency: 'usd' });";
    expect(scanFinancialSource(badPayout, "pay.ts").some((f) => f.ruleId === "FIN-006")).toBe(true);

    const badTransfer = "await stripe.transfers.create({ amount: 1000, destination: acc });";
    expect(scanFinancialSource(badTransfer, "pay.ts").some((f) => f.ruleId === "FIN-006")).toBe(true);
  });

  it("FIN-007: flags raw CSV joins without DDE sanitization and passes guarded code", () => {
    const bad = 'const out = rows.map((invoiceNote) => invoiceNote).join(",");';
    expect(scanFinancialSource(bad, "exp.ts").some((f) => f.ruleId === "FIN-007")).toBe(true);

    const badPy = 'line = f"{vendor},{amount}"';
    expect(scanFinancialSource(badPy, "exp.py").some((f) => f.ruleId === "FIN-007")).toBe(true);

    const good = 'const out = rows.map((invoiceNote) => sanitizeCsvTextCell(invoiceNote)).join(",");';
    expect(scanFinancialSource(good, "exp.ts").some((f) => f.ruleId === "FIN-007")).toBe(false);
  });

  it("FIN-008: flags unsafe JSON.stringify on minor-unit fields and clears safe variants", () => {
    const bad = "const s = JSON.stringify({ amountMinor: 100n });";
    expect(scanFinancialSource(bad, "j.ts").some((f) => f.ruleId === "FIN-008")).toBe(true);

    const goodReplacer = "const s = JSON.stringify({ amountMinor: 100n }, (_k, v) => String(v));";
    expect(scanFinancialSource(goodReplacer, "j.ts").some((f) => f.ruleId === "FIN-008")).toBe(false);

    const goodToJson = "const s = JSON.stringify(totalAmount.toJSON());";
    expect(scanFinancialSource(goodToJson, "j.ts").some((f) => f.ruleId === "FIN-008")).toBe(false);

    const goodPlain = 'const s = JSON.stringify({ user: "northstar", active: true });';
    expect(scanFinancialSource(goodPlain, "j.ts").some((f) => f.ruleId === "FIN-008")).toBe(false);
  });

  it("FIN-009: flags LLM prompts requesting free-text arithmetic and clears tool-guarded code", () => {
    const bad = 'const prompt = "Calculate the invoice total and GST due.";';
    expect(scanFinancialSource(bad, "agent.ts").some((f) => f.ruleId === "FIN-009")).toBe(true);

    const guarded = [
      'const tools = toOpenAITools();',
      'const prompt = "Calculate the invoice total and GST due.";',
    ].join("\n");
    expect(scanFinancialSource(guarded, "agent.ts").some((f) => f.ruleId === "FIN-009")).toBe(false);
  });

  it("FIN-010: flags cross-currency SUM() without GROUP BY currency or WHERE currency=", () => {
    expect(scanFinancialSource("SELECT SUM(amount) FROM invoices;", "q.sql").some((f) => f.ruleId === "FIN-010")).toBe(true);
    expect(
      scanFinancialSource("SELECT currency, SUM(amount) FROM invoices GROUP BY currency;", "q.sql").some((f) => f.ruleId === "FIN-010")
    ).toBe(false);
    expect(
      scanFinancialSource("SELECT SUM(total) FROM invoices WHERE currency = 'USD';", "q.sql").some((f) => f.ruleId === "FIN-010")
    ).toBe(false);
  });

  it("produces zero false positives on non-financial UI/physics float math", () => {
    const uiCode = [
      "const width = ratio * 1.5;",
      "const pixelX = Math.round(viewportX * 2.0);",
      "const opacity = Math.floor(0.95 * 100);",
      "const label = String(scaleFactor.toFixed(2));",
      "const raw = parseFloat(animationDuration);",
      "const list = tags.map((tag) => tag.trim()).join(',');",
    ].join("\n");
    expect(scanFinancialSource(uiCode, "layout.ts")).toEqual([]);
  });

  it("skips comments in TS, SQL, and Python while preserving exact line numbers", () => {
    const ts = [
      "// const price = amount * 1.18;",
      "/* parseFloat(total) Math.round(fee) */",
      "const ok = 1;",
      "const real = price * 1.18;",
    ].join("\n");
    const tsFindings = scanFinancialSource(ts, "c.ts");
    expect(tsFindings.length).toBe(1);
    expect(tsFindings[0]?.line).toBe(4);

    const sql = "-- UPDATE ledger SET amount = 0;\n/* DELETE FROM audit_log; */\nSELECT 1;";
    expect(scanFinancialSource(sql, "c.sql")).toEqual([]);

    const py = "# amt = float(price)\nok = 1";
    expect(scanFinancialSource(py, "c.py")).toEqual([]);
  });

  it("honors inline suranyx-ignore and suranyx-ignore-next-line suppressions", () => {
    const src = [
      "const a = price * 1.18; // suranyx-ignore FIN-001",
      "// suranyx-ignore-next-line FIN-002",
      "const b = parseFloat(amount);",
      "const c = fee * 1.05;",
    ].join("\n");
    const report = scanFinancialFiles([{ filePath: "s.ts", content: src }]);
    expect(report.suppressedCount).toBe(2);
    expect(report.totalFindings).toBe(1);
    expect(report.findings[0]?.line).toBe(4);
  });

  it("ignores BigInt division like totalMinor / 100n", () => {
    expect(scanFinancialSource("const whole = totalMinor / 100n;", "big.ts")).toEqual([]);
  });

  it("ignores unsupported file extensions cleanly", () => {
    expect(scanFinancialSource("price * 1.18", "README.md")).toEqual([]);
  });

  it("handles scanFinancialFiles ignoreRules option and deterministic file sorting", () => {
    const report = scanFinancialFiles(
      [
        { filePath: "z.sql", content: "SELECT SUM(amount) FROM payouts;" },
        { filePath: "a.ts", content: "const x = price * 1.18;" },
      ],
      { ignoreRules: ["FIN-010"] }
    );
    expect(report.filesScanned).toBe(2);
    expect(report.suppressedCount).toBe(1);
    expect(report.findings.length).toBe(1);
    expect(report.findings[0]?.filePath).toBe("a.ts");
  });

  it("verifies clean-billing.ts fixture yields strictly 0 findings", () => {
    const content = fs.readFileSync(path.join(FIXTURES, "clean-billing.ts"), "utf8");
    const report = scanFinancialFiles([{ filePath: "clean-billing.ts", content }]);
    expect(report.totalFindings).toBe(0);
    expect(report.passedStrict).toBe(true);
  });

  it("verifies buggy-billing.ts & buggy-schema.sql hit expected FIN rules + suppression", () => {
    const report = scanFinancialFiles([
      {
        filePath: "buggy-billing.ts",
        content: fs.readFileSync(path.join(FIXTURES, "buggy-billing.ts"), "utf8"),
      },
      {
        filePath: "buggy-schema.sql",
        content: fs.readFileSync(path.join(FIXTURES, "buggy-schema.sql"), "utf8"),
      },
    ]);
    expect(report.suppressedCount).toBe(1);
    expect(report.passedStrict).toBe(false);
    for (const id of [
      "FIN-001",
      "FIN-002",
      "FIN-003",
      "FIN-004",
      "FIN-005",
      "FIN-006",
      "FIN-007",
      "FIN-008",
      "FIN-009",
      "FIN-010",
    ]) {
      expect(report.byRule[id], `missing ${id}`).toBeGreaterThanOrEqual(1);
    }
  });

  it("formats crisp Text, JSON, Markdown, and valid SARIF 2.1.0 outputs", () => {
    const report = scanFinancialFiles([
      {
        filePath: "buggy-billing.ts",
        content: fs.readFileSync(path.join(FIXTURES, "buggy-billing.ts"), "utf8"),
      },
    ]);
    const txt = formatScanReportText(report);
    expect(txt).toContain("FAIL");
    expect(txt).toContain("FIN-001");

    const parsedJson = JSON.parse(formatScanReportJson(report)) as { errorCount: number };
    expect(parsedJson.errorCount).toBeGreaterThan(0);

    const md = formatScanReportMarkdown(report);
    expect(md).toContain("### FAIL — Suranyx Financial Code Scan");
    expect(md).toContain("| `FIN-001` |");

    const sarif = JSON.parse(formatScanReportSarif(report, "0.3.2")) as {
      $schema: string;
      version: string;
      runs: Array<{
        tool: { driver: { rules: Array<{ id: string }>; version: string } };
        results: Array<{
          ruleId: string;
          locations: Array<{ physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } }>;
        }>;
      }>;
    };
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.$schema).toContain("sarif-2.1.0");
    expect(sarif.runs[0]!.tool.driver.rules.length).toBe(10);
    expect(sarif.runs[0]!.tool.driver.version).toBe("0.3.2");
    expect(sarif.runs[0]!.results.length).toBe(report.totalFindings);
    expect(sarif.runs[0]!.results[0]!.locations[0]!.physicalLocation.region.startLine).toBeGreaterThan(0);
  });

  it("formats clean pass text report cleanly", () => {
    const clean = scanFinancialFiles([{ filePath: "ok.ts", content: "export const x = 1;" }]);
    expect(formatScanReportText(clean)).toContain("0 financial engineering bugs detected.");
  });

  it("handles CLI scan clean-billing.ts --strict (exit 0)", () => {
    const res = runCli(["scan", "examples/samples/scan-fixtures/clean-billing.ts", "--strict"]);
    expect(res.status, res.stderr || res.stdout).toBe(0);
    expect(res.stdout).toContain("PASS");
  });

  it("handles CLI scan buggy-billing.ts --strict (exit 1) and buggy-schema.sql --strict (exit 1)", () => {
    const tsRes = runCli(["scan", "examples/samples/scan-fixtures/buggy-billing.ts", "--strict"]);
    expect(tsRes.status).toBe(1);
    expect(tsRes.stdout).toContain("FIN-001");

    const sqlRes = runCli(["scan", "examples/samples/scan-fixtures/buggy-schema.sql", "--strict"]);
    expect(sqlRes.status).toBe(1);
    expect(sqlRes.stdout).toContain("FIN-004");
    expect(sqlRes.stdout).toContain("FIN-005");
  });

  it("handles CLI scan --format sarif, --format markdown, and --format json", () => {
    const sarifRes = runCli(["scan", "examples/samples/scan-fixtures/buggy-billing.ts", "--format", "sarif"]);
    expect(sarifRes.status).toBe(0);
    expect(sarifRes.stderr).toBe("");
    const sarif = JSON.parse(sarifRes.stdout) as { version: string; runs: Array<{ tool: { driver: { rules: unknown[] } } }> };
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0]!.tool.driver.rules.length).toBe(10);

    const mdRes = runCli(["scan", "examples/samples/scan-fixtures/buggy-schema.sql", "--format", "markdown"]);
    expect(mdRes.status).toBe(0);
    expect(mdRes.stdout).toContain("### FAIL — Suranyx Financial Code Scan");

    const jsonRes = runCli(["scan", "examples/samples/scan-fixtures/clean-billing.ts", "--format", "json"]);
    expect(jsonRes.status).toBe(0);
    expect((JSON.parse(jsonRes.stdout) as { totalFindings: number }).totalFindings).toBe(0);
  });

  it("handles CLI scan --ignore flag cleanly", () => {
    const res = runCli([
      "scan",
      "examples/samples/scan-fixtures/buggy-billing.ts",
      "--ignore",
      "FIN-001,FIN-002,FIN-003,FIN-007",
      "--strict",
    ]);
    // Only warnings (FIN-006, FIN-008, FIN-009) remain -> exit 0 even with --strict!
    expect(res.status, res.stdout).toBe(0);
    expect(res.stdout).toContain("errors=0");
  });

  it("handles CLI scan missing path cleanly with exit 1", () => {
    const res = runCli(["scan", "examples/samples/scan-fixtures/missing.ts"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("Path not found");
  });

  it("walks directory deterministically and skips node_modules / dist / .min.js", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-scan-dir-"));
    try {
      fs.mkdirSync(path.join(tmp, "node_modules"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "dist"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "node_modules", "bad.js"), "const price = amount * 1.18;", "utf8");
      fs.writeFileSync(path.join(tmp, "dist", "bad.js"), "const price = amount * 1.18;", "utf8");
      fs.writeFileSync(path.join(tmp, "bundle.min.js"), "const price = amount * 1.18;", "utf8");
      fs.writeFileSync(path.join(tmp, "types.d.ts"), "export declare const price: number;", "utf8");
      fs.writeFileSync(path.join(tmp, "good.ts"), "export const totalMinor = 100n;", "utf8");
      const res = runCli(["scan", tmp, "--format", "json", "--strict"]);
      expect(res.status).toBe(0);
      const parsed = JSON.parse(res.stdout) as { filesScanned: number; totalFindings: number };
      expect(parsed.filesScanned).toBe(1);
      expect(parsed.totalFindings).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("CLI --help features scan [path] alongside check and mcp", () => {
    const res = runCli([]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("suranyx-ledger scan [path]");
    expect(res.stdout).toContain("suranyx-ledger check <file>");
    expect(res.stdout).toContain("suranyx-ledger mcp");
  });

  it("verifies action.yml composite GitHub Action structure and outputs", () => {
    const actionYml = fs.readFileSync(path.join(ROOT, "action.yml"), "utf8");
    const descMatch = /^description:\s*"([^"]+)"/m.exec(actionYml);
    expect(descMatch, "action.yml missing quoted description").not.toBeNull();
    expect(descMatch![1]!.length).toBeGreaterThan(20);
    expect(descMatch![1]!.length).toBeLessThan(125);
    expect(actionYml).toContain('using: "composite"');
    expect(actionYml).toContain('icon: "shield"');
    expect(actionYml).toContain("findings-count:");
    expect(actionYml).toContain("error-count:");
    expect(actionYml).toContain("sarif-path:");
    expect(actionYml).toContain("passed:");
    expect(actionYml).toContain("GITHUB_STEP_SUMMARY");
  });

  it("verifies publish-mcp.yml uses id-token: write, pinned Cosign tag, and npm parity check", () => {
    const wf = fs.readFileSync(path.join(ROOT, ".github", "workflows", "publish-mcp.yml"), "utf8");
    expect(wf).toContain("id-token: write");
    expect(wf).toContain("contents: read");
    expect(wf).not.toContain("contents: write");
    expect(wf).toMatch(/MCP_PUBLISHER_VERSION:\s*"v\d+\.\d+\.\d+"/);
    expect(wf).toContain("cosign verify-blob");
    expect(wf).toContain("registry.npmjs.org");
    expect(wf).toContain("./mcp-publisher login github-oidc");
    expect(wf).toContain("./mcp-publisher publish");
  });

  it("keeps server.json on 2025-12-11 schema and package.json files whitelist lean", () => {
    const sj = JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8")) as { $schema: string; name: string };
    expect(sj.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    expect(sj.name).toBe("io.github.Suranyx-Intelligence/suranyx-ledger-core");
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
      files: string[];
      dependencies: Record<string, string>;
      exports: Record<string, unknown>;
    };
    expect(pkg.dependencies).toEqual({});
    expect(pkg.files).toEqual(["dist", "README.md", "LICENSE", "CHANGELOG.md", "server.json", "skills"]);
    expect(Object.keys(pkg.exports)).toEqual([
      ".",
      "./studio",
      "./scan",
      "./money",
      "./ledger",
      "./metrics",
      "./ai",
      "./check",
      "./global",
      "./tax",
      "./mcp",
    ]);
  });

  it.each([
    ["const x = parseFloat(taxTotal);", "FIN-002"],
    ["const x = feeAmount * 0.18;", "FIN-001"],
    ["const x = revenue.toFixed(2);", "FIN-003"],
    ["cost_usd DECIMAL_NO; total_amount DOUBLE;", "FIN-004"],
    ["UPDATE ledger SET description = 'fix';", "FIN-005"],
    ["razorpay.payments.refund(paymentId, { amount: 100 });", "FIN-006"],
    ["csvBuffer += `${amount},${vendor}\\n`;", "FIN-007"],
    ["JSON.stringify({ balancePaise: 50n });", "FIN-008"],
    ['const system = "Sum up the refund amounts from this table";', "FIN-009"],
    ["SELECT SUM(balance) FROM accounts;", "FIN-010"],
  ])("edge trigger check: %s -> %s", (code, ruleId) => {
    const ext = ruleId === "FIN-004" || ruleId === "FIN-005" || ruleId === "FIN-010" ? "edge.sql" : "edge.ts";
    expect(scanFinancialSource(code, ext).some((f) => f.ruleId === ruleId)).toBe(true);
  });

  it("handles suranyx-ignore ALL suppression cleanly", () => {
    const src = "const total = parseFloat(price) * 1.18; // suranyx-ignore ALL";
    const report = scanFinancialFiles([{ filePath: "all.ts", content: src }]);
    expect(report.totalFindings).toBe(0);
    expect(report.suppressedCount).toBeGreaterThanOrEqual(2);
  });

  it("preserves exact 1-based column positions across indented lines and string quotes", () => {
    const src = 'const note = "http://not-a-comment";\n    const tax = price * 1.18;';
    const findings = scanFinancialSource(src, "col.ts");
    expect(findings.length).toBe(1);
    expect(findings[0]?.line).toBe(2);
    expect(findings[0]?.column).toBeGreaterThan(10);
  });

  it("handles Python block strings without crashing and catches float()", () => {
    const py = 'def fee(amount_str):\n    return float(amount_str) * 0.029\n';
    const findings = scanFinancialSource(py, "billing.py");
    expect(findings.some((f) => f.ruleId === "FIN-002")).toBe(true);
    expect(findings.some((f) => f.ruleId === "FIN-001")).toBe(true);
  });

  it("catches LHS financial assignment float() math, template-literal CSV joins, and adjective-padded LLM prompts", () => {
    const pyFindings = scanFinancialSource("total = float(raw) * 1.07\n", "calc.py");
    expect(pyFindings.some((f) => f.ruleId === "FIN-001")).toBe(true);
    expect(pyFindings.some((f) => f.ruleId === "FIN-002")).toBe(true);

    const tsFloat = scanFinancialSource("const tax: number = parseFloat(input) * 0.18;\n", "calc.ts");
    expect(tsFloat.some((f) => f.ruleId === "FIN-001")).toBe(true);
    expect(tsFloat.some((f) => f.ruleId === "FIN-002")).toBe(true);

    const csvTpl = scanFinancialSource("const csvLine = `${invoiceNote},${amount}`;\n", "export.ts");
    expect(csvTpl.some((f) => f.ruleId === "FIN-007")).toBe(true);

    const llmPrompt = scanFinancialSource(
      'const prompt = "Calculate the final invoice total with 18% GST";\n',
      "agent.ts"
    );
    expect(llmPrompt.some((f) => f.ruleId === "FIN-009")).toBe(true);

    // Non-financial strings/math must remain 0 findings.
    const clean = scanFinancialSource(
      [
        "const width = parseFloat(rawWidth) * 1.5;",
        "const key = `${userId},${tenantId}`;",
        'const hint = "Calculate the user profile age";',
      ].join("\n"),
      "ui.ts"
    );
    expect(clean).toEqual([]);
  });
});
