#!/usr/bin/env node
/**
 * Automated Pre-Publish Zero-Leak & Hygiene Verifier for @suranyx/ledger-core.
 * Fails loudly (non-zero exit) on any dependency, secret, machine path, personal ID,
 * private Suranyx import, browser-unsafe tax import, or personal git config identity.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

// 1. Strict zero runtime dependencies + files whitelist
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
if (!pkg.dependencies || Object.keys(pkg.dependencies).length !== 0) {
  errors.push(`Runtime dependencies must be empty {}, found: ${JSON.stringify(pkg.dependencies)}`);
}
if (!Array.isArray(pkg.files) || !pkg.files.includes("dist")) {
  errors.push(`package.json "files" whitelist missing or does not include "dist"`);
}

// 2. Scan src, dist, tests, assets, README.md, package.json, .github
const SKIP_DIRS = new Set(["node_modules", ".git"]);
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT);
const SELF_REL = "scripts/verify-clean-release.mjs";

const SECRET_RE = /(?:re_[A-Za-z0-9]{20,}|sk_live_|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|postgres(?:ql)?:\/\/[^\s"'`]+|BEGIN (?:RSA |EC )?PRIVATE KEY|AIzaSy[A-Za-z0-9\-_]{20,})/;
const MACHINE_PATH_RE = /(?:C:\\\\?Users\\\\?|C:\/Users\/|\/Users\/|C:\\\\?dev\\\\?|C:\/dev\/|\bcashflow\b)/i;
const PERSONAL_ID_RE = /(?:\bshubham\b|\bpawar\b|\bkeshao\b|@gmail\.com|\bdiksha\b|\bchaitanya\b)/i;
const PRIVATE_INTERNAL_RE = /(?:\bkaveri\b|@suranyx\/shared-database|@suranyx\/shared-auth|\bdrizzle-orm\b|\bbetter-auth\b|\bsuraMissionPlaybooks\b|\bdecisionIntelligence\b|\barAgingEngine\b|\bVAULT_MASTER_KEY\b|\bFORCE ROW LEVEL SECURITY\b)/i;

for (const abs of files) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
  if (path.basename(abs).startsWith(".env")) {
    errors.push(`Forbidden env file present: ${rel}`);
    continue;
  }
  if (rel === SELF_REL || rel === "package-lock.json") continue;
  let text = "";
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch {
    continue;
  }
  if (SECRET_RE.test(text)) errors.push(`SECRET match in ${rel}`);
  if (MACHINE_PATH_RE.test(text)) errors.push(`MACHINE_PATH match in ${rel}`);
  if (PERSONAL_ID_RE.test(text)) errors.push(`PERSONAL_ID match in ${rel}`);
  if (PRIVATE_INTERNAL_RE.test(text)) errors.push(`PRIVATE_INTERNAL match in ${rel}`);
  if (rel.startsWith("src/tax/") || rel.startsWith("src/ledger/")) {
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    if (/node:/i.test(stripped)) errors.push(`node:* import inside browser-safe ${rel}`);
    if (/\bMath\./.test(stripped)) errors.push(`Math.* call inside pure-BigInt ${rel}`);
  }
}

// 2b. Scan sibling LAUNCH_KIT.md if present in release folder
const launchKitPath = path.resolve(ROOT, "..", "LAUNCH_KIT.md");
if (fs.existsSync(launchKitPath)) {
  const lk = fs.readFileSync(launchKitPath, "utf8");
  if (SECRET_RE.test(lk)) errors.push("SECRET match in ../LAUNCH_KIT.md");
  if (MACHINE_PATH_RE.test(lk)) errors.push("MACHINE_PATH match in ../LAUNCH_KIT.md");
  if (PERSONAL_ID_RE.test(lk)) errors.push("PERSONAL_ID match in ../LAUNCH_KIT.md");
  if (PRIVATE_INTERNAL_RE.test(lk)) errors.push("PRIVATE_INTERNAL match in ../LAUNCH_KIT.md");
}

// 3. If initialized as a git repo, enforce non-personal repo-local author/email (skip presence check on CI runners)
if (fs.existsSync(path.join(ROOT, ".git"))) {
  const isCi = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
  let localName = "";
  let localEmail = "";
  try {
    localName = execFileSync("git", ["config", "--local", "user.name"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {}
  try {
    localEmail = execFileSync("git", ["config", "--local", "user.email"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {}
  if (!isCi && (!localName || !localEmail)) {
    errors.push("Repo-local git user.name and user.email must be configured before committing.");
  } else if ((localName || localEmail) && PERSONAL_ID_RE.test(`${localName} ${localEmail}`)) {
    errors.push("Repo-local git identity contains personal name or personal email domain.");
  }
}

if (errors.length > 0) {
  console.error("RELEASE_VERIFIER_FAILED:");
  for (const e of errors) console.error("  -", e);
  process.exit(1);
}

console.log(`ALL_LEAK_CHECKS_PASS (scanned ${files.length} files, dependencies={}, src/tax + src/ledger browser-safe=true)`);
