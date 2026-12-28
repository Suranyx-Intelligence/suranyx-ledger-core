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
const STALE_BETA_RE = /\b(?:private\s+beta|early\s+beta|invite[- ]only\s+beta|free\s+beta|beta\s+access|beta\s+plan|beta\s+cohort|in\s+beta|early\s+access\s+beta)\b/i;

let betaCopyHits = 0;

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
  if (
    rel === "README.md" ||
    rel === "ARCHITECTURE.md" ||
    rel === "CONTRIBUTING.md" ||
    rel === "CHANGELOG.md" ||
    rel === "BENCHMARKS.md" ||
    rel === "SECURITY.md" ||
    rel === "CODE_OF_CONDUCT.md" ||
    rel === "ROADMAP.md" ||
    rel === "action.yml" ||
    rel === "server.json" ||
    rel === "glama.json" ||
    rel === "scripts/run-benchmarks.mjs" ||
    rel === "src/cli.ts" ||
    rel === "src/mcp/server.ts" ||
    rel === "docs/playground/index.html" ||
    rel.startsWith("assets/") ||
    rel.startsWith("examples/") ||
    rel.startsWith("recipes/") ||
    rel.startsWith("skills/") ||
    rel.startsWith("src/studio/") ||
    rel === "src/initAgent.ts" ||
    rel === "src/initHooks.ts" ||
    rel.startsWith(".github/")
  ) {
    if (STALE_BETA_RE.test(text)) {
      betaCopyHits += 1;
      errors.push(`STALE_BETA_COPY match in ${rel}`);
    }
  }
  if (rel.startsWith("src/studio/") || rel === "src/initAgent.ts" || rel === "src/initHooks.ts") {
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    if (/\bMath\./.test(stripped)) errors.push(`Math.* call inside ${rel}`);
    if (/\blocalStorage\b/.test(stripped)) errors.push(`localStorage access inside ${rel}`);
  }
  if (
    rel.startsWith("src/metrics/") ||
    rel.startsWith("src/report/") ||
    rel.startsWith("src/scan/") ||
    rel.startsWith("src/money/") ||
    rel.startsWith("src/ledger/") ||
    rel.startsWith("src/ai/") ||
    rel.startsWith("src/check/") ||
    rel.startsWith("src/global/") ||
    rel.startsWith("src/tax/")
  ) {
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    if (/node:/i.test(stripped)) errors.push(`node:* import inside browser-safe ${rel}`);
    if (/\bMath\./.test(stripped)) errors.push(`Math.* call inside pure-BigInt ${rel}`);
    if (/\bDate\.now\b|\bnew Date\b/.test(stripped)) errors.push(`wall-clock read inside deterministic ${rel}`);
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
  if (STALE_BETA_RE.test(lk)) {
    betaCopyHits += 1;
    errors.push("STALE_BETA_COPY match in ../LAUNCH_KIT.md");
  }
}

// 3. Cross-platform Unix LF shebang guard on dist/cli.js
let cliShebangLfOk = false;
const distCliPath = path.join(ROOT, "dist", "cli.js");
if (!fs.existsSync(distCliPath)) {
  errors.push("dist/cli.js missing — run npm run build before verifying release.");
} else {
  const cliBuf = fs.readFileSync(distCliPath);
  const cliText = cliBuf.toString("utf8");
  const hasShebangLf = cliText.startsWith("#!/usr/bin/env node\n");
  const hasCr = cliBuf.includes(0x0d);
  cliShebangLfOk = hasShebangLf && !hasCr;
  if (!hasShebangLf) errors.push("dist/cli.js does not start with exact '#!/usr/bin/env node\\n'.");
  if (hasCr) errors.push("dist/cli.js contains CR (\\r) bytes — breaks Linux/macOS npx execution.");
}

// 4. Repository metadata & remote origin lock (must NEVER point to private Suranyx/suranyx-ledger-core)
const EXPECTED_REPO_SLUG = "Suranyx-Intelligence/suranyx-ledger-core";
let repoRemoteOk = true;
const pkgRepoUrl = String(pkg.repository?.url || "");
const pkgHomepage = String(pkg.homepage || "");
const pkgBugsUrl = String(pkg.bugs?.url || "");
if (!pkgRepoUrl.includes(EXPECTED_REPO_SLUG)) {
  repoRemoteOk = false;
  errors.push(`package.json repository.url does not match ${EXPECTED_REPO_SLUG}: ${pkgRepoUrl}`);
}
if (!pkgHomepage.includes(EXPECTED_REPO_SLUG)) {
  repoRemoteOk = false;
  errors.push(`package.json homepage does not match ${EXPECTED_REPO_SLUG}: ${pkgHomepage}`);
}
if (!pkgBugsUrl.includes(EXPECTED_REPO_SLUG)) {
  repoRemoteOk = false;
  errors.push(`package.json bugs.url does not match ${EXPECTED_REPO_SLUG}: ${pkgBugsUrl}`);
}

// 5. If initialized as a git repo, enforce non-personal repo-local author/email & safe origin remote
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
  try {
    const originUrl = execFileSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" }).trim();
    if (originUrl) {
      const normalized = originUrl.replace(/\.git$/i, "");
      if (!normalized.toLowerCase().endsWith(EXPECTED_REPO_SLUG.toLowerCase())) {
        repoRemoteOk = false;
        errors.push(`git remote origin points to unexpected repository: ${originUrl}`);
      }
      if (/github\.com[:/]Suranyx\/suranyx-ledger-core/i.test(originUrl)) {
        repoRemoteOk = false;
        errors.push("git remote origin points to PRIVATE Suranyx/suranyx-ledger-core — ABORT!");
      }
    }
  } catch {
    // No remote configured yet
  }
}

// 6. Official MCP Registry metadata parity (package.json <-> server.json <-> glama.json)
let mcpRegistryMetaOk = false;
const serverJsonPath = path.join(ROOT, "server.json");
const glamaJsonPath = path.join(ROOT, "glama.json");
if (!fs.existsSync(serverJsonPath)) {
  errors.push("server.json missing at repo root.");
} else if (!fs.existsSync(glamaJsonPath)) {
  errors.push("glama.json missing at repo root.");
} else {
  try {
    const sj = JSON.parse(fs.readFileSync(serverJsonPath, "utf8"));
    const gj = JSON.parse(fs.readFileSync(glamaJsonPath, "utf8"));
    const descOk = typeof sj.description === "string" && sj.description.length > 0 && sj.description.length <= 100;
    const nameMatch = typeof pkg.mcpName === "string" && pkg.mcpName === sj.name;
    const verMatch = sj.version === pkg.version && sj.packages?.[0]?.version === pkg.version;
    const pkgIdOk = sj.packages?.[0]?.identifier === pkg.name && sj.packages?.[0]?.transport?.type === "stdio";
    const glamaOk = Boolean(gj.$schema) && Array.isArray(gj.maintainers) && gj.maintainers.length > 0 && !PERSONAL_ID_RE.test(gj.maintainers.join(" "));
    mcpRegistryMetaOk = descOk && nameMatch && verMatch && pkgIdOk && glamaOk;
    if (!descOk) errors.push(`server.json description must be 1..100 chars (got ${String(sj.description || "").length}).`);
    if (!nameMatch) errors.push(`package.json mcpName (${pkg.mcpName}) !== server.json name (${sj.name}).`);
    if (!verMatch) errors.push(`Version mismatch across package.json (${pkg.version}), server.json (${sj.version}), packages[0] (${sj.packages?.[0]?.version}).`);
    if (!pkgIdOk) errors.push("server.json packages[0] identifier/transport invalid.");
    if (!glamaOk) errors.push("glama.json schema or non-personal maintainers invalid.");
  } catch (err) {
    errors.push(`Invalid server.json or glama.json: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// 7. Agent Skills specification check (skills/*/SKILL.md LF-only + frontmatter name === slug + MIT)
let skillsSpecOk = false;
const EXPECTED_SKILLS = [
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
];
const skillErrors = [];
for (const slug of EXPECTED_SKILLS) {
  const sp = path.join(ROOT, "skills", slug, "SKILL.md");
  if (!fs.existsSync(sp)) {
    skillErrors.push(`Missing skills/${slug}/SKILL.md`);
    continue;
  }
  const sBuf = fs.readFileSync(sp);
  if (sBuf.includes(0x0d)) {
    skillErrors.push(`CRLF byte detected in skills/${slug}/SKILL.md (must be LF-only).`);
  }
  const sText = sBuf.toString("utf8");
  const fmMatch = /^---\n([\s\S]*?)\n---\n/.exec(sText);
  if (!fmMatch?.[1]) {
    skillErrors.push(`Missing YAML frontmatter in skills/${slug}/SKILL.md`);
    continue;
  }
  const fm = {};
  for (const line of fmMatch[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) fm[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  if (fm.name !== slug) skillErrors.push(`skills/${slug}/SKILL.md name (${fm.name}) !== folder slug (${slug}).`);
  if (fm.license !== "MIT") skillErrors.push(`skills/${slug}/SKILL.md license (${fm.license}) !== MIT.`);
  if (!fm.description || fm.description.length < 15) skillErrors.push(`skills/${slug}/SKILL.md description too short.`);
}
if (skillErrors.length > 0) {
  for (const se of skillErrors) errors.push(se);
} else {
  skillsSpecOk = true;
}

// 8. Automated Paid-SaaS Moat Firewall (prevents proprietary Suranyx.os moats from entering MIT open core)
function checkPaidSaasMoatFirewall() {
  const moatErrors = [];
  const FORBIDDEN_PKG_NAMES = [
    "@supabase/",
    "supabase-js",
    "prisma",
    "@prisma/",
    "drizzle-orm",
    "postgres",
    "pg",
    "ioredis",
    "stripe",
    "razorpay",
    "resend",
    "nodemailer",
    "next-auth",
    "@clerk/",
    "twilio",
  ];
  const FORBIDDEN_IMPORT_RE = new RegExp(
    String.raw`(?:\bfrom\s+["']|\bimport\s*\(\s*["']|\brequire\s*\(\s*["'])(?:@supabase\/|supabase-js|@?prisma(?:\/|$)|drizzle-orm|postgres(?:\/|$)|pg(?:\/|$)|ioredis|stripe(?:\/|$)|razorpay(?:\/|$)|resend(?:\/|$)|nodemailer|next-auth|@clerk\/|twilio(?:\/|$))`,
    "i"
  );
  const FORBIDDEN_MOAT_IDENTIFIERS = [
    /\bFORCE ROW LEVEL SECURITY\b/i,
    /\bENABLE ROW LEVEL SECURITY\b/i,
    /\bauth\.uid\(\)/i,
    /\bCREATE POLICY\b/i,
    /\bSUPABASE_SERVICE_ROLE_KEY\b/,
    /\bDATABASE_URL\b/,
    /\bCRON_SECRET\b/,
    /\bRESEND_API_KEY\b/,
    /\bSTRIPE_SECRET_KEY\b/,
    /\bAccount Aggregator\b/i,
    /\bFinvu\b/i,
    /\bSetu AA\b/i,
    /\bCuratedSandboxWorkspace\b/,
    /\bsuraFactVerifier\b/,
    /\bfinancialRulesEngine\b/,
    /\binvestorSnapshot\b/,
    /\bTIER_1_LOCAL_CPU\b/,
    /\bGlobalDropClarityOverlay\b/,
    /\bVerifiedSuraDrawer\b/,
    /\bShareSnapshotModal\b/,
  ];
  const FORBIDDEN_SRC_FILENAME_RE = /(?:rls|supabase|tenant|billing|subscription|webhook|cron|otp|sura)/i;

  // 8a. Check governance docs exist, are LF-only, and are NOT bundled into npm tarball
  for (const docRel of ["OPEN_CORE_POLICY.md", "CONTRIBUTING.md"]) {
    const docAbs = path.join(ROOT, docRel);
    if (!fs.existsSync(docAbs)) {
      moatErrors.push(`Missing required governance doc: ${docRel}`);
    } else if (fs.readFileSync(docAbs).includes(0x0d)) {
      moatErrors.push(`CRLF byte detected in ${docRel} (must be LF-only).`);
    }
    if (Array.isArray(pkg.files) && pkg.files.includes(docRel)) {
      moatErrors.push(`${docRel} must NOT be included in package.json "files" whitelist.`);
    }
  }

  // 8b. Check package.json dependency sections for forbidden SaaS SDKs
  const allDeps = {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
    ...(pkg.peerDependencies || {}),
    ...(pkg.optionalDependencies || {}),
  };
  for (const depName of Object.keys(allDeps)) {
    if (FORBIDDEN_PKG_NAMES.some((p) => (p.endsWith("/") ? depName.startsWith(p) : depName === p))) {
      moatErrors.push(`Forbidden SaaS package "${depName}" in package.json.`);
    }
  }

  // 8c. Scan shipped code & skill surfaces (intentionally excludes policy/release markdown docs)
  for (const abs of files) {
    const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
    const isScoped =
      rel.startsWith("src/") ||
      rel.startsWith("skills/") ||
      rel.startsWith("recipes/") ||
      rel.startsWith("docs/playground/") ||
      rel === "package.json" ||
      rel === "server.json";
    if (!isScoped) continue;

    if (rel.startsWith("src/") && FORBIDDEN_SRC_FILENAME_RE.test(path.basename(abs))) {
      moatErrors.push(`Forbidden proprietary-style filename inside src/: ${rel}`);
    }

    let text = "";
    try {
      text = fs.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    if (FORBIDDEN_IMPORT_RE.test(text)) {
      moatErrors.push(`Forbidden SaaS SDK import/require inside ${rel}`);
    }
    for (const pat of FORBIDDEN_MOAT_IDENTIFIERS) {
      if (pat.test(text)) {
        moatErrors.push(`Forbidden SaaS moat identifier (${pat.source}) inside ${rel}`);
      }
    }
  }

  return moatErrors;
}

const moatErrors = checkPaidSaasMoatFirewall();
const saasMoatFirewallOk = moatErrors.length === 0;
for (const me of moatErrors) errors.push(me);

if (errors.length > 0) {
  console.error("RELEASE_VERIFIER_FAILED:");
  for (const e of errors) console.error("  -", e);
  process.exit(1);
}

console.log(
  `ALL_LEAK_CHECKS_PASS (scanned ${files.length} files, dependencies={}, src/metrics + src/report + src/scan + src/money + src/ledger + src/ai + src/check + src/global + src/tax browser-safe=true, src/studio + src/initAgent.ts + src/initHooks.ts clean=true, BETA_COPY_HITS=${betaCopyHits}, CLI_SHEBANG_LF_OK=${cliShebangLfOk}, REPO_REMOTE_OK=${repoRemoteOk}, MCP_REGISTRY_META_OK=${mcpRegistryMetaOk}, SKILLS_SPEC_OK=${skillsSpecOk} (${EXPECTED_SKILLS.length}/${EXPECTED_SKILLS.length}), SAAS_MOAT_FIREWALL_OK=${saasMoatFirewallOk})`
);
