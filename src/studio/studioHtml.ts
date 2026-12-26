/**
 * @suranyx/ledger-core/studio — Matte-Obsidian 5-Tab Single-Page Workbench HTML
 *
 * Strictly zero external CDNs, zero Google Fonts, zero telemetry, zero localStorage,
 * zero `Math.*`, and zero unescaped innerHTML injection.
 * Uses strict CSP + inline SVG brand mark + CSS custom properties for Dark/Light toggle.
 */

export const STUDIO_FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%230B0E14'/%3E%3Crect x='14' y='18' width='22' height='7' rx='2' fill='%23F8FAFC'/%3E%3Crect x='28' y='39' width='22' height='7' rx='2' fill='%23F8FAFC'/%3E%3Crect x='14' y='29' width='36' height='6' rx='2' fill='%23D8CBB3'/%3E%3Ccircle cx='48' cy='21.5' r='3.5' fill='%2322C55E'/%3E%3Ccircle cx='16' cy='42.5' r='3.5' fill='%23D8CBB3'/%3E%3C/svg%3E";

export function renderStudioHtml(version: string, workspaceName: string): string {
  const safeVersion = version.replace(/[<>&"']/g, "");
  const safeWorkspace = workspaceName.replace(/[<>&"']/g, "");
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Suranyx Ledger Studio · 5-Tab Local Pure-BigInt Workbench</title>
<link rel="icon" type="image/svg+xml" href="${STUDIO_FAVICON_DATA_URI}" />
<style>
  :root, [data-theme="dark"] {
    --bg: #0B0E14;
    --surface: #121722;
    --surface-2: #181F2E;
    --border: #1E2534;
    --accent: #D8CBB3;
    --ink: #F8FAFC;
    --muted: #94A3B8;
    --ok: #22C55E;
    --ok-bg: rgba(34, 197, 94, 0.12);
    --err: #EF4444;
    --err-bg: rgba(239, 68, 68, 0.12);
    --warn: #D8CBB3;
    --warn-bg: rgba(216, 203, 179, 0.12);
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }
  [data-theme="light"] {
    --bg: #F4F6FA;
    --surface: #FFFFFF;
    --surface-2: #EEF2F7;
    --border: #D5DCE8;
    --accent: #1E293B;
    --ink: #0B0E14;
    --muted: #475569;
    --ok: #15803D;
    --ok-bg: rgba(21, 128, 61, 0.1);
    --err: #B91C1C;
    --err-bg: rgba(185, 28, 28, 0.1);
    --warn: #854D0E;
    --warn-bg: rgba(133, 77, 14, 0.1);
  }
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; max-width: 100%; overflow-x: hidden;
    background: var(--bg); color: var(--ink); font-family: var(--sans);
    -webkit-font-smoothing: antialiased;
  }
  .shell { max-width: 1200px; margin: 0 auto; padding: 16px; min-width: 0; }
  header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 12px; padding: 14px 18px; background: var(--surface);
    border: 1px solid var(--border); border-radius: 12px; margin-bottom: 14px;
  }
  .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .brand h1 { font-size: 16px; font-weight: 700; margin: 0; letter-spacing: -0.02em; }
  .brand .sub { font-family: var(--mono); font-size: 11px; color: var(--muted); overflow-wrap: anywhere; }
  .hdr-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .pill {
    font-family: var(--mono); font-size: 11px; font-weight: 600;
    padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border);
    color: var(--ok); background: var(--ok-bg); white-space: nowrap;
  }
  .tabs {
    display: flex; flex-wrap: wrap; gap: 6px; padding: 6px;
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 12px; margin-bottom: 16px;
  }
  .tab-btn {
    flex: 1 1 140px; min-width: 0; padding: 10px 10px;
    background: transparent; color: var(--muted); border: 1px solid transparent;
    border-radius: 8px; cursor: pointer; font-family: var(--sans);
    font-size: 12.5px; font-weight: 600; text-align: center;
  }
  .tab-btn[aria-selected="true"] {
    background: var(--surface-2); color: var(--ink); border-color: var(--border);
  }
  .panel { display: none; min-width: 0; }
  .panel.active { display: block; }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 12px; padding: 16px; margin-bottom: 14px; min-width: 0;
  }
  .card h2 { font-size: 14px; margin: 0 0 10px; font-weight: 700; color: var(--ink); }
  .card p.hint { font-size: 12px; color: var(--muted); margin: 0 0 10px; }
  .btn-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; align-items: center; }
  .field-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px; margin-bottom: 10px; min-width: 0;
  }
  .field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .field label, label.ctrl-lbl { font-size: 11px; font-weight: 600; color: var(--muted); }
  button.btn, select.inp, input.inp {
    font-family: var(--sans); font-size: 12px; font-weight: 600;
    padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--surface-2); color: var(--ink); cursor: pointer;
    max-width: 100%; min-width: 0; width: auto;
  }
  .field input.inp, .field select.inp { width: 100%; }
  input.inp, select.inp { cursor: text; font-family: var(--mono); }
  button.btn.primary { background: var(--accent); color: #0B0E14; border-color: var(--accent); }
  [data-theme="light"] button.btn.primary { color: #F8FAFC; }
  button.btn.danger { color: var(--err); border-color: var(--err); background: var(--err-bg); }
  button.btn.ok { color: var(--ok); border-color: var(--ok); background: var(--ok-bg); }
  textarea {
    width: 100%; min-height: 150px; padding: 10px 12px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--bg); color: var(--ink);
    font-family: var(--mono); font-size: 12px; line-height: 1.45; resize: vertical;
  }
  .dropzone {
    border: 1.5px dashed var(--border); border-radius: 10px; padding: 14px;
    text-align: center; font-size: 12px; color: var(--muted); margin-bottom: 10px;
    background: var(--bg);
  }
  .dropzone.drag { border-color: var(--accent); color: var(--ink); }
  .kpi-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 10px; margin-bottom: 12px; min-width: 0;
  }
  .kpi {
    background: var(--surface-2); border: 1px solid var(--border);
    border-radius: 10px; padding: 12px; min-width: 0;
  }
  .kpi .lbl { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi .val { font-family: var(--mono); font-size: 15px; font-weight: 700; margin-top: 4px; overflow-wrap: anywhere; }
  .kpi .val.ok { color: var(--ok); }
  .kpi .val.err { color: var(--err); }
  .kpi .val.warn { color: var(--warn); }
  .stmt-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 12px; min-width: 0;
  }
  .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; min-width: 300px; }
  th, td {
    text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border);
    overflow-wrap: anywhere; vertical-align: top;
  }
  th { color: var(--muted); font-weight: 600; font-size: 11px; text-transform: uppercase; }
  td.mono { font-family: var(--mono); }
  .badge {
    display: inline-block; font-family: var(--mono); font-size: 11px; font-weight: 700;
    padding: 2px 7px; border-radius: 6px; border: 1px solid var(--border);
  }
  .badge.ok { color: var(--ok); background: var(--ok-bg); border-color: var(--ok); }
  .badge.err { color: var(--err); background: var(--err-bg); border-color: var(--err); }
  .badge.warn { color: var(--warn); background: var(--warn-bg); border-color: var(--warn); }
  .status-line {
    font-family: var(--mono); font-size: 12px; padding: 8px 10px; border-radius: 8px;
    background: var(--surface-2); border: 1px solid var(--border); margin-top: 8px;
    overflow-wrap: anywhere;
  }
  pre.code-out {
    margin: 0; padding: 10px; border-radius: 8px; background: var(--bg);
    border: 1px solid var(--border); font-family: var(--mono); font-size: 11px;
    overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .diff-box {
    margin-top: 10px; border: 1px solid var(--border); border-radius: 8px;
    background: var(--bg); padding: 8px; overflow-x: auto; font-family: var(--mono);
    font-size: 11px; line-height: 1.45;
  }
  .diff-line { white-space: pre-wrap; overflow-wrap: anywhere; padding: 1px 6px; border-radius: 3px; }
  .diff-add { background: var(--ok-bg); color: var(--ok); }
  .diff-del { background: var(--err-bg); color: var(--err); }
  .diff-hdr { color: var(--warn); font-weight: 700; }
  @media (max-width: 520px) {
    .shell { padding: 10px; }
    header { padding: 12px; }
    .pill { white-space: normal; font-size: 10px; }
    .tab-btn { flex: 1 1 calc(50% - 6px); font-size: 11.5px; padding: 8px 6px; }
    .stmt-grid { grid-template-columns: 1fr; }
    .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .field-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
</head>
<body>
<div class="shell">
  <header>
    <div class="brand">
      <svg width="36" height="36" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0B0E14" stroke="#1E2534" stroke-width="2" />
        <rect x="14" y="18" width="22" height="7" rx="2" fill="#F8FAFC" />
        <rect x="28" y="39" width="22" height="7" rx="2" fill="#F8FAFC" />
        <rect x="14" y="29" width="36" height="6" rx="2" fill="#D8CBB3" />
        <circle cx="48" cy="21.5" r="3.5" fill="#22C55E" />
        <circle cx="16" cy="42.5" r="3.5" fill="#D8CBB3" />
      </svg>
      <div>
        <h1>Suranyx Ledger Studio</h1>
        <div class="sub">v${safeVersion} · workspace: ${safeWorkspace}</div>
      </div>
    </div>
    <div class="hdr-right">
      <span class="pill">LOCAL ONLY · 0 TELEMETRY · PURE BIGINT</span>
      <button type="button" class="btn" id="theme-toggle" aria-label="Toggle theme">Light Mode</button>
    </div>
  </header>

  <main>
  <nav class="tabs" role="tablist" aria-label="Studio tools">
    <button type="button" class="tab-btn" role="tab" id="tab-check" aria-selected="true" aria-controls="panel-check">Statement Auditor</button>
    <button type="button" class="tab-btn" role="tab" id="tab-scan" aria-selected="false" aria-controls="panel-scan">Code Scanner &amp; Auto-Fix</button>
    <button type="button" class="tab-btn" role="tab" id="tab-ledger" aria-selected="false" aria-controls="panel-ledger">SHA-256 Ledger &amp; Exports</button>
    <button type="button" class="tab-btn" role="tab" id="tab-metrics" aria-selected="false" aria-controls="panel-metrics">SaaS Runway &amp; MRR</button>
    <button type="button" class="tab-btn" role="tab" id="tab-ai" aria-selected="false" aria-controls="panel-ai">AI Guardrail &amp; Global Tax</button>
  </nav>

  <!-- TAB 1: STATEMENT AUDITOR -->
  <section class="panel active" id="panel-check" role="tabpanel" aria-labelledby="tab-check">
    <div class="card">
      <h2>Statement &amp; Export Auditor (<code>check</code>)</h2>
      <p class="hint">Drop a Stripe, PayPal, Wise, Revolut, OFX/QFX, Mercury, Chase, HDFC, or camt.053 file, or test a built-in synthetic sample.</p>
      <div class="dropzone" id="check-dropzone">Drop .csv, .ofx, .qfx, or .xml here — processed strictly in memory on 127.0.0.1</div>
      <div class="btn-row">
        <button type="button" class="btn" id="sample-stripe">Stripe Clean</button>
        <button type="button" class="btn" id="sample-dup">Duplicate + Drift</button>
        <button type="button" class="btn" id="sample-dde">Hostile DDE</button>
        <button type="button" class="btn" id="sample-ofx">OFX Bank</button>
      </div>
      <div class="field-grid">
        <div class="field">
          <label for="check-file-input">Upload Statement File</label>
          <input type="file" id="check-file-input" accept=".csv,.ofx,.qfx,.xml,.txt" class="inp" />
        </div>
        <div class="field">
          <label for="check-filename">Filename Hint</label>
          <input type="text" id="check-filename" class="inp" value="stripe-balance-usd.csv" />
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn primary" id="btn-run-check">Run Strict Audit</button>
        <button type="button" class="btn" id="btn-check-cert">Download SHA-256 HTML Certificate</button>
        <button type="button" class="btn" id="btn-check-copy-md">Copy PR Markdown</button>
        <button type="button" class="btn" id="btn-check-dl-json">Download JSON</button>
      </div>
      <div class="field">
        <label for="check-input">Statement Content (CSV / OFX / XML)</label>
        <textarea id="check-input"></textarea>
      </div>
      <div class="status-line" id="check-cert-status" style="display:none;"></div>
    </div>
    <div class="card" id="check-results-card">
      <div class="kpi-grid" id="check-kpis"></div>
      <div id="check-buckets"></div>
      <div class="table-wrap" id="check-findings"></div>
    </div>
  </section>

  <!-- TAB 2: CODE SCANNER & AUTO-FIX -->
  <section class="panel" id="panel-scan" role="tabpanel" aria-labelledby="tab-scan">
    <div class="card">
      <h2>Deterministic Financial Code Scanner &amp; Safe Auto-Fix (<code>FIN-001</code>..<code>FIN-010</code>)</h2>
      <p class="hint">Scan your local workspace or paste TS/JS/Python/SQL code, preview provably safe deterministic codemods, and export SARIF 2.1.0 or an offline SHA-256 HTML Audit Certificate.</p>
      <div class="btn-row">
        <button type="button" class="btn primary" id="btn-scan-workspace">Scan Local Workspace</button>
        <button type="button" class="btn" id="btn-load-buggy-code">Load Buggy Billing Sample</button>
        <button type="button" class="btn" id="btn-scan-snippet">Scan Pasted Code</button>
        <button type="button" class="btn ok" id="btn-preview-autofix">Preview Safe Auto-Fix Diff</button>
        <button type="button" class="btn" id="btn-scan-cert">Download SHA-256 HTML Certificate</button>
        <button type="button" class="btn" id="btn-scan-dl-sarif">Download SARIF 2.1.0</button>
        <button type="button" class="btn" id="btn-scan-copy-md">Copy Markdown</button>
      </div>
      <div class="field" style="margin-bottom:10px;">
        <label for="scan-filename">Code Filename</label>
        <input type="text" id="scan-filename" class="inp" value="billing.ts" />
      </div>
      <div class="field">
        <label for="scan-input">Source Code Snippet (TS / JS / Python / SQL)</label>
        <textarea id="scan-input"></textarea>
      </div>
      <div class="status-line" id="scan-autofix-status" style="display:none;"></div>
      <div class="diff-box" id="scan-autofix-diff" style="display:none;"></div>
      <div class="status-line" id="scan-cert-status" style="display:none;"></div>
    </div>
    <div class="card">
      <div class="kpi-grid" id="scan-kpis"></div>
      <div class="btn-row" id="scan-rule-badges"></div>
      <div class="table-wrap" id="scan-findings"></div>
    </div>
  </section>

  <!-- TAB 3: SHA-256 LEDGER & EXPORTS -->
  <section class="panel" id="panel-ledger" role="tabpanel" aria-labelledby="tab-ledger">
    <div class="card">
      <h2>SHA-256 Hash-Chained Ledger &amp; Accounting Exports</h2>
      <p class="hint">Every entry is deep-frozen and sealed with synchronous FIPS 180-4 SHA-256. Simulate a 1-cent tamper or export strictly balanced, DDE-neutralized QuickBooks <code>.iif</code> and Xero <code>.csv</code> journals.</p>
      <div class="btn-row">
        <button type="button" class="btn ok" id="btn-ledger-post">+ Post Balanced Entry</button>
        <button type="button" class="btn danger" id="btn-ledger-tamper">Simulate 1-Cent Tamper</button>
        <button type="button" class="btn" id="btn-ledger-reset">Reset Clean Chain</button>
        <button type="button" class="btn primary" id="btn-export-qbo">Download QuickBooks .iif</button>
        <button type="button" class="btn primary" id="btn-export-xero">Download Xero .csv</button>
      </div>
      <div class="status-line" id="ledger-chain-status">Loading chain...</div>
      <div class="status-line" id="ledger-export-status" style="display:none;"></div>
      <pre class="code-out" id="ledger-export-preview" style="display:none;margin-top:8px;"></pre>
    </div>
    <div class="card">
      <div class="stmt-grid" id="ledger-statements"></div>
    </div>
    <div class="card">
      <h2>Immutable Journal Chain</h2>
      <div class="table-wrap" id="ledger-entries-table"></div>
    </div>
  </section>

  <!-- TAB 4: SAAS RUNWAY & MRR -->
  <section class="panel" id="panel-metrics" role="tabpanel" aria-labelledby="tab-metrics">
    <div class="card">
      <h2>Pure-<code>BigInt</code> SaaS Runway, MRR, NRR &amp; Burn Multiple</h2>
      <p class="hint">Zero float drift, zero division-by-zero crashes. Returns exact <code>DEFAULT_ALIVE</code>, <code>HEALTHY</code>, <code>CAUTION</code>, <code>CRITICAL</code>, or <code>DEPLETED</code> status plus <code>INFINITE</code> Quick Ratio on zero churn.</p>
      <div class="btn-row">
        <button type="button" class="btn" id="preset-metrics-healthy">Healthy Growth</button>
        <button type="button" class="btn" id="preset-metrics-alive">Default Alive</button>
        <button type="button" class="btn" id="preset-metrics-critical">Critical Runway</button>
        <button type="button" class="btn primary" id="btn-run-metrics">Calculate Exact Metrics</button>
      </div>
      <div class="field-grid">
        <div class="field">
          <label for="m-currency">Currency</label>
          <select id="m-currency" class="inp">
            <option value="USD">USD ($)</option>
            <option value="EUR">EUR (€)</option>
            <option value="GBP">GBP (£)</option>
            <option value="INR">INR (₹)</option>
            <option value="AED">AED</option>
            <option value="SGD">SGD (S$)</option>
            <option value="JPY">JPY (¥)</option>
          </select>
        </div>
        <div class="field">
          <label for="m-cash">Cash Balance</label>
          <input type="text" id="m-cash" class="inp" value="500000" />
        </div>
        <div class="field">
          <label for="m-burn">Monthly Gross Burn</label>
          <input type="text" id="m-burn" class="inp" value="45000" />
        </div>
        <div class="field">
          <label for="m-rev">Monthly Revenue</label>
          <input type="text" id="m-rev" class="inp" value="15000" />
        </div>
        <div class="field">
          <label for="m-start-mrr">Starting MRR</label>
          <input type="text" id="m-start-mrr" class="inp" value="100000" />
        </div>
        <div class="field">
          <label for="m-new-mrr">New MRR</label>
          <input type="text" id="m-new-mrr" class="inp" value="12000" />
        </div>
        <div class="field">
          <label for="m-exp-mrr">Expansion MRR</label>
          <input type="text" id="m-exp-mrr" class="inp" value="18000" />
        </div>
        <div class="field">
          <label for="m-con-mrr">Contraction MRR</label>
          <input type="text" id="m-con-mrr" class="inp" value="2000" />
        </div>
        <div class="field">
          <label for="m-churn-mrr">Churned MRR</label>
          <input type="text" id="m-churn-mrr" class="inp" value="3000" />
        </div>
      </div>
      <div class="status-line" id="metrics-status">Ready.</div>
    </div>
    <div class="card">
      <div class="kpi-grid" id="metrics-kpis"></div>
    </div>
  </section>

  <!-- TAB 5: AI GUARDRAIL & GLOBAL TAX -->
  <section class="panel" id="panel-ai" role="tabpanel" aria-labelledby="tab-ai">
    <div class="card">
      <h2>LLM Hallucination Catcher (<code>verifyAgentFinancialOutput</code>)</h2>
      <p class="hint">Compare free-text AI output and structured claims against pure-BigInt ground truth. Missing ground truth returns <code>REFUSE_TO_GUESS</code>.</p>
      <div class="field" style="margin-bottom:8px;">
        <label for="ai-agent-text">AI Agent Output Text</label>
        <textarea id="ai-agent-text" style="min-height: 84px;"></textarea>
      </div>
      <div class="btn-row">
        <button type="button" class="btn primary" id="btn-ai-verify">Verify Agent Output</button>
      </div>
      <div class="status-line" id="ai-verdict">Click Verify Agent Output to inspect claims.</div>
      <div class="table-wrap" id="ai-results"></div>
    </div>

    <div class="card">
      <h2>Global Pure-BigInt Tax Estimator &amp; <code>money().allocate()</code> Splitter</h2>
      <div class="field-grid">
        <div class="field">
          <label for="tax-region">Tax Jurisdiction</label>
          <select id="tax-region" class="inp">
            <option value="US">US (2026 Federal)</option>
            <option value="UK">UK (2026-27 + VAT)</option>
            <option value="EU_GLOBAL">EU / Global (VAT Split)</option>
            <option value="IN">India (TY 2026-27)</option>
          </select>
        </div>
        <div class="field">
          <label for="tax-profit">Annual Profit or Gross</label>
          <input type="text" id="tax-profit" class="inp" value="150000" />
        </div>
        <div class="field">
          <label for="alloc-amount">Amount to Allocate</label>
          <input type="text" id="alloc-amount" class="inp" value="$10.00" />
        </div>
        <div class="field">
          <label for="alloc-ratios">Allocation Ratios</label>
          <input type="text" id="alloc-ratios" class="inp" value="1,1,1" />
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn primary" id="btn-run-tax">Compute Exact</button>
      </div>
      <div class="status-line" id="tax-summary">Indicative estimate — verify with a licensed CPA / CA / tax advisor.</div>
      <pre class="code-out" id="tax-output" style="margin-top: 8px;"></pre>
    </div>
  </section>
  </main>
</div>

<script>
(function () {
  var state = {
    fixtures: null,
    lastCheck: null,
    lastScan: null,
    ledgerEntries: [],
    postedExtra: 0,
    tamperIndex: null
  };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  async function postJson(url, body) {
    var res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    return data;
  }

  function downloadFile(name, content, mime) {
    var blob = new Blob([content], { type: mime });
    var a = document.createElement("a");
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
  }

  function addKpi(container, label, value, tone) {
    var box = el("div", "kpi");
    box.appendChild(el("div", "lbl", label));
    box.appendChild(el("div", "val" + (tone ? " " + tone : ""), value));
    container.appendChild(box);
  }

  function makeTable(headers, rows) {
    var tbl = el("table");
    var thead = el("thead");
    var hr = el("tr");
    headers.forEach(function (h) { hr.appendChild(el("th", "", h)); });
    thead.appendChild(hr);
    tbl.appendChild(thead);
    var tbody = el("tbody");
    rows.forEach(function (cols) {
      var tr = el("tr");
      cols.forEach(function (c) {
        if (c && typeof c === "object" && c.nodeType) {
          var td = el("td");
          td.appendChild(c);
          tr.appendChild(td);
        } else {
          tr.appendChild(el("td", "mono", c));
        }
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    return tbl;
  }

  function renderDiff(container, unifiedDiff) {
    clear(container);
    var lines = String(unifiedDiff || "").split("\\n");
    lines.forEach(function (line) {
      var cls = "diff-line";
      if (line.startsWith("+") && !line.startsWith("+++")) cls += " diff-add";
      else if (line.startsWith("-") && !line.startsWith("---")) cls += " diff-del";
      else if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) cls += " diff-hdr";
      container.appendChild(el("div", cls, line));
    });
    container.style.display = "block";
  }

  // Theme toggle (in-memory only)
  var themeBtn = document.getElementById("theme-toggle");
  themeBtn.addEventListener("click", function () {
    var cur = document.documentElement.getAttribute("data-theme") || "dark";
    var next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    themeBtn.textContent = next === "dark" ? "Light Mode" : "Dark Mode";
  });

  // Tab switcher (5 tabs)
  var tabIds = ["check", "scan", "ledger", "metrics", "ai"];
  function selectTab(id) {
    tabIds.forEach(function (t) {
      var btn = document.getElementById("tab-" + t);
      var pnl = document.getElementById("panel-" + t);
      var active = t === id;
      btn.setAttribute("aria-selected", active ? "true" : "false");
      pnl.classList.toggle("active", active);
    });
  }
  tabIds.forEach(function (t) {
    document.getElementById("tab-" + t).addEventListener("click", function () { selectTab(t); });
  });

  // Tab 1: Statement Auditor
  async function runCheck() {
    var content = document.getElementById("check-input").value;
    var filenameHint = document.getElementById("check-filename").value || "statement.csv";
    var data = await postJson("/api/check", { content: content, filenameHint: filenameHint });
    state.lastCheck = data;
    var r = data.report;
    var kpis = document.getElementById("check-kpis");
    clear(kpis);
    addKpi(kpis, "Format", r.detectedFormat, "");
    addKpi(kpis, "Strict Verdict", r.passedStrict ? "PASS" : "FAIL", r.passedStrict ? "ok" : "err");
    addKpi(kpis, "Total Drift", String(r.totalDriftMinor) + "n", String(r.totalDriftMinor) === "0" ? "ok" : "err");
    addKpi(kpis, "Duplicates", String(r.duplicateCharges.length), r.duplicateCharges.length === 0 ? "ok" : "err");
    addKpi(kpis, "Security", String(r.securityScan.ddeThreats.length + r.securityScan.securityErrors.length), (r.securityScan.ddeThreats.length + r.securityScan.securityErrors.length) === 0 ? "ok" : "err");

    var buckets = document.getElementById("check-buckets");
    clear(buckets);
    if (r.currencySummaries.length > 0) {
      var bw = el("div", "table-wrap");
      bw.appendChild(makeTable(
        ["Currency", "Txns", "Inflows", "Outflows", "Fees", "Net Flow"],
        r.currencySummaries.map(function (c) {
          return [c.currency, c.transactionCount, c.formattedInflows, c.formattedOutflows, c.formattedFees, c.formattedNetFlow];
        })
      ));
      buckets.appendChild(bw);
    }

    var findings = document.getElementById("check-findings");
    clear(findings);
    var rows = [];
    r.securityScan.securityErrors.forEach(function (e) { rows.push([el("span", "badge err", "SECURITY"), "-", e]); });
    r.securityScan.ddeThreats.forEach(function (d) { rows.push([el("span", "badge err", "DDE"), "row " + d.row + ":" + d.col, d.reason + " -> " + d.preview]); });
    r.conservationViolations.forEach(function (v) { rows.push([el("span", "badge err", "DRIFT"), v.rowOrRef, v.message]); });
    r.duplicateCharges.forEach(function (d) { rows.push([el("span", "badge warn", "DUP"), "rows " + d.firstRow + "&" + d.duplicateRow, d.formattedAmount + " " + d.description]); });
    if (rows.length === 0) {
      findings.appendChild(el("div", "status-line", "0 violations, 0 duplicates, 0 DDE threats — exact 0n conservation."));
    } else {
      findings.appendChild(makeTable(["Kind", "Ref", "Detail"], rows));
    }
  }

  function showCheckErr(err) {
    var findings = document.getElementById("check-findings");
    clear(findings);
    findings.appendChild(el("div", "status-line", "Error: " + err.message));
  }

  document.getElementById("btn-run-check").addEventListener("click", function () { runCheck().catch(showCheckErr); });
  document.getElementById("btn-check-cert").addEventListener("click", function () {
    var content = document.getElementById("check-input").value;
    var filenameHint = document.getElementById("check-filename").value || "statement.csv";
    var st = document.getElementById("check-cert-status");
    postJson("/api/certificate", { kind: "check", content: content, filenameHint: filenameHint })
      .then(function (data) {
        st.style.display = "block";
        st.style.color = data.verified ? "var(--ok)" : "var(--err)";
        st.textContent = "Certificate sealed & verified=" + data.verified + " (SHA-256: " + String(data.sha256 || "").slice(0, 16) + "...)";
        downloadFile(data.filename, data.html, "text/html; charset=utf-8");
      })
      .catch(function (err) {
        st.style.display = "block";
        st.style.color = "var(--err)";
        st.textContent = "Certificate error: " + err.message;
      });
  });
  document.getElementById("btn-check-copy-md").addEventListener("click", function () {
    if (state.lastCheck) copyText(state.lastCheck.markdown);
  });
  document.getElementById("btn-check-dl-json").addEventListener("click", function () {
    if (state.lastCheck) downloadFile("suranyx-check-report.json", JSON.stringify(state.lastCheck.report, null, 2), "application/json");
  });

  function loadStatementSample(key) {
    if (!state.fixtures) return;
    var s = state.fixtures.statementSamples[key];
    document.getElementById("check-filename").value = s.filename;
    document.getElementById("check-input").value = s.content;
    runCheck().catch(showCheckErr);
  }
  document.getElementById("sample-stripe").addEventListener("click", function () { loadStatementSample("stripeClean"); });
  document.getElementById("sample-dup").addEventListener("click", function () { loadStatementSample("duplicateAndDrift"); });
  document.getElementById("sample-dde").addEventListener("click", function () { loadStatementSample("hostileDde"); });
  document.getElementById("sample-ofx").addEventListener("click", function () { loadStatementSample("ofxBank"); });

  var dz = document.getElementById("check-dropzone");
  dz.addEventListener("dragover", function (e) { e.preventDefault(); dz.classList.add("drag"); });
  dz.addEventListener("dragleave", function () { dz.classList.remove("drag"); });
  dz.addEventListener("drop", function (e) {
    e.preventDefault(); dz.classList.remove("drag");
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      document.getElementById("check-filename").value = file.name;
      document.getElementById("check-input").value = String(reader.result || "");
      runCheck().catch(showCheckErr);
    };
    reader.readAsText(file);
  });
  document.getElementById("check-file-input").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      document.getElementById("check-filename").value = file.name;
      document.getElementById("check-input").value = String(reader.result || "");
      runCheck().catch(showCheckErr);
    };
    reader.readAsText(file);
  });

  // Tab 2: Code Scanner & Auto-Fix
  function renderScan(data) {
    state.lastScan = data;
    var r = data.report;
    var kpis = document.getElementById("scan-kpis");
    clear(kpis);
    addKpi(kpis, "Files Scanned", String(r.filesScanned), "");
    addKpi(kpis, "Strict Verdict", r.passedStrict ? "PASS" : "FAIL", r.passedStrict ? "ok" : "err");
    addKpi(kpis, "Errors", String(r.errorCount), r.errorCount === 0 ? "ok" : "err");
    addKpi(kpis, "Warnings", String(r.warningCount), r.warningCount === 0 ? "ok" : "");
    addKpi(kpis, "Suppressed", String(r.suppressedCount), "");

    var badges = document.getElementById("scan-rule-badges");
    clear(badges);
    Object.keys(r.byRule).sort().forEach(function (k) {
      badges.appendChild(el("span", "badge warn", k + ": " + r.byRule[k]));
    });

    var wrap = document.getElementById("scan-findings");
    clear(wrap);
    if (r.findings.length === 0) {
      wrap.appendChild(el("div", "status-line", "0 financial engineering bugs detected."));
      return;
    }
    wrap.appendChild(makeTable(
      ["Location", "Severity", "Rule", "Finding & Fix"],
      r.findings.map(function (f) {
        return [
          f.filePath + ":" + f.line + ":" + f.column,
          el("span", "badge " + (f.severity === "error" ? "err" : "warn"), f.severity.toUpperCase()),
          f.ruleId,
          f.message + " — Fix: " + f.fix
        ];
      })
    ));
  }

  document.getElementById("btn-scan-workspace").addEventListener("click", function () {
    postJson("/api/scan-workspace", {}).then(renderScan).catch(function (err) {
      var w = document.getElementById("scan-findings"); clear(w); w.appendChild(el("div", "status-line", "Error: " + err.message));
    });
  });
  document.getElementById("btn-load-buggy-code").addEventListener("click", function () {
    if (!state.fixtures) return;
    var f = state.fixtures.codeSamples.files[0];
    document.getElementById("scan-filename").value = f.filePath;
    document.getElementById("scan-input").value = f.content;
    postJson("/api/scan", { files: state.fixtures.codeSamples.files }).then(renderScan).catch(function () {});
  });
  document.getElementById("btn-scan-snippet").addEventListener("click", function () {
    var content = document.getElementById("scan-input").value;
    var filePath = document.getElementById("scan-filename").value || "snippet.ts";
    postJson("/api/scan", { files: [{ filePath: filePath, content: content }] }).then(renderScan).catch(function () {});
  });
  document.getElementById("btn-preview-autofix").addEventListener("click", function () {
    var source = document.getElementById("scan-input").value;
    var filePath = document.getElementById("scan-filename").value || "snippet.ts";
    var st = document.getElementById("scan-autofix-status");
    var diffBox = document.getElementById("scan-autofix-diff");
    postJson("/api/autofix", { source: source, filePath: filePath })
      .then(function (data) {
        st.style.display = "block";
        st.style.color = data.appliedCount > 0 ? "var(--ok)" : "var(--warn)";
        st.textContent = "Auto-Fix Preview: applied=" + data.appliedCount + " · manual=" + data.manualFindings.length + " · remaining=" + data.remainingFindings.length;
        if (data.unifiedDiff) {
          renderDiff(diffBox, data.unifiedDiff);
        } else {
          clear(diffBox);
          diffBox.appendChild(el("div", "diff-line", "No provably safe codemod applicable (review manual findings below)."));
          diffBox.style.display = "block";
        }
      })
      .catch(function (err) {
        st.style.display = "block";
        st.style.color = "var(--err)";
        st.textContent = "Auto-Fix error: " + err.message;
      });
  });
  document.getElementById("btn-scan-cert").addEventListener("click", function () {
    var content = document.getElementById("scan-input").value;
    var filePath = document.getElementById("scan-filename").value || "snippet.ts";
    var st = document.getElementById("scan-cert-status");
    postJson("/api/certificate", { kind: "scan", files: [{ filePath: filePath, content: content }] })
      .then(function (data) {
        st.style.display = "block";
        st.style.color = data.verified ? "var(--ok)" : "var(--err)";
        st.textContent = "Scan certificate verified=" + data.verified + " (SHA-256: " + String(data.sha256 || "").slice(0, 16) + "...)";
        downloadFile(data.filename, data.html, "text/html; charset=utf-8");
      })
      .catch(function (err) {
        st.style.display = "block";
        st.style.color = "var(--err)";
        st.textContent = "Certificate error: " + err.message;
      });
  });
  document.getElementById("btn-scan-dl-sarif").addEventListener("click", function () {
    if (state.lastScan) downloadFile("suranyx-scan.sarif", state.lastScan.sarif, "application/sarif+json");
  });
  document.getElementById("btn-scan-copy-md").addEventListener("click", function () {
    if (state.lastScan) copyText(state.lastScan.markdown);
  });

  // Tab 3: SHA-256 Ledger & Exports
  async function evaluateLedger() {
    var payload = { currency: "USD", entries: state.ledgerEntries };
    if (state.tamperIndex !== null) {
      payload.tamperEntryIndex = state.tamperIndex;
      payload.tamperDeltaMinor = "1";
    }
    var data = await postJson("/api/ledger/evaluate", payload);
    var st = document.getElementById("ledger-chain-status");
    if (data.chain.valid) {
      st.textContent = "CHAIN VALID · " + data.chain.checkedCount + " BLOCKS · HEAD " + String(data.chain.headHash).slice(0, 16) + "...";
      st.style.color = "var(--ok)";
    } else {
      st.textContent = "TAMPER DETECTED AT BLOCK #" + data.chain.brokenAtSeq + " (index=" + data.chain.brokenAtIndex + ") · " + data.chain.reason;
      st.style.color = "var(--err)";
    }

    var grid = document.getElementById("ledger-statements");
    clear(grid);
    var tbCard = el("div", "card"); tbCard.appendChild(el("h2", "", "Trial Balance (drift=" + data.trialBalance.driftMinor + "n)"));
    var tbWrap = el("div", "table-wrap");
    tbWrap.appendChild(makeTable(["Account", "Debits", "Credits"], data.trialBalance.rows.map(function (r) {
      return [r.accountCode + " " + r.accountName, r.formattedDebits, r.formattedCredits];
    })));
    tbCard.appendChild(tbWrap);
    var pnlCard = el("div", "card"); pnlCard.appendChild(el("h2", "", "Income Statement (Net " + data.incomeStatement.formattedNetIncome + ")"));
    var pnlWrap = el("div", "table-wrap");
    pnlWrap.appendChild(makeTable(["Line", "Amount"], [
      ["Revenue", data.incomeStatement.formattedTotalRevenue],
      ["Expenses", data.incomeStatement.formattedTotalExpenses],
      ["Net Income", data.incomeStatement.formattedNetIncome]
    ]));
    pnlCard.appendChild(pnlWrap);
    var bsCard = el("div", "card"); bsCard.appendChild(el("h2", "", "Balance Sheet (drift=" + data.balanceSheet.driftMinor + "n)"));
    var bsWrap = el("div", "table-wrap");
    bsWrap.appendChild(makeTable(["Section", "Amount"], [
      ["Assets", data.balanceSheet.formattedTotalAssets],
      ["Liabilities", data.balanceSheet.formattedTotalLiabilities],
      ["Base Equity", data.balanceSheet.formattedBaseEquity],
      ["Retained Earnings", data.balanceSheet.formattedRetainedEarnings],
      ["Liabilities + Equity", data.balanceSheet.formattedTotalLiabilitiesAndEquity]
    ]));
    bsCard.appendChild(bsWrap);
    grid.appendChild(tbCard); grid.appendChild(pnlCard); grid.appendChild(bsCard);

    var tblWrap = document.getElementById("ledger-entries-table");
    clear(tblWrap);
    tblWrap.appendChild(makeTable(
      ["#", "Key", "Description", "SHA-256"],
      data.entries.map(function (e) {
        return [String(e.seq), e.idempotencyKey, e.description, String(e.entryHash).slice(0, 14) + "..."];
      })
    ));
  }

  function exportLedger(format) {
    var st = document.getElementById("ledger-export-status");
    var pre = document.getElementById("ledger-export-preview");
    postJson("/api/ledger/export", { format: format, currency: "USD", entries: state.ledgerEntries })
      .then(function (data) {
        st.style.display = "block";
        st.style.color = "var(--ok)";
        st.textContent = "Exported " + data.filename + " (" + data.entryCount + " balanced entries, 0n drift, DDE-safe)";
        pre.style.display = "block";
        pre.textContent = data.content;
        downloadFile(data.filename, data.content, data.mimeType);
      })
      .catch(function (err) {
        st.style.display = "block";
        st.style.color = "var(--err)";
        st.textContent = "Export error: " + err.message;
      });
  }

  document.getElementById("btn-ledger-post").addEventListener("click", function () {
    state.postedExtra += 1;
    state.tamperIndex = null;
    state.ledgerEntries.push({
      idempotencyKey: "extra-rev-" + state.postedExtra,
      postedAtIso: "2026-12-24T12:00:00Z",
      description: "Consulting invoice #" + state.postedExtra,
      lines: [
        { accountCode: "1000", accountName: "Operating Bank", accountType: "ASSET", side: "DEBIT", amountMinor: "50000", currency: "USD" },
        { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: "50000", currency: "USD" }
      ]
    });
    evaluateLedger().catch(function () {});
  });
  document.getElementById("btn-ledger-tamper").addEventListener("click", function () {
    state.tamperIndex = 1;
    evaluateLedger().catch(function () {});
  });
  document.getElementById("btn-ledger-reset").addEventListener("click", function () {
    state.tamperIndex = null;
    state.postedExtra = 0;
    if (state.fixtures) {
      state.ledgerEntries = state.fixtures.ledgerEntries.slice();
    }
    evaluateLedger().catch(function () {});
  });
  document.getElementById("btn-export-qbo").addEventListener("click", function () { exportLedger("qbo-iif"); });
  document.getElementById("btn-export-xero").addEventListener("click", function () { exportLedger("xero-csv"); });

  // Tab 4: SaaS Runway & MRR
  function applyMetricsPreset(key) {
    if (!state.fixtures || !state.fixtures.saasMetricsPresets) return;
    var p = state.fixtures.saasMetricsPresets[key];
    if (!p) return;
    document.getElementById("m-currency").value = p.currency;
    document.getElementById("m-cash").value = p.cashBalance;
    document.getElementById("m-burn").value = p.monthlyGrossBurn;
    document.getElementById("m-rev").value = p.monthlyRevenue;
    document.getElementById("m-start-mrr").value = p.startingMrr;
    document.getElementById("m-new-mrr").value = p.newMrr;
    document.getElementById("m-exp-mrr").value = p.expansionMrr;
    document.getElementById("m-con-mrr").value = p.contractionMrr;
    document.getElementById("m-churn-mrr").value = p.churnedMrr;
    runMetrics().catch(function () {});
  }

  async function runMetrics() {
    var payload = {
      currency: document.getElementById("m-currency").value,
      cashBalance: document.getElementById("m-cash").value,
      monthlyGrossBurn: document.getElementById("m-burn").value,
      monthlyRevenue: document.getElementById("m-rev").value,
      startingMrr: document.getElementById("m-start-mrr").value,
      newMrr: document.getElementById("m-new-mrr").value,
      expansionMrr: document.getElementById("m-exp-mrr").value,
      contractionMrr: document.getElementById("m-con-mrr").value,
      churnedMrr: document.getElementById("m-churn-mrr").value
    };
    var data = await postJson("/api/metrics", payload);
    var rw = data.runway;
    var g = data.growth;
    var st = document.getElementById("metrics-status");
    var tone = (rw.status === "DEFAULT_ALIVE" || rw.status === "HEALTHY") ? "ok" : (rw.status === "CAUTION" ? "warn" : "err");
    st.style.color = tone === "ok" ? "var(--ok)" : (tone === "warn" ? "var(--warn)" : "var(--err)");
    st.textContent = "Status: " + rw.status + " · Runway: " + rw.runwayLabel + (rw.burnMultipleLabel ? " · Burn Multiple: " + rw.burnMultipleLabel : "");

    var kpis = document.getElementById("metrics-kpis");
    clear(kpis);
    addKpi(kpis, "Runway Status", rw.status, tone);
    addKpi(kpis, "Cash Runway", rw.runwayLabel, tone);
    addKpi(kpis, "Net Burn / Mo", rw.isProfitable ? ("+" + rw.formatted.monthlyNetSurplus + " surplus") : rw.formatted.monthlyNetBurn, rw.isProfitable ? "ok" : "");
    addKpi(kpis, "Burn Multiple", rw.burnMultipleLabel || "N/A", "");
    if (g) {
      addKpi(kpis, "Ending MRR", g.formatted.endingMrr, "");
      addKpi(kpis, "Ending ARR", g.formatted.endingArr, "");
      addKpi(kpis, "NRR", g.formatted.nrr || "N/A", "");
      addKpi(kpis, "GRR (cap 100%)", g.formatted.grr || "N/A", "");
      addKpi(kpis, "Gross MRR Churn", g.formatted.grossMrrChurn || "N/A", "");
      addKpi(kpis, "Quick Ratio", g.quickRatioLabel, g.quickRatioLabel === "INFINITE" ? "ok" : "");
    }
  }

  document.getElementById("preset-metrics-healthy").addEventListener("click", function () { applyMetricsPreset("healthy"); });
  document.getElementById("preset-metrics-alive").addEventListener("click", function () { applyMetricsPreset("defaultAlive"); });
  document.getElementById("preset-metrics-critical").addEventListener("click", function () { applyMetricsPreset("critical"); });
  document.getElementById("btn-run-metrics").addEventListener("click", function () {
    runMetrics().catch(function (err) {
      var st = document.getElementById("metrics-status");
      st.style.color = "var(--err)";
      st.textContent = "Metrics error: " + err.message;
    });
  });

  // Tab 5: AI Guardrail & Global Tax
  async function runGuardrail() {
    var agentText = document.getElementById("ai-agent-text").value;
    var gt = state.fixtures ? state.fixtures.guardrailSample.groundTruth : {};
    var claims = state.fixtures ? state.fixtures.guardrailSample.claims : [];
    var data = await postJson("/api/guardrail", {
      agentText: agentText,
      groundTruthFacts: gt,
      claims: claims
    });
    var vEl = document.getElementById("ai-verdict");
    vEl.textContent = data.summary;
    vEl.style.color = data.verified ? "var(--ok)" : "var(--err)";
    var wrap = document.getElementById("ai-results");
    clear(wrap);
    wrap.appendChild(makeTable(
      ["Label", "Verdict", "Claimed", "Drift", "Reason"],
      data.results.map(function (r) {
        return [
          r.label,
          el("span", "badge " + (r.verdict === "VERIFIED" ? "ok" : (r.verdict === "DRIFT_DETECTED" ? "err" : "warn")), r.verdict),
          r.claimedRaw || "-",
          r.driftMinor !== undefined ? r.driftMinor + "n" : "-",
          r.reason
        ];
      })
    ));
  }
  document.getElementById("btn-ai-verify").addEventListener("click", function () { runGuardrail().catch(function () {}); });

  async function runTax() {
    var jurisdiction = document.getElementById("tax-region").value;
    var profit = document.getElementById("tax-profit").value || "150000";
    var allocateAmount = document.getElementById("alloc-amount").value || "$10.00";
    var ratiosRaw = (document.getElementById("alloc-ratios").value || "1,1,1").split(",").map(function (s) { return parseInt(s.trim(), 10); }).filter(function (n) { return n >= 0; });
    var data = await postJson("/api/tax", {
      jurisdiction: jurisdiction,
      profit: profit,
      allocateAmount: allocateAmount,
      allocateRatios: ratiosRaw.length > 0 ? ratiosRaw : [1, 1, 1]
    });
    document.getElementById("tax-summary").textContent =
      (data.disclaimer || "Indicative estimate") + (data.allocation ? " · Split: " + data.allocation.parts.join(" + ") : "");
    document.getElementById("tax-output").textContent = JSON.stringify(data, null, 2);
  }
  document.getElementById("btn-run-tax").addEventListener("click", function () { runTax().catch(function (err) {
    document.getElementById("tax-output").textContent = "Error: " + err.message;
  }); });

  // Bootstrap fixtures
  fetch("/api/fixtures")
    .then(function (r) { return r.json(); })
    .then(function (fx) {
      state.fixtures = fx;
      document.getElementById("check-filename").value = fx.statementSamples.stripeClean.filename;
      document.getElementById("check-input").value = fx.statementSamples.stripeClean.content;
      document.getElementById("scan-filename").value = fx.codeSamples.files[0].filePath;
      document.getElementById("scan-input").value = fx.codeSamples.files[0].content;
      state.ledgerEntries = fx.ledgerEntries.slice();
      document.getElementById("ai-agent-text").value = fx.guardrailSample.agentText;
      return Promise.all([runCheck(), evaluateLedger(), runMetrics()]);
    })
    .catch(function () {});
})();
</script>
</body>
</html>`;
}
