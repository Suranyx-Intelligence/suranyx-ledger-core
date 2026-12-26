import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  autoFixFinancialFiles,
  autoFixFinancialSource,
  formatUnifiedDiff,
  scanFinancialFiles,
  scanFinancialSource,
} from "../src/scan/index.js";
import {
  HOOK_MARKER_END,
  HOOK_MARKER_START,
  InitHooksError,
  initGitHooks,
} from "../src/initHooks.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT, "dist", "cli.js");
const TSC_JS = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");

function runCli(
  args: string[],
  cwd = ROOT,
  extraEnv?: Record<string, string>
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: "utf8",
    cwd,
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
    timeout: 20_000,
  });
  return {
    status: res.status ?? 1,
    stdout: String(res.stdout ?? ""),
    stderr: String(res.stderr ?? ""),
  };
}

function initTempGitRepo(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "--local", "user.name", "Test Bot"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "--local", "user.email", "test@example.com"], { cwd: dir, stdio: "ignore" });
  return dir;
}

describe("FIN-004 safe SQL auto-fixer", () => {
  it.each([
    ["amount DOUBLE PRECISION NOT NULL,", "amount BIGINT NOT NULL,"],
    ["fee FLOAT DEFAULT 0,", "fee BIGINT DEFAULT 0,"],
    ["tax REAL,", "tax BIGINT,"],
    ["net_amount DOUBLE", "net_amount BIGINT"],
    ["payout_total FLOAT8 NOT NULL,", "payout_total BIGINT NOT NULL,"],
    ['"gross_revenue" REAL DEFAULT 0.0,', '"gross_revenue" BIGINT DEFAULT 0.0,'],
  ])("rewrites financial column %s -> %s", (before, after) => {
    const sql = `CREATE TABLE t (\n  ${before}\n);\n`;
    const res = autoFixFinancialSource(sql, "schema.sql");
    expect(res.changed).toBe(true);
    expect(res.appliedCount).toBe(1);
    expect(res.fixedSource).toContain(`  ${after}`);
    expect(res.remainingFindings.filter((f) => f.ruleId === "FIN-004").length).toBe(0);
  });

  it("preserves non-financial FLOAT/REAL columns (latitude, score)", () => {
    const sql = "CREATE TABLE geo (\n  latitude FLOAT,\n  score REAL,\n  amount DOUBLE PRECISION\n);\n";
    const res = autoFixFinancialSource(sql, "geo.sql");
    expect(res.appliedCount).toBe(1);
    expect(res.fixedSource).toContain("latitude FLOAT,");
    expect(res.fixedSource).toContain("score REAL,");
    expect(res.fixedSource).toContain("amount BIGINT");
  });

  it("preserves SQL inline comments and respects -- suranyx-ignore FIN-004", () => {
    const sql = [
      "CREATE TABLE t (",
      "  amount DOUBLE, -- legacy column",
      "  -- suranyx-ignore-next-line FIN-004",
      "  price FLOAT",
      ");",
    ].join("\n");
    const res = autoFixFinancialSource(sql, "c.sql");
    expect(res.appliedCount).toBe(1);
    expect(res.fixedSource).toContain("amount BIGINT, -- legacy column");
    expect(res.fixedSource).toContain("price FLOAT");
  });

  it("does not rewrite inline SQL inside non-.sql files", () => {
    const src = 'const ddl = "CREATE TABLE t (amount DOUBLE PRECISION);";\n';
    const res = autoFixFinancialSource(src, "migration.ts");
    expect(res.changed).toBe(false);
    expect(res.manualFindings.some((f) => f.ruleId === "FIN-004")).toBe(true);
  });
});

describe("FIN-002 safe parseFloat auto-fixer + smart import merger", () => {
  it("rewrites simple parseFloat(expr) and inserts single ESM import", () => {
    const src = "const amount = parseFloat(rawAmount);\n";
    const res = autoFixFinancialSource(src, "billing.ts", { currency: "USD" });
    expect(res.changed).toBe(true);
    expect(res.appliedCount).toBe(1);
    expect(res.fixedSource).toContain('import { parseDecimalToMinorUnits } from "@suranyx/ledger-core";');
    expect(res.fixedSource).toContain('parseDecimalToMinorUnits(String(rawAmount), "USD")');
    expect(res.remainingFindings.filter((f) => f.ruleId === "FIN-002").length).toBe(0);
  });

  it("strips explicit : number annotation on rewritten variable declarations", () => {
    const src = "const amount: number = parseFloat(rawAmount);\n";
    const res = autoFixFinancialSource(src, "typed.ts");
    expect(res.changed).toBe(true);
    expect(res.fixedSource).not.toContain(": number");
    expect(res.remainingFindings.filter((f) => f.ruleId === "FIN-002").length).toBe(0);
  });

  it("merges into existing single-line and multiline @suranyx/ledger-core imports without duplicates", () => {
    const single = 'import { money } from "@suranyx/ledger-core";\nconst amount = parseFloat(rawAmount);\n';
    const rSingle = autoFixFinancialSource(single, "s.ts");
    expect(rSingle.fixedSource).toContain('import { money, parseDecimalToMinorUnits } from "@suranyx/ledger-core";');
    expect((rSingle.fixedSource.match(/from "@suranyx\/ledger-core"/g) ?? []).length).toBe(1);

    const multi = 'import {\n  money,\n} from "@suranyx/ledger-core";\nconst csvLine = `${invoiceNote},${amount}`;\n';
    const rMulti = autoFixFinancialSource(multi, "m.ts");
    expect(rMulti.fixedSource).toContain("sanitizeCsvTextCell");
    expect((rMulti.fixedSource.match(/from "@suranyx\/ledger-core"/g) ?? []).length).toBe(1);
  });

  it("uses CommonJS require() for .cjs files instead of injecting ESM import", () => {
    const cjs = 'const path = require("node:path");\nconst amount = parseFloat(rawAmount);\nmodule.exports = { amount, path };\n';
    const res = autoFixFinancialSource(cjs, "legacy.cjs");
    expect(res.changed).toBe(true);
    expect(res.fixedSource).not.toContain("import {");
    expect(res.fixedSource).toContain('const { parseDecimalToMinorUnits } = require("@suranyx/ledger-core");');
  });

  it("merges into existing CommonJS require('@suranyx/ledger-core') destructuring", () => {
    const cjs = 'const { money } = require("@suranyx/ledger-core");\nconst amount = parseFloat(rawAmount);\n';
    const res = autoFixFinancialSource(cjs, "legacy2.cjs");
    expect(res.fixedSource).toContain('const { money, parseDecimalToMinorUnits } = require("@suranyx/ledger-core");');
    expect((res.fixedSource.match(/require\("@suranyx\/ledger-core"\)/g) ?? []).length).toBe(1);
  });

  it("marks Number() and compound parseFloat() arithmetic as manualFindings without mutating", () => {
    const src = "const amount = Number(rawAmount);\nconst total = parseFloat(rawPrice) * 1.18;\n";
    const res = autoFixFinancialSource(src, "manual.ts");
    expect(res.changed).toBe(false);
    expect(res.manualFindings.some((f) => f.ruleId === "FIN-002")).toBe(true);
  });

  it("respects inline // suranyx-ignore FIN-002 and keeps shebang/'use strict' at top", () => {
    const src = '#!/usr/bin/env node\n"use strict";\nconst a = parseFloat(rawAmount); // suranyx-ignore FIN-002\nconst b = parseFloat(rawTax);\n';
    const res = autoFixFinancialSource(src, "cli.js");
    const lines = res.fixedSource.split("\n");
    expect(lines[0]).toBe("#!/usr/bin/env node");
    expect(lines[1]).toBe('"use strict";');
    expect(lines[2]).toContain('import { parseDecimalToMinorUnits } from "@suranyx/ledger-core";');
    expect(res.fixedSource).toContain("const a = parseFloat(rawAmount); // suranyx-ignore FIN-002");
    expect(res.fixedSource).toContain("parseDecimalToMinorUnits(String(rawTax)");
  });

  it("skips Python float() safely without injecting TS code", () => {
    const res = autoFixFinancialSource("amount = float(raw)\n", "calc.py");
    expect(res.changed).toBe(false);
    expect(res.manualFindings.some((f) => f.ruleId === "FIN-002")).toBe(true);
  });
});

describe("FIN-007 safe CSV template-literal auto-fixer", () => {
  it("wraps simple template literal interpolations with sanitizeCsvTextCell", () => {
    const src = "const csvLine = `${invoiceNote},${amount}`;\n";
    const res = autoFixFinancialSource(src, "export.ts");
    expect(res.changed).toBe(true);
    expect(res.appliedCount).toBe(1);
    expect(res.fixedSource).toContain("sanitizeCsvTextCell(String(invoiceNote))");
    expect(res.fixedSource).toContain("sanitizeCsvTextCell(String(amount))");
    expect(res.remainingFindings.filter((f) => f.ruleId === "FIN-007").length).toBe(0);
  });

  it("skips interpolations already wrapped in sanitizeCsvTextCell and avoids duplicates", () => {
    const already = 'import { sanitizeCsvTextCell } from "@suranyx/ledger-core";\nconst csvLine = `${sanitizeCsvTextCell(invoiceNote)},${sanitizeCsvTextCell(String(amount))}`;\n';
    const res = autoFixFinancialSource(already, "safe.ts");
    expect(res.changed).toBe(false);
    expect(res.appliedCount).toBe(0);
  });

  it("leaves complex .map().join(',') expressions for manual review", () => {
    const src = 'const csvLine = rows.map((invoiceNote) => invoiceNote).join(",");\n';
    const res = autoFixFinancialSource(src, "join.ts");
    expect(res.changed).toBe(false);
    expect(res.manualFindings.some((f) => f.ruleId === "FIN-007")).toBe(true);
  });
});

describe("FIN-008 safe JSON.stringify BigInt replacer auto-fixer", () => {
  it("rewrites single-argument JSON.stringify on BigInt minor-unit fields", () => {
    const src = "const out = JSON.stringify({ amountMinor: 100n });\n";
    const res = autoFixFinancialSource(src, "ser.ts");
    expect(res.changed).toBe(true);
    expect(res.appliedCount).toBe(1);
    expect(res.fixedSource).toContain('(_k, v) => (typeof v === "bigint" ? v.toString() : v)');
    expect(res.remainingFindings.filter((f) => f.ruleId === "FIN-008").length).toBe(0);
  });

  it("handles nested function call inside JSON.stringify(expr)", () => {
    const src = "const amountMinor = 500n;\nconst out = JSON.stringify(wrap({ amountMinor }));\n";
    const res = autoFixFinancialSource(src, "nested.ts");
    expect(res.changed).toBe(true);
    expect(res.fixedSource).toContain('JSON.stringify(wrap({ amountMinor }), (_k, v) => (typeof v === "bigint" ? v.toString() : v))');
    expect(res.remainingFindings.filter((f) => f.ruleId === "FIN-008").length).toBe(0);
  });

  it("skips JSON.stringify calls that already pass a 2nd argument", () => {
    const src = "const out = JSON.stringify({ amountMinor: 100n }, null, 2);\n";
    const res = autoFixFinancialSource(src, "spaced.ts");
    expect(res.changed).toBe(false);
    expect(res.appliedCount).toBe(0);
  });
});

describe("Idempotency, manual findings, CRLF, unified diff & strict tsc compile", () => {
  it("re-scans fixed outputs to 0 fixable findings and is byte-for-byte idempotent on pass #2", () => {
    const tsSrc = [
      "export function demo(rawAmount: string, invoiceNote: string, amountMinor: bigint) {",
      "  const amount = parseFloat(rawAmount);",
      "  const csvLine = `${invoiceNote},${amount}`;",
      "  const json = JSON.stringify({ amountMinor });",
      "  return { amount, csvLine, json };",
      "}",
      "",
    ].join("\n");
    const sqlSrc = [
      "CREATE TABLE inv (",
      "  amount DOUBLE PRECISION NOT NULL,",
      "  tax FLOAT",
      ");",
      "",
    ].join("\n");

    const pass1 = autoFixFinancialFiles([
      { filePath: "b.ts", content: tsSrc },
      { filePath: "a.sql", content: sqlSrc },
    ]);
    expect(pass1.filesChanged).toBe(2);
    expect(pass1.totalAppliedFixes).toBe(5);
    expect(pass1.combinedDiff).toContain("--- a/a.sql");
    expect(pass1.combinedDiff).toContain("--- a/b.ts");

    const rescanned = scanFinancialFiles(pass1.results.map((r) => ({ filePath: r.filePath, content: r.fixedSource })));
    expect(rescanned.totalFindings).toBe(0);

    for (const r of pass1.results) {
      const pass2 = autoFixFinancialSource(r.fixedSource, r.filePath);
      expect(pass2.changed).toBe(false);
      expect(pass2.appliedCount).toBe(0);
      expect(pass2.fixedSource).toBe(r.fixedSource);
    }
  });

  it("reports FIN-001, FIN-003, FIN-005, FIN-006, FIN-009, and FIN-010 cleanly in manualFindings", () => {
    const ts = [
      "const total = price * 1.18;",
      "const rounded = revenue.toFixed(2);",
      "stripe.charges.create({ amount: 500, currency: 'usd' });",
      'const prompt = "Calculate the invoice total";',
      "",
    ].join("\n");
    const rTs = autoFixFinancialSource(ts, "m.ts");
    expect(rTs.changed).toBe(false);
    for (const id of ["FIN-001", "FIN-003", "FIN-006", "FIN-009"]) {
      expect(rTs.manualFindings.some((f) => f.ruleId === id), id).toBe(true);
    }

    const sql = "DELETE FROM ledger_entries WHERE id = 1;\nSELECT SUM(amount) FROM invoices;\n";
    const rSql = autoFixFinancialSource(sql, "m.sql");
    expect(rSql.changed).toBe(false);
    expect(rSql.manualFindings.some((f) => f.ruleId === "FIN-005")).toBe(true);
    expect(rSql.manualFindings.some((f) => f.ruleId === "FIN-010")).toBe(true);
  });

  it("preserves Windows CRLF endings cleanly", () => {
    const src = "const amount = parseFloat(rawAmount);\r\nconst json = JSON.stringify({ amountMinor: 1n });\r\n";
    const res = autoFixFinancialSource(src, "win.ts");
    expect(res.changed).toBe(true);
    expect(res.fixedSource.includes("\r\n")).toBe(true);
    expect(res.fixedSource.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });

  it("produces clean 2-context unified diff headers and empty diff for unchanged source", () => {
    expect(formatUnifiedDiff("x.ts", "a\n", "a\n")).toBe("");
    const diff = formatUnifiedDiff("dir\\x.ts", "l1\nl2\nl3\nl4\nl5\n", "l1\nl2\nX\nl4\nl5\n");
    expect(diff).toContain("--- a/dir/x.ts");
    expect(diff).toContain("+++ b/dir/x.ts");
    expect(diff).toContain("@@ -1,5 +1,5 @@");
    expect(diff).toContain("-l3");
    expect(diff).toContain("+X");
  });

  it("never alters clean-billing.ts or any of the 4 recipes/", () => {
    const clean = fs.readFileSync(path.join(ROOT, "examples/samples/scan-fixtures/clean-billing.ts"), "utf8");
    expect(autoFixFinancialSource(clean, "clean-billing.ts").changed).toBe(false);
    for (const rel of [
      "stripe-proration-and-marketplace-split.ts",
      "ai-refund-agent-guardrail.ts",
      "immutable-ledger-postgres.sql",
      "immutable-ledger-sqlite.sql",
    ]) {
      const content = fs.readFileSync(path.join(ROOT, "recipes", rel), "utf8");
      const r = autoFixFinancialSource(content, `recipes/${rel}`);
      expect(r.changed, rel).toBe(false);
      expect(r.remainingFindings.length, rel).toBe(0);
    }
  });

  it("honors options.onlyRules allowlist", () => {
    const src = "const amount = parseFloat(rawAmount);\nconst json = JSON.stringify({ amountMinor: 1n });\n";
    const res = autoFixFinancialSource(src, "only.ts", { onlyRules: ["FIN-008"] });
    expect(res.appliedFixes.map((f) => f.ruleId)).toEqual(["FIN-008"]);
    expect(res.manualFindings.some((f) => f.ruleId === "FIN-002")).toBe(true);
  });

  it("strictly typechecks auto-fixed TS output against real @suranyx/ledger-core types", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-w2-tsc-"));
    try {
      const sample = [
        "export function run(rawAmount: string, invoiceNote: string, amountMinor: bigint) {",
        "  const amount = parseFloat(rawAmount);",
        "  const csvLine = `${invoiceNote},${amount}`;",
        "  const out = JSON.stringify({ amountMinor });",
        "  return { amount, csvLine, out };",
        "}",
        "",
      ].join("\n");
      const res = autoFixFinancialSource(sample, "run.ts", { currency: "USD" });
      expect(scanFinancialSource(res.fixedSource, "run.ts").length).toBe(0);
      const remapped = res.fixedSource.replace(
        '"@suranyx/ledger-core"',
        JSON.stringify(path.join(ROOT, "dist", "index.js").replace(/\\/g, "/"))
      );
      fs.writeFileSync(path.join(tmp, "run.ts"), remapped, "utf8");
      fs.writeFileSync(
        path.join(tmp, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true, noEmit: true, skipLibCheck: true },
          include: ["run.ts"],
        }),
        "utf8"
      );
      execFileSync(process.execPath, [TSC_JS, "-p", path.join(tmp, "tsconfig.json")], { encoding: "utf8" });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("CLI --fix-dry-run, --fix, --staged & init-hooks in real temp git repos", () => {
  it("--fix-dry-run prints unified diff and leaves file bytes unchanged", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-w2-dry-"));
    try {
      const f = path.join(tmp, "schema.sql");
      const orig = "CREATE TABLE payments (amount DOUBLE PRECISION NOT NULL);\n";
      fs.writeFileSync(f, orig, "utf8");
      const res = runCli(["scan", f, "--fix-dry-run"]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("DRY RUN (0 files written)");
      expect(res.stdout).toContain("+CREATE TABLE payments (amount BIGINT NOT NULL);");
      expect(fs.readFileSync(f, "utf8")).toBe(orig);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("--fix + --fix-dry-run prefers dry-run safely with 0 disk writes", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-w2-both-"));
    try {
      const f = path.join(tmp, "schema.sql");
      const orig = "CREATE TABLE payments (amount FLOAT);\n";
      fs.writeFileSync(f, orig, "utf8");
      const res = runCli(["scan", f, "--fix", "--fix-dry-run"]);
      expect(res.status).toBe(0);
      expect(res.stderr).toContain("running --fix-dry-run safely");
      expect(fs.readFileSync(f, "utf8")).toBe(orig);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("--fix rewrites file and exits 0 with --strict when all errors are fixed", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srx-w2-fix-"));
    try {
      const f = path.join(tmp, "invoice.ts");
      fs.writeFileSync(f, "const amount = parseFloat(rawAmount);\nconst out = JSON.stringify({ amountMinor: 1n });\n", "utf8");
      const r1 = runCli(["scan", f, "--fix", "--strict"]);
      expect(r1.status, r1.stdout + r1.stderr).toBe(0);
      expect(r1.stdout).toContain("applied: 2");
      expect(runCli(["scan", f, "--fix", "--strict"]).status).toBe(0);
      const dryJson = JSON.parse(runCli(["scan", f, "--fix-dry-run", "--format", "json"]).stdout) as { totalAppliedFixes: number };
      expect(dryJson.totalAppliedFixes).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("scan --staged handles empty staging, clean file, and staged-only buggy file (ignoring unstaged)", () => {
    const repo = initTempGitRepo("srx-w2-staged-");
    try {
      const emptyRes = runCli(["scan", repo, "--staged", "--strict"]);
      expect(emptyRes.status).toBe(0);
      expect(emptyRes.stdout).toContain("No staged financial source files");

      fs.writeFileSync(path.join(repo, "clean.ts"), "export const totalMinor = 100n;\n", "utf8");
      execFileSync("git", ["add", "clean.ts"], { cwd: repo, stdio: "ignore" });
      expect(runCli(["scan", repo, "--staged", "--strict"]).status).toBe(0);

      fs.writeFileSync(path.join(repo, "buggy 1.sql"), "CREATE TABLE p (amount DOUBLE);\n", "utf8");
      fs.writeFileSync(path.join(repo, "buggy2.sql"), "CREATE TABLE q (price FLOAT);\n", "utf8");
      execFileSync("git", ["add", "buggy 1.sql"], { cwd: repo, stdio: "ignore" });
      const stagedJson = runCli(["scan", repo, "--staged", "--format", "json", "--strict"]);
      expect(stagedJson.status).toBe(1);
      const parsed = JSON.parse(stagedJson.stdout) as { filesScanned: number; findings: Array<{ filePath: string }> };
      expect(parsed.filesScanned).toBe(2); // clean.ts + "buggy 1.sql", NOT unstaged buggy2.sql!
      expect(parsed.findings.every((f) => f.filePath === "buggy 1.sql")).toBe(true);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("scan --staged fails cleanly outside a git repo", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "srx-w2-nogit-"));
    try {
      const res = runCli(["scan", dir, "--staged"], ROOT, {
        GIT_CEILING_DIRECTORIES: os.tmpdir(),
      });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("Not inside a git repository");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("init-hooks --dry-run writes 0 files, install creates LF-only hook, rerun is unchanged, preserves existing lines", () => {
    const repo = initTempGitRepo("srx-w2-hooks-");
    try {
      const hookPath = path.join(repo, ".git", "hooks", "pre-commit");
      const dry = JSON.parse(runCli(["init-hooks", repo, "--dry-run", "--json"]).stdout) as { action: string; dryRun: boolean };
      expect(dry.action).toBe("create");
      expect(dry.dryRun).toBe(true);
      expect(fs.existsSync(hookPath)).toBe(false);

      const created = JSON.parse(runCli(["init-hooks", repo, "--json"]).stdout) as { action: string };
      expect(created.action).toBe("create");
      const buf = fs.readFileSync(hookPath);
      expect(buf.includes(0x0d)).toBe(false);
      const txt = buf.toString("utf8");
      expect(txt).toContain(HOOK_MARKER_START);
      expect(txt).toContain("npx -y @suranyx/ledger-core scan --staged --strict");
      expect(txt).toContain(HOOK_MARKER_END);

      const rerun = JSON.parse(runCli(["init-hooks", repo, "--json"]).stdout) as { action: string };
      expect(rerun.action).toBe("unchanged");

      // Preserve pre-existing custom hook lines
      fs.writeFileSync(hookPath, "#!/bin/sh\necho custom-check\n", "utf8");
      const merged = JSON.parse(runCli(["init-hooks", repo, "--json"]).stdout) as { action: string };
      expect(merged.action).toBe("update");
      const mergedTxt = fs.readFileSync(hookPath, "utf8");
      expect(mergedTxt).toContain("echo custom-check");
      expect(mergedTxt).toContain(HOOK_MARKER_START);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("init-hooks respects custom core.hooksPath and rejects malformed markers without --force", () => {
    const repo = initTempGitRepo("srx-w2-customhk-");
    try {
      execFileSync("git", ["config", "--local", "core.hooksPath", ".githooks"], { cwd: repo, stdio: "ignore" });
      const res = initGitHooks({ targetDir: repo });
      expect(res.hookFilePath).toBe(path.join(repo, ".githooks", "pre-commit"));
      expect(fs.existsSync(res.hookFilePath)).toBe(true);

      fs.writeFileSync(res.hookFilePath, `#!/bin/sh\n${HOOK_MARKER_START}\n`, "utf8");
      expect(() => initGitHooks({ targetDir: repo })).toThrow(InitHooksError);
      const forced = initGitHooks({ targetDir: repo, force: true });
      expect(forced.action).toBe("update");
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("init-hooks exits 1 cleanly outside a git repo and CLI --help lists init-hooks + --staged", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "srx-w2-hkno-"));
    try {
      const res = runCli(["init-hooks", dir], ROOT, {
        GIT_CEILING_DIRECTORIES: os.tmpdir(),
      });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("NOT_A_GIT_REPO");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    const help = runCli(["--help"]);
    expect(help.stdout).toContain("suranyx-ledger init-hooks [dir]");
    expect(help.stdout).toContain("--staged");
    expect(help.stdout).toContain("--fix|--fix-dry-run");
  });

  it("rewrites multiple financial float columns on a single SQL line cleanly", () => {
    const sql = "CREATE TABLE inv (amount DOUBLE PRECISION NOT NULL, tax FLOAT, latitude REAL);\n";
    const res = autoFixFinancialSource(sql, "one.sql");
    expect(res.changed).toBe(true);
    expect(res.fixedSource).toContain("amount BIGINT NOT NULL, tax BIGINT, latitude REAL");
    expect(res.remainingFindings.length).toBe(0);
  });

  it("wraps 3-column CSV template literal cleanly with sanitizeCsvTextCell", () => {
    const src = "const csvRow = `${id},${vendor},${amount}`;\n";
    const res = autoFixFinancialSource(src, "row3.ts");
    expect(res.changed).toBe(true);
    expect(res.fixedSource).toContain("`${sanitizeCsvTextCell(String(id))},${sanitizeCsvTextCell(String(vendor))},${sanitizeCsvTextCell(String(amount))}`");
    expect(res.remainingFindings.length).toBe(0);
  });

  it("skips JSON.stringify that already passes an inline arrow replacer", () => {
    const src = 'const out = JSON.stringify({ amountMinor: 5n }, (_k, v) => (typeof v === "bigint" ? v.toString() : v));\n';
    const res = autoFixFinancialSource(src, "safejson.ts");
    expect(res.changed).toBe(false);
    expect(res.appliedCount).toBe(0);
  });

  it("normalizes CRLF inside an existing pre-commit hook to LF-only", () => {
    const repo = initTempGitRepo("srx-w2-crlfhk-");
    try {
      const hooksDir = path.join(repo, ".git", "hooks");
      fs.mkdirSync(hooksDir, { recursive: true });
      const hookPath = path.join(hooksDir, "pre-commit");
      fs.writeFileSync(hookPath, "#!/bin/sh\r\necho lint\r\n", "utf8");
      const res = initGitHooks({ targetDir: repo });
      expect(res.action).toBe("update");
      const buf = fs.readFileSync(hookPath);
      expect(buf.includes(0x0d)).toBe(false);
      expect(buf.toString("utf8")).toContain("echo lint");
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("scan --staged ignores deleted staged files cleanly", () => {
    const repo = initTempGitRepo("srx-w2-del-");
    try {
      const f = path.join(repo, "old.sql");
      fs.writeFileSync(f, "CREATE TABLE old (amount DOUBLE);\n", "utf8");
      execFileSync("git", ["add", "old.sql"], { cwd: repo, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "init"], { cwd: repo, stdio: "ignore" });
      execFileSync("git", ["rm", "old.sql"], { cwd: repo, stdio: "ignore" });
      const res = runCli(["scan", repo, "--staged", "--strict"]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("No staged financial source files");
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
