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
    expect(out).toContain("@suranyx/ledger-core v0.1.0");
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
});
