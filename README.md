<p align="center">
  <img src="./assets/hero-banner.svg" alt="@suranyx/ledger-core — Zero-dependency pure-BigInt financial engine and MCP server" width="100%" />
</p>

<p align="center">
  <a href="./.github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-Node%2020%20%7C%2022-0B0E14?style=flat-square" alt="CI Node 20 and 22" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-2563EB?style=flat-square" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/MCP-Ready%20(5%20Tools)-7C3AED?style=flat-square" alt="MCP Server Ready" />
  <img src="https://img.shields.io/badge/math-pure%20BigInt-0F172A?style=flat-square" alt="Pure BigInt" />
  <img src="https://img.shields.io/badge/tests-231%20passed-16A34A?style=flat-square" alt="231 Tests Passed" />
</p>

<p align="center">
  <strong>Stop AI Agents &amp; IEEE-754 Floats From Hallucinating Money.</strong><br />
  Zero-dependency pure-<code>BigInt</code> ingestion, hostile-file parser firewall, <code>O(N)</code> 3-way reconciliation (<code>10,000</code> rows in <code>187.43 ms</code>), Excel DDE shield, browser-safe Income-tax Act 2025 engine, and a built-in stdio MCP server for Claude Code, Cursor, Antigravity &amp; OpenAI Agents.
</p>

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger CLI benchmark, Tax Year 2026-27 optimizer, and MCP stdio output" width="100%" />
</p>

---

## 1-Line MCP Setup (Claude Desktop, Cursor, Antigravity)

Add `@suranyx/ledger-core` as a zero-dependency local stdio MCP server so AI agents compute exact integer money math instead of guessing:

```json
{
  "mcpServers": {
    "suranyx-ledger": {
      "command": "npx",
      "args": ["-y", "@suranyx/ledger-core", "mcp"]
    }
  }
}
```

### 5 Built-In Deterministic MCP Tools
| Tool | Purpose |
|---|---|
| `parse_money_exact` | Parses messy global/Indian strings (`"₹(45,000.00)"`, `"$1,234.56"`, `"1.5e4"`) into exact `BigInt` minor units. |
| `reconcile_three_way` | Ingests bank CSV (`Mercury`, `Wise`, `Chase`, `HDFC`/`ICICI`/`SBI`, `camt.053`, `MT940`, `OFX`) + books (`Tally XML`, `Zoho`, `QBO`, `Xero`, `Stripe`, `Razorpay`) + optional `GSTR-2B` JSON with `0n` conservation. |
| `sanitize_csv_dde` | Neutralizes Excel/Sheets DDE formula injection (`=CMD`, `+1+1`, `@SUM`, full-width `＝HYPERLINK`, zero-width & bidi obfuscation). |
| `calculate_tax_2026` | Pure-`BigInt` Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026): Entity Optimizer, Individual New vs Old (Sec 157 marginal relief), Corporate Sec 200 vs `14%` MAT, and Advance Tax `234B`/`234C` (`Indicative — Needs CA Review`). |
| `verify_audit_manifest` | Builds or verifies canonical JSON `SHA-256` tamper-evident digests over CSV audit exports. |

*(Strictly read-only & local over stdio using `node:readline` — zero network calls, zero telemetry, zero stdout pollution. Also importable programmatically via `@suranyx/ledger-core/mcp`.)*

---

## Why `@suranyx/ledger-core`?

| Capability | `@suranyx/ledger-core` | Native JS `Number` | `decimal.js` / `dinero.js` | LLM Raw Math |
|---|---|---|---|---|
| Floating-point / rounding drift | **`0n` (pure `BigInt` minor units)** | IEEE-754 binary noise | Safe, higher bundle weight | Frequently hallucinates totals |
| Runtime npm dependencies | **`0`** | `0` | `1+` | External API + tokens |
| Built-in MCP stdio server | **5 tools (`./mcp`)** | None | None | N/A |
| Global + Indian bank CSVs (Mercury, Wise, Chase, HDFC, ICICI, SBI, Kotak, Axis) | **Built-in auto-detect** | None | None | Fragile prompt parsing |
| Gateways, ERP & Tax (Stripe, Razorpay, Cashfree, Tally XML `&#4;`, GSTR-2B, IMS, `camt.053`, `MT940`, OFX, QBO, Xero, SAF-T) | **Built-in** | None | None | Truncates / misreads rows |
| `O(N)` 3-Way Reconciler (`10,000` rows) | **`187.43 ms` (`53,353 rows/sec`)** | DIY | DIY | Fails context limits |
| Hostile-file guards + Excel DDE shield (ASCII + full-width Unicode + bidi) | **Built-in** | None | None | Rarely caught |
| Tamper-evident canonical SHA-256 manifest | **Built-in** | DIY | None | Non-deterministic |
| Browser-safe Tax Year 2026–27 engine (`./tax`) | **Built-in (`0` `node:*`, `0` `Math.*`)** | None | None | Stale / hallucinated slabs |

---

## Measured Benchmark (`node dist/cli.js bench`)

Measured on Windows, Node.js, zero runtime dependencies (run `npx suranyx-ledger bench --rows 10000` to reproduce on your machine):

- **Rows processed:** `10,000` (**`5,000` bank + `4,500` books + `500` GST**)
- **Elapsed time:** **`187.43 ms`** idle (**`53,353 rows/sec`**; `212.04 ms` typical warm run)
- **Matched count:** `4,500` | **Findings emitted:** `5,025`
- **Conservation drift:** **`0n`** (`EXACT ZERO DRIFT`)
- **Float vs. `BigInt` (`3,000` fractional rows + `18%` GST):**
  - JS `Number` float (unrounded IEEE-754 accumulation): `38012.5199999998` (`abs drift = 3.4800000002` vs. statutory line-item half-up rounding)
  - Pure `BigInt` (line-item half-up minor units): **`38016.00`** (`drift = 0n`)
- **Standalone test suite:** **`231 passed / 0 failed / 0 skipped`** (`6` suites incl. MCP stdio subprocess + global bank adapters)

---

## 30-Second CLI Quickstart

```bash
# 1. Start zero-dep MCP server over stdio (Claude Code / Cursor / Antigravity)
npx -y @suranyx/ledger-core mcp

# 2. Synthetic multi-currency (USD/INR) + DDE shield + 4-way Entity Optimizer
npx suranyx-ledger demo

# 3. Exact 10,000-row (5,000 bank + 4,500 books + 500 GST) O(N) benchmark + Float vs BigInt proof
npx suranyx-ledger bench --rows 10000

# 4. Tax Year 2026-27 (Income-tax Act, 2025) CLI calculator
npx suranyx-ledger tax --revenue 4500000 --expenses 800000 --mode entity
npx suranyx-ledger tax --mode individual --income 1210000 --salaried false
npx suranyx-ledger tax --mode corporate --profit 5000000
npx suranyx-ledger tax --mode advance --tax 450000

# 5. Reconcile local bank CSV + Tally XML + GSTR-2B JSON -> DDE-safe CSV + SHA-256 manifest
npx suranyx-ledger reconcile --bank bank.csv --books tally.xml --gst gstr2b.json --out audit.csv
```

---

## 3 Copy-Paste TypeScript Recipes

### Recipe 1: Parse Mercury, Wise Multi-Currency & Chase Business CSVs

```ts
import { ingestFinancialDocument, reconcileThreeWay } from "@suranyx/ledger-core";

const mercury = ingestFinancialDocument(mercuryCsv, { fileName: "mercury-usd.csv" }); // USD cents, skips Pending/Failed
const wise = ingestFinancialDocument(wiseCsv, { fileName: "wise-multi.csv" });       // Native USD/EUR/GBP/INR/SGD per row
const chase = ingestFinancialDocument(chaseCsv, { fileName: "chase-us.csv" });       // MM/DD/YYYY auto-detected

const report = reconcileThreeWay({ bundles: [mercury, wise, chase] });
console.log(report.currencyList); // Isolated per ISO-4217 currency — zero cross-currency addition
```

### Recipe 2: Reconcile Indian Bank + Tally XML + GSTR-2B -> DDE-Safe Audit Pack

```ts
import {
  ingestFinancialDocument,
  reconcileThreeWay,
  sanitizeCsvTextCell,
  serializeRfc4180Csv,
  buildAuditManifest,
  verifyAuditManifestDigest,
} from "@suranyx/ledger-core";

const report = reconcileThreeWay({
  bundles: [
    ingestFinancialDocument(hdfcCsv, { fileName: "hdfc.csv" }),
    ingestFinancialDocument(tallyXml, { fileName: "daybook.xml" }),
    ingestFinancialDocument(gstr2bJson, { fileName: "gstr2b.json" }),
  ],
  includeMatchedFindings: true,
});
const csv = serializeRfc4180Csv(
  ["Leg", "Kind", "Note"],
  report.findings.map((f) => [f.leg, f.kind, sanitizeCsvTextCell(f.title)])
);
const manifest = buildAuditManifest({ csvText: csv, rowCount: report.findings.length, conservationPassed: true, currencyBuckets: report.currencyList, generatedAtIst: "2026-12-22" });
console.log(verifyAuditManifestDigest(manifest)); // true
```

### Recipe 3: Browser-Safe Tax Year 2026–27 Engine (`@suranyx/ledger-core/tax`)

Zero `node:*` imports. Zero `Math.*`. Safe in React, Vite, Next.js Client Components, Cloudflare Workers, and Deno.

```ts
import {
  calculateIndividualTaxComparison,
  compareEntityStructures,
  formatInrPaise,
} from "@suranyx/ledger-core/tax";

const ind = calculateIndividualTaxComparison({ otherIncomePaise: 12_10_000_00n, isResident: true, isSalaried: false });
console.log(formatInrPaise(ind.newRegime.totalTaxPaise)); // "₹10,400.00" (exact Sec 157 marginal relief)

const opt = compareEntityStructures({ annualGrossRevenuePaise: 45_00_000_00n, annualBusinessExpensesPaise: 8_00_000_00n, category: "PROFESSION" });
console.log(opt.bestStructureId); // "PROP_PRESUMPTIVE_SEC58"
```

---

## Global Bank & Tax Adapter Roadmap (PRs Welcome)

| Adapter / Module | Status | Notes |
|---|---|---|
| Mercury (US), Wise Business (Multi-Currency), Chase Business (`MM/DD/YYYY`) | **Built-in** | Exact integer cents, status filtering, per-row ISO-4217 |
| ISO 20022 `camt.053`, SWIFT `MT940`, OFX/QFX, QBO/IIF, Xero, OECD SAF-T | **Built-in** | Zero external XML/CSV packages |
| HDFC, ICICI, SBI, Kotak, Axis, TallyPrime XML (`&#4;`), Zoho Books, GSTR-2B, IMS, Form 168 | **Built-in** | Preamble/Total skip, `b2ba`/`cdnr`/`cdnra`/`impg`/`impgsez` |
| Stripe, Razorpay, Cashfree | **Built-in** | Fee + GST ITC reconciliation |
| Revolut Business, Brex, Airwallex, PayPal Activity | **Open (`good first issue`)** | ~40 lines of pure-`BigInt` TS |
| US LLC vs S-Corp (`./tax-us`), UK Ltd Salary/Dividend (`./tax-uk`) | **Open (`good first issue`)** | Browser-safe pure-`BigInt` subpaths |

## Hostile-File Firewall & Disclaimer

- **Limits:** 4 MB CSV/PDF cap, 25k rows, 64 cols, 32 XML depth, `DOCTYPE`/`ENTITY`/`SYSTEM`/`PUBLIC` XXE blocking, ZIP expansion caps, prompt-injection narration flagging, ASCII + Unicode full-width + bidi DDE neutralization.
- **Tax Disclaimer:** All tax calculations are marked **`Indicative — Needs CA Review`** for planning and verification — not legal, audit, or tax-filing advice.

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
