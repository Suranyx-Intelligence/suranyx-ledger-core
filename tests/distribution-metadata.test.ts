import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readText(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function parseFrontmatter(md: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(md);
  if (!m?.[1]) return {};
  const out: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    out[key] = val;
  }
  return out;
}

const SKILL_SLUGS = [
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

describe("Multi-registry distribution metadata & maintainer standards", () => {
  const pkg = JSON.parse(readText("package.json")) as {
    name: string;
    mcpName: string;
    version: string;
    files: string[];
    dependencies: Record<string, string>;
  };
  const serverJson = JSON.parse(readText("server.json")) as {
    $schema: string;
    name: string;
    title: string;
    description: string;
    version: string;
    websiteUrl: string;
    repository: { url: string; source: string };
    packages: Array<{
      registryType: string;
      registryBaseUrl: string;
      identifier: string;
      version: string;
      runtimeHint: string;
      transport: { type: string };
      packageArguments: Array<{ type: string; value: string }>;
    }>;
  };
  const glamaJson = JSON.parse(readText("glama.json")) as {
    $schema: string;
    maintainers: string[];
  };

  it("aligns package.json mcpName and version strictly with server.json", () => {
    expect(pkg.mcpName).toBe("io.github.Suranyx-Intelligence/suranyx-ledger-core");
    expect(serverJson.name).toBe(pkg.mcpName);
    expect(serverJson.version).toBe(pkg.version);
    expect(serverJson.packages[0]?.version).toBe(pkg.version);
    expect(serverJson.packages[0]?.identifier).toBe(pkg.name);
  });

  it("enforces zero runtime dependencies and strict npm files whitelist", () => {
    expect(pkg.dependencies).toEqual({});
    expect(pkg.files).toContain("server.json");
    expect(pkg.files).toContain("skills");
    for (const excluded of [".github", "assets", "docs", "examples"]) {
      expect(pkg.files).not.toContain(excluded);
    }
  });

  it("validates server.json Official MCP Registry schema fields & description length <= 100", () => {
    expect(serverJson.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    expect(serverJson.description.length).toBeGreaterThan(10);
    expect(serverJson.description.length).toBeLessThanOrEqual(100);
    expect(serverJson.repository.source).toBe("github");
    expect(serverJson.repository.url).toBe("https://github.com/Suranyx-Intelligence/suranyx-ledger-core");
    const first = serverJson.packages[0]!;
    expect(first.registryType).toBe("npm");
    expect(first.registryBaseUrl).toBe("https://registry.npmjs.org");
    expect(first.transport.type).toBe("stdio");
    expect(first.runtimeHint).toBe("npx");
    expect(first.packageArguments[0]).toEqual({ type: "positional", value: "mcp" });
  });

  it("validates glama.json with non-personal org maintainer ['Suranyx']", () => {
    expect(glamaJson.$schema).toBe("https://glama.ai/mcp/schemas/server.json");
    expect(glamaJson.maintainers).toEqual(["Suranyx"]);
  });

  it.each(SKILL_SLUGS)("validates skills/%s/SKILL.md spec compliance, LF-only, and zero leaks", (slug) => {
    const abs = path.join(ROOT, "skills", slug, "SKILL.md");
    expect(fs.existsSync(abs)).toBe(true);
    const buf = fs.readFileSync(abs);
    expect(buf.includes(0x0d), `${slug} contains CR byte`).toBe(false);
    const text = buf.toString("utf8");
    const fm = parseFrontmatter(text);
    expect(fm.name).toBe(slug);
    expect(fm.license).toBe("MIT");
    expect((fm.description ?? "").length).toBeGreaterThan(20);
    expect(text).not.toMatch(/@[g]mail\.com/i);
    expect(text).not.toMatch(/[A-Za-z]:[\\/][U]sers[\\/]/i);
    expect(text).not.toMatch(/\bprivate\s+beta\b|\bearly\s+beta\b|\bfree\s+beta\b/i);
  });

  it("exposes npx skills add and npx skills sync in README.md", () => {
    const readme = readText("README.md");
    expect(readme).toContain("npx skills add Suranyx-Intelligence/suranyx-ledger-core");
    expect(readme).toContain("npx skills sync");
    expect(readme).toContain("ROADMAP.md");
    expect(readme).toContain("SECURITY.md");
    expect(readme).toContain("CODE_OF_CONDUCT.md");
  });

  it.each([
    "SECURITY.md",
    "CODE_OF_CONDUCT.md",
    "ROADMAP.md",
    ".github/dependabot.yml",
    ".github/PULL_REQUEST_TEMPLATE.md",
    ".github/ISSUE_TEMPLATE/bug_report.yml",
    ".github/ISSUE_TEMPLATE/bank_adapter_request.yml",
    ".github/ISSUE_TEMPLATE/tax_jurisdiction_request.yml",
    ".github/ISSUE_TEMPLATE/config.yml",
  ])("ensures maintainer artifact %s exists and is non-empty", (rel) => {
    const text = readText(rel).trim();
    expect(text.length).toBeGreaterThan(40);
  });

  it("documents security@suranyx.com 48h SLA in SECURITY.md and engineering@suranyx.com in CODE_OF_CONDUCT.md", () => {
    const sec = readText("SECURITY.md");
    expect(sec).toContain("security@suranyx.com");
    expect(sec).toContain("48 hours");
    expect(sec).toContain("0.3.x");
    const coc = readText("CODE_OF_CONDUCT.md");
    expect(coc).toContain("Contributor Covenant v2.1");
    expect(coc).toContain("engineering@suranyx.com");
  });

  it("keeps strictly the 4 structured YAML/config files in .github/ISSUE_TEMPLATE/", () => {
    const entries = fs.readdirSync(path.join(ROOT, ".github", "ISSUE_TEMPLATE")).sort();
    expect(entries).toEqual([
      "bank_adapter_request.yml",
      "bug_report.yml",
      "config.yml",
      "tax_jurisdiction_request.yml",
    ]);
  });

  it("keeps config.yml disabling blank issues and linking Playground + SECURITY.md", () => {
    const cfg = readText(".github/ISSUE_TEMPLATE/config.yml");
    expect(cfg).toContain("blank_issues_enabled: false");
    expect(cfg).toContain("https://suranyx-intelligence.github.io/suranyx-ledger-core/");
    expect(cfg).toContain("SECURITY.md");
  });

  it("configures dependabot.yml weekly npm and github-actions schedules", () => {
    const dep = readText(".github/dependabot.yml");
    expect(dep).toContain('package-ecosystem: "npm"');
    expect(dep).toContain('package-ecosystem: "github-actions"');
    expect(dep).toContain('interval: "weekly"');
  });

  it("documents clean v0.1.0 -> v0.2.0 -> v0.3.0 milestones in ROADMAP.md", () => {
    const rm = readText("ROADMAP.md");
    expect(rm).toContain("v0.1.0");
    expect(rm).toContain("v0.2.0");
    expect(rm).toContain("v0.3.0");
    expect(rm).toContain("good first issue");
  });
});
