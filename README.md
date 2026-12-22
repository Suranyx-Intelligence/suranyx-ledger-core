<p align="center">
  <img src="./assets/hero-banner.svg" alt="@suranyx/ledger-core — Zero-dependency pure-BigInt financial engine" width="100%" />
</p>

<p align="center">
  <a href="./.github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-Node%2020%20%7C%2022-0B0E14?style=flat-square" alt="CI Node 20 and 22" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-2563EB?style=flat-square" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/math-pure%20BigInt-0F172A?style=flat-square" alt="Pure BigInt" />
  <img src="https://img.shields.io/badge/tests-217%20passed-16A34A?style=flat-square" alt="217 Tests Passed" />
</p>

<p align="center">
  <strong>Zero-dependency pure-<code>BigInt</code> financial ingestion, hostile-file parser firewall, <code>O(N)</code> 3-way reconciliation (10,000 rows in 187.43 ms), Excel DDE shield, and a browser-safe Income-tax Act 2025 engine.</strong>
</p>

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger CLI benchmark and Tax Year 2026-27 optimizer output" width="100%" />
</p>

---

## Why `@suranyx/ledger-core`?

| Capability | `@suranyx/ledger-core` | Native JS `Number` | `decimal.js` / `dinero.js` | Custom CSV Scripts |
|---|---|---|---|---|
| Floating-point drift | **`0n` (pure `BigInt` minor units)** | IEEE-754 binary noise | Safe, but higher memory/bundle | Usually float bugs |
| Runtime npm dependencies | **`0`** | `0` | `1+` | Usually `papaparse` / XML libs |
| Global + Indian bank CSVs (Mercury, Wise, Chase, HDFC, ICICI, SBI, Kotak, Axis) | **Built-in auto-detect** | None | None | Fragile per-bank hacks |
| Gateways & ERP/Tax (Stripe, Razorpay, Cashfree, Tally XML `&#4;`, GSTR-2B, IMS, `camt.053`, `MT940`, OFX, QBO, Xero, SAF-T) | **Built-in** | None | None | Months of maintenance |
| `O(N)` 3-Way Reconciler (`10,000` rows) | **`187.43 ms` (`53,353 rows/sec`)** | DIY | DIY | Usually `O(N^2)` |
| Hostile-file guards + Excel DDE shield (ASCII + full-width Unicode + bidi) | **Built-in** | None | None | Rarely handled |
| Tamper-evident canonical SHA-256 manifest | **Built-in** | DIY | None | None |
| Browser-safe Tax Year 2026–27 (Income-tax Act, 2025) engine (`./tax`) | **Built-in (`0` `node:*`, `0` `Math.*`)** | None | None | Often float-broken |

---

## Measured Benchmark (`node dist/cli.js bench`)

Exact verbatim output measured on Windows, Node.js, zero runtime dependencies:

- **Rows processed:** `10,000` (**`5,000` bank + `4,500` books + `500` GST**)
- **Elapsed time:** **`187.43 ms`** (**`53,353 rows/sec`**)
- **Matched count:** `4,500` | **Findings emitted:** `5,025`
- **Conservation drift:** **`0n`** (`EXACT ZERO DRIFT`)
- **Float vs. `BigInt` (`3,000` fractional rows + `18%` GST):**
  - JS `Number` float (unrounded IEEE-754 accumulation): `38012.5199999998` (`abs divergence = 3.4800000002` vs. statutory line-item half-up rounding)
  - Pure `BigInt` (line-item half-up minor units): **`38016.00`** (`drift = 0n`)
- **Standalone test suite:** **`217 passed / 0 failed / 0 skipped`** (`5` suites, `5.70s`)

---

## 30-Second CLI Quickstart

```bash
# 1. Synthetic multi-currency (USD/INR) + DDE shield + 4-way Entity Optimizer
npx suranyx-ledger demo

# 2. Exact 10,000-row (5,000 bank + 4,500 books + 500 GST) O(N) benchmark + Float vs BigInt proof
npx suranyx-ledger bench --rows 10000

# 3. Tax Year 2026-27 (Income-tax Act, 2025) CLI calculator
npx suranyx-ledger tax --revenue 4500000 --expenses 800000 --mode entity
npx suranyx-ledger tax --mode individual --income 1210000 --salaried false
npx suranyx-ledger tax --mode corporate --profit 5000000
npx suranyx-ledger tax --mode advance --tax 450000

# 4. Reconcile local bank CSV + Tally XML + GSTR-2B JSON -> DDE-safe CSV + SHA-256 manifest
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

## Included Formats & Security Guards

- **Global Banks:** Mercury (US), Wise Business (Multi-Currency), Chase Business (`MM/DD/YYYY`), ISO 20022 `camt.053`, SWIFT `MT940`, OFX/QFX, QuickBooks (CSV/`.IIF`), Xero CSV, OECD SAF-T
- **India Banks & ERPs:** HDFC, ICICI, SBI, Kotak, Axis, generic preamble/full-month CSVs, TallyPrime XML/JSON (`&#4;` control-char sanitizer), Zoho Books, Busy, Marg, Vyapar
- **Gateways & Tax Portals:** Stripe, Razorpay, Cashfree, GSTR-2B (`b2b`/`b2ba`/`cdnr`/`cdnra`/`impg`/`impgsez`), GST IMS, GSTR-1/3B, Form 168 / legacy Form 26AS, Challan 281
- **Hostile-File Firewall:** 4 MB CSV/PDF cap, 25k rows, 64 cols, 32 XML depth, `DOCTYPE`/`ENTITY`/`SYSTEM`/`PUBLIC` XXE blocking, ZIP expansion caps, prompt-injection narration flagging, ASCII + Unicode full-width + bidi DDE neutralization.
- **Tax Subpath (`./tax`):** New vs Old Regime (`₹12L` Sec 157 rebate & marginal relief, NRI exclusion), capital gains, Presumptive Sec 58 (`44AD`/`44ADA`), Corporate Sec 200 (`22%`) / Sec 201 (`15%`) / Normal + **Finance Act 2026 `14%` MAT**, LLP Sec 40(b)/194T/AMT, 4-Way Entity Optimizer, Advance Tax `234B`/`234C` (Rule 119A), GST Rule 88A waterfall.

---

## Contributing & Community Roadmap

Adding a bank CSV adapter takes ~40 lines of pure-`BigInt` TypeScript — see [CONTRIBUTING.md](./CONTRIBUTING.md). High-impact PRs welcome for **Revolut Business, Brex, Airwallex, Federal Bank, IndusInd, IDFC First, US LLC vs S-Corp (`/tax-us`), and UK Ltd (`/tax-uk`)**.

## Disclaimer & License

All tax calculations are marked **`Indicative — Needs CA Review`** for planning and verification — not legal, audit, or tax-filing advice.

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
