import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readText(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

describe("Open-Core Boundary Policy & Paid SaaS-Moat Firewall", () => {
  it.each(["OPEN_CORE_POLICY.md", "CONTRIBUTING.md", "ROADMAP.md", "README.md"])(
    "ensures %s exists, is non-empty, and uses strict LF-only line endings",
    (rel) => {
      const abs = path.join(ROOT, rel);
      expect(fs.existsSync(abs)).toBe(true);
      const buf = fs.readFileSync(abs);
      expect(buf.includes(0x0d), `${rel} contains CR byte`).toBe(false);
      expect(buf.toString("utf8").trim().length).toBeGreaterThan(200);
    }
  );

  it("cross-links OPEN_CORE_POLICY.md from CONTRIBUTING.md, ROADMAP.md, and README.md", () => {
    expect(readText("CONTRIBUTING.md")).toContain("OPEN_CORE_POLICY.md");
    expect(readText("ROADMAP.md")).toContain("OPEN_CORE_POLICY.md");
    expect(readText("ROADMAP.md")).toContain("Scope Guardrail");
    expect(readText("README.md")).toContain("OPEN_CORE_POLICY.md");
    expect(readText("README.md")).toContain("Open-Core Boundary Policy");
  });

  it("defines all 6 proprietary Suranyx.os exclusions and trademark notice in OPEN_CORE_POLICY.md", () => {
    const policy = readText("OPEN_CORE_POLICY.md");
    expect(policy).toContain("Multi-tenant persistence");
    expect(policy).toContain("User authentication");
    expect(policy).toContain("Account Aggregator");
    expect(policy).toContain("13-week cash-flow workspaces");
    expect(policy).toContain("GSTR-2B");
    expect(policy).toContain("SURA");
    expect(policy).toContain("Trademark & Commercial Boundary");
    expect(policy).toContain("https://app.suranyx.com/demo");
    expect(policy).toContain("https://www.suranyx.com");
  });

  it("surfaces zero-signup Suranyx.os conversion funnel links in README.md without stale Beta copy", () => {
    const readme = readText("README.md");
    expect(readme).toContain("Looking for the Full Business &amp; CA Finance OS?");
    expect(readme).toContain("https://app.suranyx.com/demo");
    expect(readme).toContain("https://www.suranyx.com");
    expect(readme).not.toMatch(/\b(?:private|early|free)\s+beta\b/i);
  });

  it("preserves standard OSI MIT LICENSE text verbatim", () => {
    const license = readText("LICENSE");
    expect(license).toContain("MIT License");
    expect(license).toContain("Copyright (c) 2026 Suranyx");
    expect(license).toContain("Permission is hereby granted, free of charge, to any person obtaining a copy");
    expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND');
    expect(license).toContain("AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM");
  });

  it("keeps package.json dependencies empty and excludes OPEN_CORE_POLICY.md and CONTRIBUTING.md from npm files", () => {
    const pkg = JSON.parse(readText("package.json")) as {
      dependencies: Record<string, string>;
      files: string[];
    };
    expect(pkg.dependencies).toEqual({});
    expect(pkg.files).toEqual(["dist", "README.md", "LICENSE", "CHANGELOG.md", "server.json", "skills"]);
    expect(pkg.files).not.toContain("OPEN_CORE_POLICY.md");
    expect(pkg.files).not.toContain("CONTRIBUTING.md");
    expect(pkg.files).not.toContain("ROADMAP.md");
  });

  it("contains zero forbidden proprietary SaaS moat tokens across src/, skills/, recipes/, and docs/playground/", () => {
    const forbiddenTokens = [
      ["FORCE", "ROW", "LEVEL", "SECURITY"].join(" "),
      ["ENABLE", "ROW", "LEVEL", "SECURITY"].join(" "),
      ["@supa", "base/"].join(""),
      ["sura", "FactVerifier"].join(""),
      ["Curated", "SandboxWorkspace"].join(""),
      ["TIER_1_", "LOCAL_CPU"].join(""),
      ["SUPABASE_", "SERVICE_ROLE_KEY"].join(""),
      ["Fin", "vu"].join(""),
      ["Setu", "AA"].join(" "),
      ["Account", "Aggregator"].join(" "),
      ["DATA", "BASE_URL"].join(""),
      ["CRON_", "SECRET"].join(""),
      ["RESEND_", "API_KEY"].join(""),
      ["STRIPE_", "SECRET_KEY"].join(""),
      ["financial", "RulesEngine"].join(""),
      ["investor", "Snapshot"].join(""),
      ["GlobalDrop", "ClarityOverlay"].join(""),
      ["Verified", "SuraDrawer"].join(""),
      ["Share", "SnapshotModal"].join(""),
    ];
    const dirs = ["src", "skills", "recipes", "docs/playground"];
    const hits: string[] = [];
    for (const d of dirs) {
      for (const abs of walkFiles(path.join(ROOT, d))) {
        const text = fs.readFileSync(abs, "utf8");
        const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
        for (const tok of forbiddenTokens) {
          if (text.includes(tok)) hits.push(`${rel}: ${tok}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("contains zero proprietary-style filenames inside src/", () => {
    const badRe = /(?:rls|supabase|tenant|billing|subscription|webhook|cron|otp|sura)/i;
    const badFiles = walkFiles(path.join(ROOT, "src"))
      .map((abs) => path.relative(ROOT, abs).replace(/\\/g, "/"))
      .filter((rel) => badRe.test(path.basename(rel)));
    expect(badFiles).toEqual([]);
  });

  it("contains zero forbidden SaaS SDK imports or requires across src/ and recipes/", () => {
    const pkgs = [
      ["@supa", "base/"].join(""),
      ["supa", "base-js"].join(""),
      "@?pri" + "sma(?:/|$)",
      ["driz", "zle-orm"].join(""),
      "post" + "gres(?:/|$)",
      "pg(?:/|$)",
      "io" + "redis",
      "str" + "ipe(?:/|$)",
      "razor" + "pay(?:/|$)",
      "re" + "send(?:/|$)",
      "node" + "mailer",
      ["next", "auth"].join("-"),
      ["@cl", "erk/"].join(""),
      "twi" + "lio(?:/|$)",
    ].join("|");
    const importRe = new RegExp(`(?:\\bfrom\\s+["']|\\bimport\\s*\\(\\s*["']|\\brequire\\s*\\(\\s*["'])(?:${pkgs})`, "i");
    const hits: string[] = [];
    for (const d of ["src", "recipes"]) {
      for (const abs of walkFiles(path.join(ROOT, d))) {
        const text = fs.readFileSync(abs, "utf8");
        if (importRe.test(text)) hits.push(path.relative(ROOT, abs).replace(/\\/g, "/"));
      }
    }
    expect(hits).toEqual([]);
  });

  it("runs verify-clean-release.mjs cleanly with SAAS_MOAT_FIREWALL_OK=true", () => {
    const res = spawnSync(process.execPath, [path.join(ROOT, "scripts/verify-clean-release.mjs")], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain("ALL_LEAK_CHECKS_PASS");
    expect(res.stdout).toContain("SAAS_MOAT_FIREWALL_OK=true");
  });

  it("keeps verify-clean-release.mjs defining checkPaidSaasMoatFirewall() cleanly", () => {
    const verifier = readText("scripts/verify-clean-release.mjs");
    expect(verifier).toContain("function checkPaidSaasMoatFirewall()");
    expect(verifier).toContain("SAAS_MOAT_FIREWALL_OK=");
    expect(verifier).toContain("OPEN_CORE_POLICY.md");
    expect(verifier).toContain("CONTRIBUTING.md");
  });
});
