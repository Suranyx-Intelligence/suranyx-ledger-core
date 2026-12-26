/**
 * @suranyx/ledger-core/report — Single-File Tamper-Evident Offline HTML Audit Certificates
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * zero external CDNs/fonts/URLs, zero executable `<script>` tags, zero `localStorage`.
 * Seals every certificate with a deterministic FIPS 180-4 SHA-256 digest embedded in a
 * non-executable `type="application/json"` manifest block verifiable offline.
 */

import type { FinancialFileAuditReport } from "../check/fileAuditor.js";
import { pureSha256Hex } from "../ledger/pureSha256.js";
import type { FinancialCodeScanReport } from "../scan/codeScanner.js";

export type AuditCertificateType = "check" | "scan";

export interface AuditCertificateOptions {
  /** Optional caller-supplied static label (never auto-reads wall clock). */
  readonly generatedLabel?: string;
  /** Optional title override. */
  readonly title?: string;
}

export interface AuditCertificateVerificationResult {
  readonly valid: boolean;
  readonly expectedSha256: string | null;
  readonly computedSha256: string | null;
  readonly certificateType: AuditCertificateType | null;
  readonly reason?: string;
}

const MANIFEST_SCRIPT_RE =
  /<script\s+id="suranyx-certificate-manifest"\s+type="application\/json">([\s\S]*?)<\/script>/;

const INLINE_FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%230B0E14'/%3E%3Cpath d='M9 17l4.5 4.5L23 11' stroke='%23D8CBB3' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeJsonForScriptTag(json: string): string {
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function normalizeForCanonicalJson(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(normalizeForCanonicalJson);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        out[key] = normalizeForCanonicalJson(entry);
      }
    }
    return out;
  }
  return value;
}

function canonicalizeCertificateCore(core: {
  readonly schemaVersion: string;
  readonly engine: string;
  readonly certificateType: AuditCertificateType;
  readonly generatedLabel: string | null;
  readonly payload: unknown;
}): string {
  return JSON.stringify(normalizeForCanonicalJson(core));
}

function buildManifestBlock(
  certificateType: AuditCertificateType,
  rawPayload: unknown,
  generatedLabel: string | null
): { readonly sha256: string; readonly scriptTag: string } {
  const payload = normalizeForCanonicalJson(rawPayload);
  const core = {
    schemaVersion: "1.0.0",
    engine: "@suranyx/ledger-core",
    certificateType,
    generatedLabel,
    payload,
  };
  const sha256 = pureSha256Hex(canonicalizeCertificateCore(core));
  const manifest = {
    ...core,
    certificateSha256: sha256,
  };
  const jsonSafe = escapeJsonForScriptTag(JSON.stringify(manifest));
  const scriptTag = `<script id="suranyx-certificate-manifest" type="application/json">${jsonSafe}</script>`;
  return { sha256, scriptTag };
}

function renderCertificateShell(params: {
  readonly title: string;
  readonly subtitle: string;
  readonly passed: boolean;
  readonly sha256: string;
  readonly generatedLabel: string | null;
  readonly bodyHtml: string;
  readonly manifestScriptTag: string;
}): string {
  const verdictClass = params.passed ? "badge-pass" : "badge-fail";
  const verdictText = params.passed ? "PASS" : "FAIL";
  const labelHtml = params.generatedLabel
    ? `<span class="meta-item">Label: ${escapeHtml(params.generatedLabel)}</span>`
    : `<span class="meta-item">Deterministic Build (no clock timestamp)</span>`;

  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(params.title)}</title>`,
    `<link rel="icon" type="image/svg+xml" href="${INLINE_FAVICON_DATA_URI}">`,
    "<style>",
    ":root{--bg:#0B0E14;--card:#121722;--border:#242C3D;--text:#F1F5F9;--muted:#94A3B8;--accent:#D8CBB3;--pass:#22C55E;--fail:#EF4444;}",
    "*{box-sizing:border-box;}",
    "body{margin:0;padding:24px;background:var(--bg);color:var(--text);font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5;}",
    ".wrap{max-width:960px;margin:0 auto;}",
    ".header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:16px;padding:20px;background:var(--card);border:1px solid var(--border);border-radius:12px;margin-bottom:16px;}",
    ".brand{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--accent);font-weight:700;margin-bottom:4px;}",
    "h1{margin:0 0 6px;font-size:22px;font-weight:700;}",
    ".sub{margin:0;color:var(--muted);font-size:13px;}",
    ".badge{display:inline-block;padding:6px 14px;border-radius:999px;font-weight:700;font-size:13px;letter-spacing:.06em;border:1px solid;}",
    ".badge-pass{color:var(--pass);border-color:rgba(34,197,94,.4);background:rgba(34,197,94,.12);}",
    ".badge-fail{color:var(--fail);border-color:rgba(239,68,68,.4);background:rgba(239,68,68,.12);}",
    ".seal{padding:14px 18px;background:var(--card);border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:10px;margin-bottom:16px;font-size:12px;}",
    ".mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;word-break:break-all;}",
    ".meta-row{display:flex;flex-wrap:wrap;gap:16px;color:var(--muted);margin-top:6px;}",
    ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px;}",
    ".stat{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:14px;}",
    ".stat-label{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);}",
    ".stat-val{font-size:20px;font-weight:700;margin-top:4px;font-variant-numeric:tabular-nums;}",
    ".card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:18px;margin-bottom:16px;overflow-x:auto;}",
    ".card h2{margin:0 0 12px;font-size:15px;color:var(--accent);}",
    "table{width:100%;border-collapse:collapse;font-size:13px;}",
    "th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);vertical-align:top;}",
    "th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);}",
    ".ok{color:var(--pass);font-weight:600;}",
    ".err{color:var(--fail);font-weight:600;}",
    ".empty{color:var(--muted);font-size:13px;margin:0;}",
    "footer{text-align:center;color:var(--muted);font-size:12px;margin-top:20px;}",
    "@media print{body{background:#fff;color:#111;padding:0;}.header,.seal,.stat,.card{background:#fff;border-color:#d4d4d8;color:#111;break-inside:avoid;}.brand,.card h2{color:#3f3f46;}.sub,.meta-row,.stat-label,th,.empty,footer{color:#52525b;}.badge-pass,.ok{color:#15803d;border-color:#15803d;background:#f0fdf4;}.badge-fail,.err{color:#b91c1c;border-color:#b91c1c;background:#fef2f2;}}",
    "</style>",
    "</head>",
    "<body>",
    '<div class="wrap">',
    '<div class="header">',
    "<div>",
    '<div class="brand">@suranyx/ledger-core · Offline Audit Certificate</div>',
    `<h1>${escapeHtml(params.title)}</h1>`,
    `<p class="sub">${escapeHtml(params.subtitle)}</p>`,
    "</div>",
    `<span class="badge ${verdictClass}">${verdictText}</span>`,
    "</div>",
    '<div class="seal">',
    `<div><strong>SHA-256 Seal:</strong> <span class="mono">${escapeHtml(params.sha256)}</span></div>`,
    `<div class="meta-row"><span class="meta-item">Engine: @suranyx/ledger-core</span>${labelHtml}<span class="meta-item">Zero-CDN · Print-to-PDF Ready</span></div>`,
    "</div>",
    params.bodyHtml,
    "<footer>Indicative deterministic audit certificate sealed with FIPS 180-4 SHA-256. Verify offline with verifyAuditCertificateHtml().</footer>",
    "</div>",
    params.manifestScriptTag,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/**
 * Generates a single-file, zero-CDN, tamper-evident HTML Audit Certificate for a `check` report.
 */
export function generateCheckAuditCertificateHtml(
  report: FinancialFileAuditReport,
  options: AuditCertificateOptions = {}
): string {
  const generatedLabel = options.generatedLabel?.trim() || null;
  const { sha256, scriptTag } = buildManifestBlock("check", report, generatedLabel);

  const summaryRows = report.currencySummaries
    .map(
      (c) =>
        `<tr><td class="mono">${escapeHtml(c.currency)}</td><td>${c.transactionCount}</td><td class="mono">${escapeHtml(c.formattedInflows)}</td><td class="mono">${escapeHtml(c.formattedOutflows)}</td><td class="mono">${escapeHtml(c.formattedFees)}</td><td class="mono">${escapeHtml(c.formattedNetFlow)}</td></tr>`
    )
    .join("\n");

  const driftRows = report.conservationViolations
    .map(
      (v) =>
        `<tr><td class="err">${escapeHtml(v.check)}</td><td class="mono">${escapeHtml(v.currency)}</td><td class="mono">${escapeHtml(v.rowOrRef)}</td><td class="mono">${escapeHtml(v.expectedMinor.toString())}</td><td class="mono">${escapeHtml(v.actualMinor.toString())}</td><td class="mono err">${escapeHtml(v.driftMinor.toString())}</td><td>${escapeHtml(v.message)}</td></tr>`
    )
    .join("\n");

  const dupRows = report.duplicateCharges
    .map(
      (d) =>
        `<tr><td class="err">${escapeHtml(d.kind)}</td><td class="mono">${escapeHtml(d.key)}</td><td class="mono">${escapeHtml(d.formattedAmount)}</td><td>${d.firstRow} / ${d.duplicateRow}</td><td>${escapeHtml(d.description)}</td></tr>`
    )
    .join("\n");

  const threatRows = report.securityScan.ddeThreats
    .map(
      (t) =>
        `<tr><td>${t.row}:${t.col}</td><td class="err">${escapeHtml(t.reason)}</td><td class="mono">${escapeHtml(t.preview)}</td><td class="mono">${escapeHtml(t.neutralized)}</td></tr>`
    )
    .join("\n");

  const secErrRows = report.securityScan.securityErrors
    .map((e) => `<li class="err mono">${escapeHtml(e)}</li>`)
    .join("\n");

  const bodyHtml = [
    '<div class="grid">',
    `<div class="stat"><div class="stat-label">Detected Format</div><div class="stat-val mono">${escapeHtml(report.detectedFormat)}</div></div>`,
    `<div class="stat"><div class="stat-label">Rows Scanned</div><div class="stat-val">${report.rowsScanned}</div></div>`,
    `<div class="stat"><div class="stat-label">Total Drift (minor)</div><div class="stat-val ${report.totalDriftMinor === 0n ? "ok" : "err"}">${escapeHtml(report.totalDriftMinor.toString())}n</div></div>`,
    `<div class="stat"><div class="stat-label">Duplicates</div><div class="stat-val ${report.duplicateCharges.length === 0 ? "ok" : "err"}">${report.duplicateCharges.length}</div></div>`,
    `<div class="stat"><div class="stat-label">DDE / Sec Alerts</div><div class="stat-val ${report.securityScan.ddeThreats.length + report.securityScan.securityErrors.length === 0 ? "ok" : "err"}">${report.securityScan.ddeThreats.length + report.securityScan.securityErrors.length}</div></div>`,
    "</div>",
    '<div class="card"><h2>Per-Currency Summary</h2>',
    summaryRows
      ? `<table><thead><tr><th>Currency</th><th>Txns</th><th>Inflows</th><th>Outflows</th><th>Fees</th><th>Net Flow</th></tr></thead><tbody>${summaryRows}</tbody></table>`
      : '<p class="empty">No currency rows posted.</p>',
    "</div>",
    '<div class="card"><h2>Conservation &amp; Drift Checks</h2>',
    driftRows
      ? `<table><thead><tr><th>Check</th><th>Currency</th><th>Ref</th><th>Expected</th><th>Actual</th><th>Drift</th><th>Message</th></tr></thead><tbody>${driftRows}</tbody></table>`
      : `<p class="ok">0 conservation violations across ${report.conservationChecksRun} check(s) (0n drift).</p>`,
    "</div>",
    '<div class="card"><h2>Duplicate Charges</h2>',
    dupRows
      ? `<table><thead><tr><th>Kind</th><th>Key</th><th>Amount</th><th>Rows</th><th>Description</th></tr></thead><tbody>${dupRows}</tbody></table>`
      : '<p class="empty">0 duplicate charges detected.</p>',
    "</div>",
    '<div class="card"><h2>Security &amp; DDE Threat Scan</h2>',
    secErrRows ? `<ul>${secErrRows}</ul>` : "",
    threatRows
      ? `<table><thead><tr><th>Row:Col</th><th>Reason</th><th>Preview</th><th>Neutralized</th></tr></thead><tbody>${threatRows}</tbody></table>`
      : !secErrRows
        ? '<p class="ok">0 DDE formula-injection or parser security threats detected.</p>'
        : "",
    "</div>",
  ].join("\n");

  return renderCertificateShell({
    title: options.title ?? `Financial File Audit — ${report.fileName}`,
    subtitle: report.summary,
    passed: report.passedStrict,
    sha256,
    generatedLabel,
    bodyHtml,
    manifestScriptTag: scriptTag,
  });
}

/**
 * Generates a single-file, zero-CDN, tamper-evident HTML Audit Certificate for a `scan` report.
 */
export function generateScanAuditCertificateHtml(
  report: FinancialCodeScanReport,
  options: AuditCertificateOptions = {}
): string {
  const generatedLabel = options.generatedLabel?.trim() || null;
  const { sha256, scriptTag } = buildManifestBlock("scan", report, generatedLabel);

  const byRuleEntries = Object.entries(report.byRule).sort(([a], [b]) => a.localeCompare(b));
  const ruleRows = byRuleEntries
    .map(
      ([ruleId, count]) =>
        `<tr><td class="mono">${escapeHtml(ruleId)}</td><td>${count}</td></tr>`
    )
    .join("\n");

  const findingRows = report.findings
    .map(
      (f) =>
        `<tr><td class="mono">${escapeHtml(f.ruleId)}</td><td class="${f.severity === "error" ? "err" : ""}">${escapeHtml(f.severity.toUpperCase())}</td><td class="mono">${escapeHtml(f.filePath)}:${f.line}:${f.column}</td><td><div>${escapeHtml(f.message)}</div><div class="mono" style="margin-top:4px;font-size:12px;">${escapeHtml(f.snippet)}</div><div style="margin-top:4px;font-size:12px;color:var(--muted);">Fix: ${escapeHtml(f.fix)}</div></td></tr>`
    )
    .join("\n");

  const bodyHtml = [
    '<div class="grid">',
    `<div class="stat"><div class="stat-label">Files Scanned</div><div class="stat-val">${report.filesScanned}</div></div>`,
    `<div class="stat"><div class="stat-label">Total Findings</div><div class="stat-val ${report.totalFindings === 0 ? "ok" : "err"}">${report.totalFindings}</div></div>`,
    `<div class="stat"><div class="stat-label">Errors</div><div class="stat-val ${report.errorCount === 0 ? "ok" : "err"}">${report.errorCount}</div></div>`,
    `<div class="stat"><div class="stat-label">Warnings</div><div class="stat-val">${report.warningCount}</div></div>`,
    `<div class="stat"><div class="stat-label">Suppressed</div><div class="stat-val">${report.suppressedCount}</div></div>`,
    "</div>",
    '<div class="card"><h2>Rule Breakdown</h2>',
    ruleRows
      ? `<table><thead><tr><th>Rule</th><th>Count</th></tr></thead><tbody>${ruleRows}</tbody></table>`
      : '<p class="ok">0 financial engineering bugs detected.</p>',
    "</div>",
    '<div class="card"><h2>Itemized Findings</h2>',
    findingRows
      ? `<table><thead><tr><th>Rule</th><th>Severity</th><th>Location</th><th>Details &amp; Fix</th></tr></thead><tbody>${findingRows}</tbody></table>`
      : '<p class="empty">No findings to review.</p>',
    "</div>",
  ].join("\n");

  return renderCertificateShell({
    title: options.title ?? `Financial Code Security Audit (${report.filesScanned} file(s))`,
    subtitle: `${report.errorCount} error(s), ${report.warningCount} warning(s), ${report.suppressedCount} suppressed.`,
    passed: report.passedStrict,
    sha256,
    generatedLabel,
    bodyHtml,
    manifestScriptTag: scriptTag,
  });
}

/**
 * Parses the embedded JSON manifest from a generated HTML Audit Certificate and verifies
 * its FIPS 180-4 SHA-256 seal deterministically offline.
 */
export function verifyAuditCertificateHtml(html: string): AuditCertificateVerificationResult {
  if (typeof html !== "string" || !html) {
    return {
      valid: false,
      expectedSha256: null,
      computedSha256: null,
      certificateType: null,
      reason: "Certificate HTML is empty.",
    };
  }
  const match = MANIFEST_SCRIPT_RE.exec(html);
  if (!match?.[1]) {
    return {
      valid: false,
      expectedSha256: null,
      computedSha256: null,
      certificateType: null,
      reason: "Embedded suranyx-certificate-manifest JSON block not found.",
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1]);
  } catch {
    return {
      valid: false,
      expectedSha256: null,
      computedSha256: null,
      certificateType: null,
      reason: "Embedded manifest JSON is malformed.",
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      valid: false,
      expectedSha256: null,
      computedSha256: null,
      certificateType: null,
      reason: "Embedded manifest must be a JSON object.",
    };
  }
  const obj = parsed as Record<string, unknown>;
  const expectedSha256 = typeof obj.certificateSha256 === "string" ? obj.certificateSha256 : null;
  const certificateType: AuditCertificateType | null =
    obj.certificateType === "check" || obj.certificateType === "scan" ? obj.certificateType : null;
  const schemaVersion = typeof obj.schemaVersion === "string" ? obj.schemaVersion : null;
  const engine = typeof obj.engine === "string" ? obj.engine : null;
  const generatedLabel =
    obj.generatedLabel === null || typeof obj.generatedLabel === "string"
      ? obj.generatedLabel
      : null;

  if (!expectedSha256 || !/^[a-f0-9]{64}$/.test(expectedSha256) || !certificateType || !schemaVersion || !engine) {
    return {
      valid: false,
      expectedSha256,
      computedSha256: null,
      certificateType,
      reason: "Manifest is missing required schema fields or valid 64-char SHA-256 hex digest.",
    };
  }

  const computedSha256 = pureSha256Hex(
    canonicalizeCertificateCore({
      schemaVersion,
      engine,
      certificateType,
      generatedLabel,
      payload: obj.payload,
    })
  );

  if (computedSha256 !== expectedSha256) {
    return {
      valid: false,
      expectedSha256,
      computedSha256,
      certificateType,
      reason: "SHA-256 digest mismatch — embedded manifest was modified.",
    };
  }

  return {
    valid: true,
    expectedSha256,
    computedSha256,
    certificateType,
  };
}
