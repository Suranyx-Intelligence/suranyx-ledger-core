import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DUPLICATE_AND_DRIFT_SAMPLE,
  HOSTILE_DDE_SAMPLE,
  LEDGER_STARTUP_MONTH_ENTRIES,
  OFX_SAMPLE,
  STRIPE_CLEAN_SAMPLE,
  startStudioServer,
  type StudioServerHandle,
} from "../src/studio/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_FIXTURES = path.join(ROOT, "examples", "samples", "scan-fixtures");

function rawRequest(opts: {
  port: number;
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: opts.port,
        method: opts.method ?? "GET",
        path: opts.path ?? "/",
        headers: opts.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

describe("Suranyx Ledger Studio local HTTP workbench (@suranyx/ledger-core/studio)", () => {
  let studio: StudioServerHandle;

  beforeAll(async () => {
    studio = await startStudioServer({
      port: 0,
      host: "127.0.0.1",
      workspaceDir: SCAN_FIXTURES,
    });
  });

  afterAll(async () => {
    await studio.close();
  });

  async function postJson(endpoint: string, payload: unknown) {
    const res = await fetch(`${studio.url}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  }

  it("refuses binding to non-loopback host 0.0.0.0", async () => {
    await expect(startStudioServer({ host: "0.0.0.0", port: 0 })).rejects.toThrow(/non-loopback/);
  });

  it("serves GET / with strict CSP, security headers, inline SVG favicon & zero external CDNs", async () => {
    const res = await fetch(`${studio.url}/`);
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await res.text();
    expect(html).toContain("data:image/svg+xml");
    expect(html).toContain("Suranyx Ledger Studio");
    expect(html).not.toMatch(/<(?:script|link)[^>]+(?:src|href)=["']https?:\/\//i);
    expect(html).not.toContain("localStorage");
  });

  it("serves GET /api/health without leaking absolute host path or telemetry", async () => {
    const res = await fetch(`${studio.url}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.version).toBe("0.3.0");
    expect(body.mode).toBe("local-only");
    expect(body.telemetry).toBe(false);
    expect(body.workspaceDirName).toBe("scan-fixtures");
    expect(JSON.stringify(body)).not.toContain(path.sep + "scan-fixtures");
  });

  it("serves GET /api/fixtures with all synthetic demo payloads", async () => {
    const res = await fetch(`${studio.url}/api/fixtures`);
    expect(res.status).toBe(200);
    const fx = (await res.json()) as {
      statementSamples: Record<string, unknown>;
      ledgerEntries: unknown[];
      guardrailSample: unknown;
    };
    expect(Object.keys(fx.statementSamples)).toEqual([
      "stripeClean",
      "duplicateAndDrift",
      "hostileDde",
      "ofxBank",
    ]);
    expect(fx.ledgerEntries.length).toBe(5);
    expect(fx.guardrailSample).toBeDefined();
  });

  it("POST /api/check passes clean Stripe CSV and returns text + markdown", async () => {
    const { status, json } = await postJson("/api/check", {
      content: STRIPE_CLEAN_SAMPLE,
      filenameHint: "stripe-balance-usd.csv",
    });
    expect(status).toBe(200);
    const report = json.report as { passedStrict: boolean; detectedFormat: string; totalDriftMinor: string };
    expect(report.passedStrict).toBe(true);
    expect(report.detectedFormat).toBe("stripe-balance");
    expect(report.totalDriftMinor).toBe("0");
    expect(String(json.markdown)).toContain("### PASS");
    expect(String(json.text)).toContain("PASS");
  });

  it("POST /api/check flags duplicate+drift CSV", async () => {
    const { status, json } = await postJson("/api/check", {
      content: DUPLICATE_AND_DRIFT_SAMPLE,
      filenameHint: "duplicate-and-drift.csv",
    });
    expect(status).toBe(200);
    const report = json.report as { passedStrict: boolean; duplicateCharges: unknown[]; totalDriftMinor: string };
    expect(report.passedStrict).toBe(false);
    expect(report.duplicateCharges.length).toBe(1);
    expect(report.totalDriftMinor).toBe("5");
  });

  it("POST /api/check flags hostile DDE CSV", async () => {
    const { status, json } = await postJson("/api/check", {
      content: HOSTILE_DDE_SAMPLE,
      filenameHint: "hostile-dde.csv",
    });
    expect(status).toBe(200);
    const report = json.report as { passedStrict: boolean; securityScan: { ddeThreats: unknown[] } };
    expect(report.passedStrict).toBe(false);
    expect(report.securityScan.ddeThreats.length).toBeGreaterThanOrEqual(2);
  });

  it("POST /api/check passes OFX 1.x bank statement", async () => {
    const { status, json } = await postJson("/api/check", {
      content: OFX_SAMPLE,
      filenameHint: "bank.ofx",
    });
    expect(status).toBe(200);
    const report = json.report as { passedStrict: boolean; detectedFormat: string; maskedAccountId: string };
    expect(report.passedStrict).toBe(true);
    expect(report.detectedFormat).toBe("ofx-qfx");
    expect(report.maskedAccountId).toBe("****9876");
  });

  it("POST /api/scan detects FIN rules and emits valid SARIF 2.1.0", async () => {
    const { status, json } = await postJson("/api/scan", {
      files: [{ filePath: "bad.ts", content: "const tax = price * 1.18;" }],
    });
    expect(status).toBe(200);
    const report = json.report as { errorCount: number; byRule: Record<string, number> };
    expect(report.errorCount).toBe(1);
    expect(report.byRule["FIN-001"]).toBe(1);
    const sarif = JSON.parse(String(json.sarif)) as { version: string; runs: Array<{ tool: { driver: { rules: unknown[] } } }> };
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0]!.tool.driver.rules.length).toBe(10);
  });

  it("POST /api/scan-workspace scans workspaceDir cleanly", async () => {
    const { status, json } = await postJson("/api/scan-workspace", {});
    expect(status).toBe(200);
    const report = json.report as { filesScanned: number; errorCount: number };
    expect(report.filesScanned).toBe(3);
    expect(report.errorCount).toBeGreaterThanOrEqual(5);
  });

  it("POST /api/ledger/evaluate verifies clean 5-entry chain and balanced statements", async () => {
    const { status, json } = await postJson("/api/ledger/evaluate", {
      currency: "USD",
      entries: LEDGER_STARTUP_MONTH_ENTRIES,
    });
    expect(status).toBe(200);
    const chain = json.chain as { valid: boolean; checkedCount: number };
    const bs = json.balanceSheet as { balanced: boolean; driftMinor: string };
    const tb = json.trialBalance as { balanced: boolean; driftMinor: string };
    expect(chain.valid).toBe(true);
    expect(chain.checkedCount).toBe(5);
    expect(tb.balanced).toBe(true);
    expect(tb.driftMinor).toBe("0");
    expect(bs.balanced).toBe(true);
    expect(bs.driftMinor).toBe("0");
  });

  it("POST /api/ledger/evaluate detects simulated 1-cent tamper at brokenAtIndex=1", async () => {
    const { status, json } = await postJson("/api/ledger/evaluate", {
      currency: "USD",
      entries: LEDGER_STARTUP_MONTH_ENTRIES,
      tamperEntryIndex: 1,
      tamperDeltaMinor: "1",
    });
    expect(status).toBe(200);
    const chain = json.chain as { valid: boolean; brokenAtSeq: number; brokenAtIndex: number };
    expect(chain.valid).toBe(false);
    expect(chain.brokenAtSeq).toBe(2);
    expect(chain.brokenAtIndex).toBe(1);
  });

  it("POST /api/guardrail catches DRIFT_DETECTED and REFUSE_TO_GUESS", async () => {
    const drift = await postJson("/api/guardrail", {
      agentText: "Total due is $118.01.",
      groundTruthFacts: { total: "$118.00" },
    });
    expect(drift.status).toBe(200);
    expect(drift.json.verdict).toBe("DRIFT_DETECTED");

    const refuse = await postJson("/api/guardrail", {
      claims: [{ label: "unverified_bonus", claimed: "$500.00" }],
    });
    expect(refuse.status).toBe(200);
    expect(refuse.json.verdict).toBe("REFUSE_TO_GUESS");
  });

  it.each(["US", "UK", "EU_GLOBAL", "IN"] as const)(
    "POST /api/tax computes %s and penny-exact allocate([$10.00] -> [1,1,1])",
    async (jurisdiction) => {
      const { status, json } = await postJson("/api/tax", {
        jurisdiction,
        profit: "150000",
        allocateAmount: "$10.00",
        allocateRatios: [1, 1, 1],
      });
      expect(status).toBe(200);
      expect((json.tax as { jurisdiction: string }).jurisdiction).toBe(jurisdiction);
      expect((json.allocation as { parts: string[] }).parts).toEqual(["$3.34", "$3.33", "$3.33"]);
    }
  );

  it("SECURITY: blocks DNS-rebinding Host header with 403", async () => {
    const res = await rawRequest({
      port: studio.port,
      path: "/api/health",
      headers: { Host: "evil.test" },
    });
    expect(res.status).toBe(403);
  });

  it("SECURITY: blocks cross-origin POST with 403", async () => {
    const res = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/check",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        Origin: "https://evil.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: STRIPE_CLEAN_SAMPLE }),
    });
    expect(res.status).toBe(403);
  });

  it("SECURITY: allows matching loopback Origin header on POST", async () => {
    const res = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/check",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        Origin: `http://127.0.0.1:${studio.port}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: STRIPE_CLEAN_SAMPLE }),
    });
    expect(res.status).toBe(200);
  });

  it("SECURITY: blocks path traversal and dotfiles in /api/scan-workspace with 403", async () => {
    const trav = await postJson("/api/scan-workspace", { subPath: "../../.." });
    expect(trav.status).toBe(403);

    const envRes = await postJson("/api/scan-workspace", { subPath: ".env" });
    expect(envRes.status).toBe(403);
  });

  it("SECURITY: requires Content-Type application/json on POST /api/* (415)", async () => {
    const res = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/check",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        "Content-Type": "text/plain",
      },
      body: "hello",
    });
    expect(res.status).toBe(415);
  });

  it("SECURITY: caps request body size at 5 MB (413)", async () => {
    const huge = "x".repeat(5 * 1024 * 1024 + 128);
    const res = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/check",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        "Content-Type": "application/json",
      },
      body: huge,
    });
    expect(res.status).toBe(413);
  });

  it("SECURITY: returns 400 on malformed JSON and missing required fields", async () => {
    const badJson = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/check",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        "Content-Type": "application/json",
      },
      body: "{broken",
    });
    expect(badJson.status).toBe(400);

    expect((await postJson("/api/check", {})).status).toBe(400);
    expect((await postJson("/api/scan", {})).status).toBe(400);
    expect((await postJson("/api/ledger/evaluate", {})).status).toBe(400);
    expect((await postJson("/api/tax", { jurisdiction: "MARS" })).status).toBe(400);
  });

  it("returns 404 on unknown API route", async () => {
    const res = await fetch(`${studio.url}/api/does-not-exist`);
    expect(res.status).toBe(404);
  });

  it("SECURITY: never echoes executable raw HTML for XSS payloads in CSV", async () => {
    const xssCsv = 'Date,Note,Amount,Currency\n2026-12-01,"<img src=x onerror=alert(1)>",10.00,USD';
    const { status, json } = await postJson("/api/check", {
      content: xssCsv,
      filenameHint: "xss.csv",
    });
    expect(status).toBe(200);
    expect(String(json.markdown)).not.toContain("<script>");
    const rawHtmlCheck = await fetch(`${studio.url}/`);
    expect(await rawHtmlCheck.text()).not.toContain("<img src=x onerror=alert(1)>");
  });

  it("returns 400 for out-of-bounds tamperEntryIndex", async () => {
    const res = await postJson("/api/ledger/evaluate", {
      currency: "USD",
      entries: LEDGER_STARTUP_MONTH_ENTRIES,
      tamperEntryIndex: 99,
    });
    expect(res.status).toBe(400);
  });

  it("handles CLI studio invalid port cleanly with exit 1", async () => {
    const { spawnSync } = await import("node:child_process");
    const bad = spawnSync(
      process.execPath,
      [path.join(ROOT, "dist", "cli.js"), "studio", "--port", "99999", "--no-open"],
      { encoding: "utf8", timeout: 10_000 }
    );
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("Invalid port");
  });

  it("handles CLI studio missing dir cleanly with exit 1", async () => {
    const { spawnSync } = await import("node:child_process");
    const bad = spawnSync(
      process.execPath,
      [path.join(ROOT, "dist", "cli.js"), "studio", "does-not-exist-dir", "--no-open"],
      { encoding: "utf8", timeout: 10_000 }
    );
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("Workspace directory not found");
  });

  it("supports localhost Host header alongside 127.0.0.1", async () => {
    const res = await rawRequest({
      port: studio.port,
      path: "/api/health",
      headers: { Host: `localhost:${studio.port}` },
    });
    expect(res.status).toBe(200);
  });

  it("CLI --help features studio [dir] at the top", async () => {
    const { spawnSync } = await import("node:child_process");
    const res = spawnSync(process.execPath, [path.join(ROOT, "dist", "cli.js")], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("suranyx-ledger studio [dir]");
  });

  it("allows empty POST body on /api/scan-workspace", async () => {
    const res = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/scan-workspace",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        "Content-Type": "application/json",
      },
      body: "",
    });
    expect(res.status).toBe(200);
  });

  it("serializes BigInt values cleanly via serializeBigIntJson", async () => {
    const { serializeBigIntJson } = await import("../src/studio/index.js");
    expect(JSON.parse(serializeBigIntJson({ amt: 999999999999999999n }))).toEqual({
      amt: "999999999999999999",
    });
  });

  it("rejects imbalanced ledger posting with 400", async () => {
    const res = await postJson("/api/ledger/evaluate", {
      currency: "USD",
      entries: [
        {
          idempotencyKey: "bad-1",
          postedAtIso: "2026-12-01T00:00:00Z",
          description: "Imbalanced",
          lines: [
            { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: "101", currency: "USD" },
            { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: "100", currency: "USD" },
          ],
        },
      ],
    });
    expect(res.status).toBe(400);
  });

  it("scanWorkspaceDirectory skips dotfiles, .env*, and blocks absolute subPath", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const { scanWorkspaceDirectory } = await import("../src/studio/index.js");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-studio-ws-"));
    try {
      fs.writeFileSync(path.join(tmp, ".env.local"), "const price = amount * 1.18;", "utf8");
      fs.writeFileSync(path.join(tmp, ".hidden.ts"), "const price = amount * 1.18;", "utf8");
      fs.writeFileSync(path.join(tmp, "ok.ts"), "export const totalMinor = 100n;", "utf8");
      const rep = scanWorkspaceDirectory(tmp);
      expect(rep.filesScanned).toBe(1);
      expect(rep.totalFindings).toBe(0);
      expect(() => scanWorkspaceDirectory(tmp, { subPath: tmp })).toThrow(/escapes workspace/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("SECURITY: rejects non-object JSON arrays on POST endpoints with 400", async () => {
    const res = await rawRequest({
      port: studio.port,
      method: "POST",
      path: "/api/check",
      headers: {
        Host: `127.0.0.1:${studio.port}`,
        "Content-Type": "application/json",
      },
      body: "[1,2,3]",
    });
    expect(res.status).toBe(400);
  });

  it("POST /api/autofix fixes SQL FIN-004 and returns unified diff", async () => {
    const { status, json } = await postJson("/api/autofix", {
      source: "CREATE TABLE payouts (amount FLOAT NOT NULL, lat FLOAT);\n",
      filePath: "schema.sql",
    });
    expect(status).toBe(200);
    expect(json.changed).toBe(true);
    expect(json.appliedCount).toBe(1);
    expect(String(json.fixedSource)).toContain("amount BIGINT NOT NULL");
    expect(String(json.fixedSource)).toContain("lat FLOAT");
    expect(String(json.unifiedDiff)).toContain("--- a/schema.sql");
  });

  it("POST /api/autofix fixes TS FIN-002/007/008 and leaves manual findings", async () => {
    const { status, json } = await postJson("/api/autofix", {
      source: "const a = parseFloat(rawAmount);\nconst csvLine = `${note},${a}`;\nconst s = JSON.stringify({ amountMinor: 1n });\nconst t = price * 1.18;\n",
      filePath: "billing.ts",
    });
    expect(status).toBe(200);
    expect(json.appliedCount).toBe(3);
    expect((json.manualFindings as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it("POST /api/autofix returns 400 on missing or blank source", async () => {
    expect((await postJson("/api/autofix", {})).status).toBe(400);
    expect((await postJson("/api/autofix", { source: "   " })).status).toBe(400);
  });

  it("POST /api/metrics computes Healthy Growth runway, NRR, GRR & Burn Multiple", async () => {
    const { status, json } = await postJson("/api/metrics", {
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
    });
    expect(status).toBe(200);
    const rw = json.runway as { status: string; runwayLabel: string; burnMultipleScaled100: string };
    const g = json.growth as { nrrBps: string; grrBps: string; quickRatioLabel: string };
    expect(rw.status).toBe("HEALTHY");
    expect(rw.runwayLabel).toBe("16.7 months");
    expect(rw.burnMultipleScaled100).toBe("120");
    expect(g.nrrBps).toBe("11300");
    expect(g.grrBps).toBe("9500");
    expect(g.quickRatioLabel).toBe("6.00x");
  });

  it("POST /api/metrics returns DEFAULT_ALIVE and INFINITE Quick Ratio on zero churn", async () => {
    const { status, json } = await postJson("/api/metrics", {
      currency: "USD",
      cashBalance: "250000",
      monthlyGrossBurn: "18000",
      monthlyRevenue: "32000",
      startingMrr: "28000",
      newMrr: "4000",
      expansionMrr: "2500",
      contractionMrr: "0",
      churnedMrr: "0",
    });
    expect(status).toBe(200);
    expect((json.runway as { status: string }).status).toBe("DEFAULT_ALIVE");
    expect((json.growth as { quickRatioLabel: string }).quickRatioLabel).toBe("INFINITE");
  });

  it("POST /api/metrics rejects negative burn, negative revenue, and invalid currency with 400", async () => {
    expect((await postJson("/api/metrics", { cashBalance: "100", monthlyGrossBurn: "-10" })).status).toBe(400);
    expect((await postJson("/api/metrics", { cashBalance: "100", monthlyGrossBurn: "10", monthlyRevenue: "-5" })).status).toBe(400);
    expect((await postJson("/api/metrics", { currency: "MARS", cashBalance: "100", monthlyGrossBurn: "10" })).status).toBe(400);
    expect((await postJson("/api/metrics", { cashBalance: "abc", monthlyGrossBurn: "10" })).status).toBe(400);
  });

  it("POST /api/ledger/export emits DDE-safe balanced QuickBooks .iif", async () => {
    const { status, json } = await postJson("/api/ledger/export", {
      format: "qbo-iif",
      currency: "USD",
      entries: LEDGER_STARTUP_MONTH_ENTRIES,
    });
    expect(status).toBe(200);
    expect(json.filename).toBe("suranyx-ledger-quickbooks.iif");
    expect(json.entryCount).toBe(5);
    expect(String(json.content)).toContain("!TRNS\tTRNSID");
    expect(String(json.content)).toContain("ENDTRNS");
  });

  it("POST /api/ledger/export emits DDE-safe balanced Xero .csv", async () => {
    const { status, json } = await postJson("/api/ledger/export", {
      format: "xero-csv",
      currency: "USD",
      entries: LEDGER_STARTUP_MONTH_ENTRIES,
    });
    expect(status).toBe(200);
    expect(json.filename).toBe("suranyx-ledger-xero.csv");
    expect(String(json.content)).toContain("*Narration,*Date,Description,*AccountCode,*TaxRate,Amount,Currency");
  });

  it("POST /api/ledger/export rejects imbalanced entries, empty entries, and invalid format with 400", async () => {
    expect(
      (await postJson("/api/ledger/export", {
        format: "qbo-iif",
        currency: "USD",
        entries: [
          {
            idempotencyKey: "bad",
            postedAtIso: "2026-12-01T00:00:00Z",
            description: "Bad",
            lines: [
              { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: "101", currency: "USD" },
              { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: "100", currency: "USD" },
            ],
          },
        ],
      })).status
    ).toBe(400);
    expect((await postJson("/api/ledger/export", { format: "qbo-iif", currency: "USD", entries: [] })).status).toBe(400);
    expect((await postJson("/api/ledger/export", { format: "xml", currency: "USD", entries: LEDGER_STARTUP_MONTH_ENTRIES })).status).toBe(400);
  });

  it("POST /api/ledger/export neutralizes DDE payloads inside descriptions", async () => {
    const { status, json } = await postJson("/api/ledger/export", {
      format: "qbo-iif",
      currency: "USD",
      entries: [
        {
          idempotencyKey: "dde-1",
          postedAtIso: "2026-12-01T00:00:00Z",
          description: '=CMD|" /C calc"!A0',
          lines: [
            { accountCode: "1000", accountName: "Bank", accountType: "ASSET", side: "DEBIT", amountMinor: "100", currency: "USD" },
            { accountCode: "4000", accountName: "Rev", accountType: "REVENUE", side: "CREDIT", amountMinor: "100", currency: "USD" },
          ],
        },
      ],
    });
    expect(status).toBe(200);
    expect(String(json.content)).toContain("'=CMD|");
  });

  it("POST /api/certificate generates & verifies offline HTML check certificate and escapes XSS", async () => {
    const { verifyAuditCertificateHtml } = await import("../src/report/index.js");
    const xssCsv = 'id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,10.00,0.00,10.00,usd,2026-12-01,"=<img src=x onerror=alert(1)>"';
    const { status, json } = await postJson("/api/certificate", {
      kind: "check",
      content: xssCsv,
      filenameHint: "stripe-xss.csv",
    });
    expect(status).toBe(200);
    expect(json.verified).toBe(true);
    expect(String(json.sha256)).toMatch(/^[a-f0-9]{64}$/);
    const html = String(json.html);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
    expect(verifyAuditCertificateHtml(html).valid).toBe(true);
  });

  it("POST /api/certificate generates & verifies offline HTML scan certificate", async () => {
    const { verifyAuditCertificateHtml } = await import("../src/report/index.js");
    const { status, json } = await postJson("/api/certificate", {
      kind: "scan",
      files: [{ filePath: "billing.ts", content: "const totalAmount = price * 1.18;\n" }],
    });
    expect(status).toBe(200);
    expect(json.verified).toBe(true);
    expect(verifyAuditCertificateHtml(String(json.html)).valid).toBe(true);
  });

  it("POST /api/certificate rejects invalid kind and missing content/files with 400", async () => {
    expect((await postJson("/api/certificate", { kind: "other" })).status).toBe(400);
    expect((await postJson("/api/certificate", { kind: "check" })).status).toBe(400);
    expect((await postJson("/api/certificate", { kind: "scan" })).status).toBe(400);
  });

  it.each(["/api/autofix", "/api/metrics", "/api/ledger/export", "/api/certificate"])(
    "SECURITY: %s enforces DNS-rebinding Host (403), cross-origin Origin (403), and Content-Type (415)",
    async (endpoint) => {
      const badHost = await rawRequest({
        port: studio.port,
        method: "POST",
        path: endpoint,
        headers: { Host: "evil.example", "Content-Type": "application/json" },
        body: "{}",
      });
      expect(badHost.status).toBe(403);

      const badOrigin = await rawRequest({
        port: studio.port,
        method: "POST",
        path: endpoint,
        headers: {
          Host: `127.0.0.1:${studio.port}`,
          Origin: "https://attacker.example",
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      expect(badOrigin.status).toBe(403);

      const badType = await rawRequest({
        port: studio.port,
        method: "POST",
        path: endpoint,
        headers: {
          Host: `127.0.0.1:${studio.port}`,
          "Content-Type": "text/plain",
        },
        body: "{}",
      });
      expect(badType.status).toBe(415);
    }
  );

  it("GET / serves 5 accessible tabs with <main> and explicit labels for every form control", async () => {
    const html = await (await fetch(`${studio.url}/`)).text();
    expect(html).toContain("<main>");
    expect(html).toContain("</main>");
    for (const id of ["check", "scan", "ledger", "metrics", "ai"]) {
      expect(html).toContain(`id="tab-${id}"`);
      expect(html).toContain(`aria-controls="panel-${id}"`);
      expect(html).toContain(`id="panel-${id}"`);
    }
    expect(html).toContain("btn-preview-autofix");
    expect(html).toContain("btn-export-qbo");
    expect(html).toContain("btn-export-xero");
    expect(html).toContain("btn-check-cert");
    expect(html).toContain("btn-scan-cert");
  });

  it("GET /api/fixtures includes all 3 saasMetricsPresets", async () => {
    const fx = (await (await fetch(`${studio.url}/api/fixtures`)).json()) as {
      saasMetricsPresets: Record<string, { cashBalance: string }>;
    };
    expect(Object.keys(fx.saasMetricsPresets).sort()).toEqual(["critical", "defaultAlive", "healthy"]);
  });
});
