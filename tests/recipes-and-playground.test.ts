import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scanFinancialFiles } from "../src/scan/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readText(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

const EXPECTED_RECIPES = [
  "stripe-proration-and-marketplace-split.ts",
  "ai-refund-agent-guardrail.ts",
  "saas-runway-and-qbo-xero-export.ts",
  "immutable-ledger-postgres.sql",
  "immutable-ledger-sqlite.sql",
] as const;

const ALL_SUBPATHS = [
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
] as const;

const ALL_SKILLS = [
  "zero-float-financial-math",
  "double-entry-ledger-architecture",
  "ai-agent-financial-guardrails",
  "financial-csv-dde-security",
  "stripe-billing-and-idempotency",
  "multi-currency-fx-and-treasury",
  "global-tax-vat-and-gst-engine",
  "immutable-financial-sql-schema",
  "financial-code-review-and-ci-gates",
  "payment-reconciliation-and-ofx-parsing",
] as const;

describe("Production starter recipes (recipes/) dogfood gate", () => {
  it("passes scanFinancialFiles() with strictly 0 findings across every .ts and .sql recipe", () => {
    const inputs = EXPECTED_RECIPES.map((name) => ({
      filePath: `recipes/${name}`,
      content: readText(`recipes/${name}`),
    }));
    const report = scanFinancialFiles(inputs);
    expect(report.filesScanned).toBe(5);
    expect(report.totalFindings, JSON.stringify(report.findings, null, 2)).toBe(0);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.passedStrict).toBe(true);
  });

  it.each(EXPECTED_RECIPES)("ensures recipes/%s exists, is LF-only, and leak-free", (name) => {
    const buf = fs.readFileSync(path.join(ROOT, "recipes", name));
    expect(buf.includes(0x0d), `${name} contains CR byte`).toBe(false);
    const text = buf.toString("utf8");
    expect(text.length).toBeGreaterThan(200);
    expect(text).not.toMatch(/@[g]mail\.com/i);
    expect(text).not.toMatch(/[A-Za-z]:[\\/][U]sers[\\/]/i);
    expect(text).not.toMatch(/\bprivate\s+beta\b|\bearly\s+beta\b|\bfree\s+beta\b/i);
  });

  it("documents all 5 recipes in recipes/README.md", () => {
    const md = readText("recipes/README.md");
    for (const name of EXPECTED_RECIPES) {
      expect(md).toContain(name);
    }
    expect(md).toContain("scan recipes --strict");
  });

  it("enforces immutable triggers and currency-grouped trial balance views in both SQL schemas", () => {
    const stripSqlComments = (sql: string) => sql.replace(/--.*$/gm, "");
    const pg = readText("recipes/immutable-ledger-postgres.sql");
    expect(pg).toContain("BIGINT NOT NULL CHECK (amount_minor > 0)");
    expect(pg).toContain("BEFORE UPDATE OR DELETE ON journal_entries");
    expect(pg).toContain("GROUP BY jl.tenant_id, jl.currency, jl.account_code");
    expect(stripSqlComments(pg)).not.toMatch(/\b(?:FLOAT|DOUBLE\s+PRECISION|REAL)\b/i);

    const sq = readText("recipes/immutable-ledger-sqlite.sql");
    expect(sq).toContain("PRAGMA journal_mode = WAL;");
    expect(sq).toContain("RAISE(ABORT");
    expect(sq).toContain("GROUP BY tenant_id, currency, account_code");
    expect(stripSqlComments(sq)).not.toMatch(/\b(?:FLOAT|DOUBLE|REAL)\b/i);
  });

  it("wires unique tenant+idempotency_key and hash-chain columns in both SQL schemas", () => {
    for (const rel of ["recipes/immutable-ledger-postgres.sql", "recipes/immutable-ledger-sqlite.sql"]) {
      const sql = readText(rel);
      expect(sql).toContain("UNIQUE (tenant_id, idempotency_key)");
      expect(sql).toContain("prev_hash");
      expect(sql).toContain("entry_hash");
    }
  });
});

describe("Reproducible benchmarks & lean npm files lock", () => {
  const pkg = JSON.parse(readText("package.json")) as {
    version: string;
    dependencies: Record<string, string>;
    files: string[];
    scripts: Record<string, string>;
    exports: Record<string, unknown>;
  };

  it("keeps version at 0.3.2, zero runtime deps, and bench:all script wired", () => {
    expect(pkg.version).toBe("0.3.2");
    expect(pkg.dependencies).toEqual({});
    expect(pkg.scripts["bench:all"]).toBe("node scripts/run-benchmarks.mjs");
    expect(Object.keys(pkg.exports)).toEqual([...ALL_SUBPATHS]);
  });

  it("excludes recipes, BENCHMARKS.md, docs, assets, action.yml, .github, and examples from npm files", () => {
    expect(pkg.files).toEqual(["dist", "README.md", "LICENSE", "CHANGELOG.md", "server.json", "skills"]);
    for (const excluded of ["recipes", "BENCHMARKS.md", "docs", "assets", "action.yml", ".github", "examples"]) {
      expect(pkg.files).not.toContain(excluded);
    }
  });

  it("ships BENCHMARKS.md and scripts/run-benchmarks.mjs with real measured sections and zero leaks", () => {
    const md = readText("BENCHMARKS.md");
    expect(md).toContain("npm run bench:all");
    expect(md).toContain("Float vs `BigInt` Conservation");
    expect(md).toContain("SHA-256 Ledger & Statements");
    expect(md).toContain("Statement Auditor (`check`)");
    expect(md).toContain("Code Bug Scanner (`scan`)");
    expect(md).toContain("Metrics, QBO/Xero & HTML Certs");
    expect(md).toContain("O(N)` 3-Way Reconciler");
    expect(md).toContain("38016.00");
    expect(md).toContain("3.4800000002");
    expect(md).not.toMatch(/@[g]mail\.com/i);
    expect(md).not.toMatch(/[A-Za-z]:[\\/][U]sers[\\/]/i);

    const runner = readText("scripts/run-benchmarks.mjs");
    expect(runner).toContain("HashChainedLedger");
    expect(runner).toContain("auditFinancialFileContent");
    expect(runner).toContain("scanFinancialFiles");
    expect(runner).toContain("calculateCashRunway");
    expect(runner).toContain("exportLedgerToQuickBooksIif");
  });
});

describe("Upgraded 6-tab zero-backend browser studio (docs/playground/index.html)", () => {
  const html = readText("docs/playground/index.html");

  it("ships inline SVG favicon, zero external CDN/script/font assets, and zero browser persistence", () => {
    expect(html).toContain('href="data:image/svg+xml,');
    expect(html).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)=["']https?:\/\//i);
    expect(html).not.toMatch(/url\(\s*["']?https?:\/\//i);
    expect(html).not.toMatch(/\blocalStorage\b|\bsessionStorage\b|\bdocument\.cookie\b/);
    expect(html).toContain("function escapeHtml(");
  });

  it("includes all 6 interactive tabs, 4 global tax regions, auto-fix preview, SaaS runway, and theme toggle", () => {
    for (const tab of ["float", "scanner", "guardrail", "dde", "tax", "metrics"]) {
      expect(html).toContain(`data-tab="${tab}"`);
      expect(html).toContain(`id="panel-${tab}"`);
    }
    for (const region of ["US", "UK", "EU_GLOBAL", "IN"]) {
      expect(html).toContain(`data-region="${region}"`);
      expect(html).toContain(`id="reg-${region}"`);
    }
    expect(html).toContain('id="alloc-amount"');
    expect(html).toContain('id="btn-scan-autofix"');
    expect(html).toContain('id="btn-pg-m-healthy"');
    expect(html).toContain('id="btn-pg-m-alive"');
    expect(html).toContain('id="btn-pg-m-critical"');
    expect(html).toContain('id="theme-toggle"');
    expect(html).toContain("12-Tool MCP · 10 Skills");
  });

  it("enforces mobile overflow hardening and zero personal/Beta leaks", () => {
    expect(html).toContain("box-sizing: border-box");
    expect(html).toContain("overflow-wrap: anywhere");
    expect(html).not.toMatch(/@[g]mail\.com/i);
    expect(html).not.toMatch(/[A-Za-z]:[\\/][U]sers[\\/]/i);
    expect(html).not.toMatch(/\bprivate\s+beta\b|\bearly\s+beta\b|\bfree\s+beta\b/i);
  });
});

describe("README.md & synced brand SVGs (assets/)", () => {
  const readme = readText("README.md");

  it("surfaces all 5 instant zero-install commands and comparison table above the fold", () => {
    expect(readme).toContain("npx -y @suranyx/ledger-core scan . --fix-dry-run");
    expect(readme).toContain("npx -y @suranyx/ledger-core init-hooks");
    expect(readme).toContain("npx -y @suranyx/ledger-core studio");
    expect(readme).toContain("npx -y @suranyx/ledger-core check --sample stripe-balance-usd --strict --report audit.html");
    expect(readme).toContain("npx -y @suranyx/ledger-core metrics --cash 500000 --burn 45000 --revenue 15000");
    expect(readme).toContain("npx -y @suranyx/ledger-core init-agent --with-skills --with-claude-hooks");
    expect(readme).toContain("npx skills add Suranyx-Intelligence/suranyx-ledger-core");
    expect(readme).toContain("Dinero.js");
    expect(readme).toContain("github/codeql-action/upload-sarif@v3");
    expect(readme).toContain("BENCHMARKS.md");
    expect(readme).toContain("recipes/README.md");
  });

  it("documents all 11 ESM subpaths and all 10 MIT Agent Skills", () => {
    for (const sub of ALL_SUBPATHS) {
      const label = sub === "." ? "`@suranyx/ledger-core`" : `\`@suranyx/ledger-core/${sub.slice(2)}\``;
      expect(readme).toContain(label);
    }
    for (const slug of ALL_SKILLS) {
      expect(readme).toContain(`\`${slug}\``);
    }
  });

  it.each(["assets/hero-banner.svg", "assets/social-preview.svg", "assets/terminal-demo.svg"])(
    "keeps %s synced to the 12-tool / 10-skill / Safe Auto-Fix / Studio stack",
    (rel) => {
      const svg = readText(rel);
      expect(svg).toContain("<svg");
      expect(svg).not.toMatch(/\b(?:7|8|9|10|11)-Tool MCP\b/i);
      expect(svg).not.toContain("4 Agent Skills");
      expect(svg).not.toContain("4 Skills");
      expect(svg).not.toContain("444 Tests");
      expect(svg).not.toMatch(/@[g]mail\.com/i);
      expect(svg).not.toMatch(/[A-Za-z]:[\\/][U]sers[\\/]/i);
    }
  );

  it("surfaces Dark/Light theme toggle and preset buttons for scanner and guardrail tabs", () => {
    const html = readText("docs/playground/index.html");
    expect(html).toContain('id="btn-scan-buggy"');
    expect(html).toContain('id="btn-scan-clean"');
    expect(html).toContain('id="btn-guard-verify"');
    expect(html).toContain('id="btn-guard-exact"');
    expect(html).toContain('id="btn-guard-cur"');
    expect(html).toContain('[data-theme="light"]');
  });

  it("references all 10 FIN-001..FIN-010 rule IDs inside the browser scanner", () => {
    const html = readText("docs/playground/index.html");
    for (let i = 1; i <= 10; i += 1) {
      const id = `FIN-${String(i).padStart(3, "0")}`;
      expect(html).toContain(id);
    }
  });

  it("keeps a concise open-core footer without stale Beta copy or outdated MCP tool counts in README.md", () => {
    const rm = readText("README.md");
    expect(rm).toContain("OPEN_CORE_POLICY.md");
    expect(rm).toContain("https://app.suranyx.com/demo");
    expect(rm).toContain("https://www.suranyx.com");
    expect(rm).not.toContain("check ./stripe-payouts.csv");
    expect(rm).not.toMatch(/\bprivate\s+beta\b|\bearly\s+beta\b|\bfree\s+beta\b/i);
    expect(rm).not.toMatch(/\b(?:7|8|9|10|11)-tool\b/i);
  });

  it("keeps README scan snippet, wordmark SVGs, and 6-tab Playground a11y landmarks aligned", () => {
    const rm = readText("README.md");
    expect(rm).toContain("scanFinancialFiles([{ filePath: \"billing.ts\"");
    expect(rm).not.toContain('scanFinancialSource("billing.ts"');

    for (const rel of ["assets/logo-wordmark-dark.svg", "assets/logo-wordmark-light.svg"]) {
      const svg = readText(rel);
      expect(svg).toContain("12-TOOL MCP");
      expect(svg).not.toMatch(/\b(?:7|8|9|10|11)-TOOL MCP\b/);
    }

    const html = readText("docs/playground/index.html");
    expect(html).toContain("<main>");
    expect(html).toContain("</main>");
    for (const tab of ["float", "scanner", "guardrail", "dde", "tax", "metrics"]) {
      expect(html).toContain(`aria-controls="panel-${tab}"`);
      expect(html).toContain(`aria-labelledby="tab-${tab}"`);
    }
    expect(html).toContain('<label for="tax-pct"');
    expect(html).toContain('aria-label="Tax percent"');
  });
});
