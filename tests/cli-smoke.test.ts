import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { verifyAuditManifestDigest } from "../src/index.js";

const CLI_PATH = path.resolve(__dirname, "../dist/cli.js");

function runCli(args: string[]): string {
  return execFileSync(process.execPath, [CLI_PATH, ...args], {
    encoding: "utf8",
    timeout: 20_000,
  });
}

describe("suranyx-ledger CLI smoke tests", () => {
  it("prints help overview when invoked without args", () => {
    const out = runCli([]);
    expect(out).toContain("@suranyx/ledger-core v0.3.2");
    expect(out).toContain("suranyx-ledger demo");
    expect(out).toContain("suranyx-ledger tax");
  });

  it("runs demo command cleanly with USD/INR isolation, DDE shield, and entity optimizer", () => {
    const out = runCli(["demo"]);
    expect(out).toContain("Isolated Multi-Currency MoneyMinor");
    expect(out).toContain("Excel DDE Formula-Injection Shield");
    expect(out).toContain("'=HYPERLINK");
    expect(out).toContain("Entity Optimizer");
  });

  it("runs bench command with exact 0n drift", () => {
    const out = runCli(["bench", "--rows", "1000"]);
    expect(out).toContain("Rows processed   : 1,000");
    expect(out).toContain("drift=0n (EXACT ZERO DRIFT)");
  });

  it("runs tax --mode entity cleanly", () => {
    const out = runCli(["tax", "--revenue", "4500000", "--expenses", "800000", "--mode", "entity"]);
    expect(out).toContain("4-Way Entity Structure Optimizer");
    expect(out).toContain("Indicative — Needs CA Review");
    expect(out).toContain("Best Structure");
  });

  it("runs tax --mode individual cleanly with Sec 157 marginal relief at ₹12.1L", () => {
    const out = runCli(["tax", "--mode", "individual", "--income", "1210000", "--salaried", "false"]);
    expect(out).toContain("₹10,400.00");
    expect(out).toContain("₹51,500.00");
  });

  it("runs tax --mode corporate cleanly with Sec 200 22% and 14% MAT", () => {
    const out = runCli(["tax", "--mode", "corporate", "--profit", "5000000"]);
    expect(out).toContain("Sec 200 (22%)");
    expect(out).toContain("Normal + 14% MAT");
  });

  it("runs tax --mode advance cleanly for regular and presumptive", () => {
    const reg = runCli(["tax", "--mode", "advance", "--tax", "450000"]);
    expect(reg).toContain("JUN15");
    expect(reg).toContain("MAR15");
    const pres = runCli(["tax", "--mode", "advance", "--tax", "450000", "--presumptive"]);
    expect(pres).not.toContain("JUN15");
    expect(pres).toContain("MAR15");
  });

  it("runs reconcile on local bank CSV and writes verified DDE-safe CSV + SHA-256 manifest", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-lc-cli-"));
    try {
      const bankPath = path.join(tmp, "bank.csv");
      const outPath = path.join(tmp, "audit.csv");
      fs.writeFileSync(
        bankPath,
        [
          "Date,Narration,Debit,Credit,Balance",
          "05-December-2026,=HYPERLINK(\"http://evil.test\"),1200.00,,8800.00",
        ].join("\n"),
        "utf8"
      );
      const out = runCli(["reconcile", "--bank", bankPath, "--out", outPath]);
      expect(out).toContain("verified=true");
      const csv = fs.readFileSync(outPath, "utf8");
      expect(csv).toContain("'=HYPERLINK");
      const manifest = JSON.parse(fs.readFileSync(`${outPath}.manifest.json`, "utf8"));
      expect(verifyAuditManifestDigest(manifest)).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs inspect --json cleanly on Mercury USD CSV", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-lc-insp-"));
    try {
      const f = path.join(tmp, "mercury-usd.csv");
      fs.writeFileSync(
        f,
        [
          "Date (UTC),Description,Amount,Status,Source Account,Bank Description,Reference,Note,Timestamp",
          "2026-10-02,AWS Cloud,-1450.00,Sent,Mercury Checking,AWS,REF-AWS-1,,2026-10-02T10:00:00Z",
          "2026-10-03,Client Wire,5000.00,Sent,Mercury Checking,WIRE,REF-WIRE-1,,2026-10-03T12:00:00Z",
        ].join("\n"),
        "utf8"
      );
      const out = runCli(["inspect", f, "--json"]);
      const parsed = JSON.parse(out) as Record<string, unknown>;
      expect(parsed.currencies).toEqual(["USD"]);
      expect(parsed.bankTransactions).toBe(2);
      expect(parsed.ddeThreatsDetected).toBe(0);
      expect((parsed.totalsByCurrency as Record<string, Record<string, string>>).USD?.inflowsMinor).toBe("500000");
      expect((parsed.totalsByCurrency as Record<string, Record<string, string>>).USD?.outflowsMinor).toBe("145000");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs audit-csv returning exit 0 on clean CSV and exit 1 on hostile DDE CSV", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-lc-aud-"));
    try {
      const cleanPath = path.join(tmp, "clean.csv");
      fs.writeFileSync(cleanPath, "Date,Description,Amount\n2026-10-01,Cloud Hosting,-149.99\n", "utf8");
      const cleanOut = runCli(["audit-csv", cleanPath, "--strict"]);
      expect(cleanOut).toContain("PASS:");

      const hostilePath = path.join(tmp, "hostile.csv");
      fs.writeFileSync(
        hostilePath,
        'Date,Note,Amount\n2026-10-01,"=HYPERLINK(""http://evil.test"")",100.00\n2026-10-02,"\uFF1DCMD",200.00\n',
        "utf8"
      );
      let exitCode = 0;
      let combinedErr = "";
      try {
        execFileSync(process.execPath, [CLI_PATH, "audit-csv", hostilePath, "--strict"], { encoding: "utf8" });
      } catch (err: unknown) {
        const e = err as { status?: number; stderr?: string };
        exitCode = e.status ?? -1;
        combinedErr = String(e.stderr ?? "");
      }
      expect(exitCode).toBe(1);
      expect(combinedErr).toContain("FAIL:");
      expect(combinedErr).toContain("UNICODE_FULLWIDTH_PREFIX");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs init-adapter scaffolding adapter, test, and sample CSV into a temp dir", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-lc-init-"));
    try {
      const out = runCli(["init-adapter", "revolut-business", "--out", tmp]);
      expect(out).toContain("revolutBusinessAdapter.ts");
      expect(fs.existsSync(path.join(tmp, "revolutBusinessAdapter.ts"))).toBe(true);
      expect(fs.existsSync(path.join(tmp, "revolut-business-adapter.test.ts"))).toBe(true);
      expect(fs.existsSync(path.join(tmp, "revolut-business-sample.csv"))).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs audit-csv --json cleanly and reports structured threats", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-lc-audj-"));
    try {
      const f = path.join(tmp, "bad.csv");
      fs.writeFileSync(f, 'Date,Note\n2026-10-01,"=1+1"\n', "utf8");
      let stdout = "";
      let code = 0;
      try {
        execFileSync(process.execPath, [CLI_PATH, "audit-csv", f, "--json"], { encoding: "utf8" });
      } catch (err: unknown) {
        const e = err as { status?: number; stdout?: string };
        code = e.status ?? -1;
        stdout = String(e.stdout ?? "");
      }
      expect(code).toBe(1);
      const report = JSON.parse(stdout) as { clean: boolean; threatCount: number };
      expect(report.clean).toBe(false);
      expect(report.threatCount).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("init-adapter rejects invalid slugs and refuses overwriting without --force", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-lc-init2-"));
    try {
      let badSlugCode = 0;
      try {
        execFileSync(process.execPath, [CLI_PATH, "init-adapter", "INVALID SLUG!"], { encoding: "utf8" });
      } catch (err: unknown) {
        badSlugCode = (err as { status?: number }).status ?? -1;
      }
      expect(badSlugCode).toBe(1);

      runCli(["init-adapter", "brex-cash", "--out", tmp]);
      let overwriteCode = 0;
      try {
        execFileSync(process.execPath, [CLI_PATH, "init-adapter", "brex-cash", "--out", tmp], { encoding: "utf8" });
      } catch (err: unknown) {
        overwriteCode = (err as { status?: number }).status ?? -1;
      }
      expect(overwriteCode).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs tax --region US cleanly with 0n quarterly drift", () => {
    const out = runCli(["tax", "--region", "US", "--profit", "150000"]);
    expect(out).toContain("US 2026 Federal Business Estimator");
    expect(out).toContain("drift=0n");
    expect(out).toContain("C-Corp");
  });

  it("runs tax --region UK cleanly with marginal relief & VAT threshold check", () => {
    const out = runCli(["tax", "--region", "UK", "--profit", "120000"]);
    expect(out).toContain("UK 2026-27 Business Tax Estimator");
    expect(out).toContain("MARGINAL_RELIEF_19_TO_25");
    expect(out).toContain("REACHED");
  });

  it("runs tax --region EU_GLOBAL --gross 99.99 --vat-bps 2000 --currency EUR cleanly", () => {
    const out = runCli(["tax", "--region", "EU_GLOBAL", "--gross", "99.99", "--vat-bps", "2000", "--currency", "EUR"]);
    expect(out).toContain("VAT/GST Exact Splitter (EUR)");
    expect(out).toContain("balanced=true (drift=0n)");
  });

  it("runs tax --region US --json returning valid BigInt-serialized JSON", () => {
    const out = runCli(["tax", "--region", "US", "--profit", "150000", "--json"]);
    const parsed = JSON.parse(out) as { jurisdiction: string; entities: unknown[] };
    expect(parsed.jurisdiction).toBe("US");
    expect(parsed.entities.length).toBe(3);
  });

  it("prints exact version for --version and -v with exit 0", () => {
    expect(runCli(["--version"]).trim()).toBe("0.3.2");
    expect(runCli(["-v"]).trim()).toBe("0.3.2");
  });

  it("exits 1 with stderr message for unknown commands", () => {
    let exitCode = 0;
    let stderr = "";
    try {
      execFileSync(process.execPath, [CLI_PATH, "not-a-real-cmd"], { encoding: "utf8" });
    } catch (err: unknown) {
      const e = err as { status?: number; stderr?: string };
      exitCode = e.status ?? -1;
      stderr = String(e.stderr ?? "");
    }
    expect(exitCode).toBe(1);
    expect(stderr).toContain("Unknown command: not-a-real-cmd");
  });

  it("lists bundled sanitized samples via --list-samples", () => {
    const out = runCli(["--list-samples"]);
    expect(out).toContain("mercury-usd");
    expect(out).toContain("hostile-dde");
    expect(out).toContain("stripe-balance-usd");
  });

  it("runs inspect, audit-csv, and check against bundled --sample fixtures without a git clone", () => {
    const inspOut = runCli(["inspect", "--sample", "mercury-usd", "--json"]);
    const insp = JSON.parse(inspOut) as { file: string; currencies: string[]; bankTransactions: number };
    expect(insp.file).toBe("mercury-usd.csv");
    expect(insp.currencies).toEqual(["USD"]);
    expect(insp.bankTransactions).toBe(3);

    const checkOut = runCli(["check", "--sample", "stripe-balance-usd", "--strict"]);
    expect(checkOut).toContain("stripe-balance");

    let hostileCode = 0;
    let hostileErr = "";
    try {
      execFileSync(process.execPath, [CLI_PATH, "audit-csv", "--sample", "hostile-dde", "--strict"], {
        encoding: "utf8",
      });
    } catch (err: unknown) {
      const e = err as { status?: number; stderr?: string };
      hostileCode = e.status ?? -1;
      hostileErr = String(e.stderr ?? "");
    }
    expect(hostileCode).toBe(1);
    expect(hostileErr).toContain("FAIL: hostile-dde.csv");

    let traversalCode = 0;
    try {
      execFileSync(process.execPath, [CLI_PATH, "inspect", "--sample", "../../package.json"], {
        encoding: "utf8",
      });
    } catch (err: unknown) {
      traversalCode = (err as { status?: number }).status ?? -1;
    }
    expect(traversalCode).toBe(1);
  });
});
