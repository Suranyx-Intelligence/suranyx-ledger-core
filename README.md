<p align="center">
  <img src="./assets/hero-banner.svg" alt="@suranyx/ledger-core — Zero-dependency pure-BigInt double-entry ledger, reconciler, CLI and MCP server" width="100%" />
</p>

<p align="center">
  <a href="./.github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-Node%2020%20%7C%2022-0B0E14?style=flat-square" alt="CI Node 20 and 22" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-2563EB?style=flat-square" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/MCP-Ready%20(6%20Tools)-7C3AED?style=flat-square" alt="MCP Server Ready" />
  <img src="https://img.shields.io/badge/math-pure%20BigInt-0F172A?style=flat-square" alt="Pure BigInt" />
  <img src="https://img.shields.io/badge/tests-256%20passed-16A34A?style=flat-square" alt="256 Tests Passed" />
  <a href="https://codespaces.new/Suranyx-Intelligence/suranyx-ledger-core"><img src="https://img.shields.io/badge/Open%20in-Codespaces-1F2937?style=flat-square" alt="Open in GitHub Codespaces" /></a>
  <a href="https://suranyx-intelligence.github.io/suranyx-ledger-core/"><img src="https://img.shields.io/badge/Live-Playground-0B0E14?style=flat-square" alt="Live Browser Playground" /></a>
</p>

<p align="center">
  <strong>Stop AI Agents &amp; IEEE-754 Floats From Hallucinating Money.</strong><br />
  Zero-dependency pure-<code>BigInt</code> double-entry ledger (<code>./ledger</code>), hostile-file parser firewall, <code>O(N)</code> 3-way reconciliation (<code>10,000</code> rows in <code>251.69 ms</code>), Excel DDE CI gate (<code>audit-csv</code>), browser-safe Income-tax Act 2025 engine (<code>./tax</code>), and a 6-tool stdio MCP server (<code>./mcp</code>) for Claude Code, Cursor, Windsurf &amp; Antigravity.
</p>

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger CLI benchmark, DDE audit gate, Tax Year 2026-27 optimizer, and 6-tool MCP output" width="100%" />
</p>

---

## 30-Second Developer Toolkit

```bash
# 1. Start zero-dep stdio MCP server (Claude Code / Cursor / Windsurf / Antigravity)
npx -y @suranyx/ledger-core mcp

# 2. Inspect any bank CSV, Tally XML, GSTR-2B JSON, camt.053, MT940 or OFX (pipe to jq!)
npx @suranyx/ledger-core inspect examples/samples/mercury-usd.csv --json

# 3. CI/CD Excel DDE formula-injection security gate (exit code 1 on threats)
npx @suranyx/ledger-core audit-csv examples/samples/hostile-dde.csv --strict

# 4. Run 10,000-row O(N) benchmark (5,000 bank + 4,500 books + 500 GST) + Float vs BigInt proof
npx @suranyx/ledger-core bench

# 5. Pure-BigInt Tax Year 2026–27 (Income-tax Act, 2025) 4-way Entity Optimizer
npx @suranyx/ledger-core tax --revenue 4500000 --expenses 800000 --mode entity
```

### 1-Line MCP Config (Claude Desktop, Cursor, Windsurf, Antigravity)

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

| MCP Tool | Purpose |
|---|---|
| `parse_money_exact` | Parses messy global/Indian strings (`"₹(45,000.00)"`, `"$1,234.56"`, `"1.5e4"`) into exact `BigInt` minor units. |
| `verify_double_entry_journal` | Validates agent-proposed journal entries (`debits === credits` per ISO-4217 currency) and seals valid entries with SHA-256. |
| `reconcile_three_way` | Ingests bank CSV + books + optional GSTR-2B JSON and runs `O(N)` 3-way reconciliation with `0n` drift. |
| `sanitize_csv_dde` | Neutralizes ASCII, zero-width, bidi & full-width Unicode Excel DDE formula payloads. |
| `calculate_tax_2026` | Tax Year 2026–27 Entity Optimizer, Individual New vs Old (Sec 157), Corporate Sec 200 vs `14%` MAT, and Advance Tax `234B`/`234C` (`Indicative — Needs CA Review`). |
| `verify_audit_manifest` | Builds or verifies canonical JSON `SHA-256` tamper-evident digests. |

---

## Browser-Safe Immutable Double-Entry Ledger (`@suranyx/ledger-core/ledger`)

Zero `node:*` imports. Zero `Math.*`. Runs identically in Node.js, browsers, Cloudflare Workers, Vercel Edge, Deno, and Bun:

```ts
import { createLedger, fromJsonSnapshot } from "@suranyx/ledger-core/ledger";

const ledger = createLedger();
ledger.defineAccount({ code: "1000", name: "Cash INR", type: "ASSET", currency: "INR" });
ledger.defineAccount({ code: "4000", name: "SaaS Revenue", type: "REVENUE", currency: "INR" });

ledger.postEntry({
  idempotencyKey: "inv-2026-01",
  postedAtIso: "2026-10-01T10:00:00+05:30",
  description: "Client retainer",
  lines: [
    { accountCode: "1000", side: "DEBIT", amountMinor: 100_000_00n, currency: "INR" },
    { accountCode: "4000", side: "CREDIT", amountMinor: 100_000_00n, currency: "INR" },
  ],
});

const restored = fromJsonSnapshot(ledger.toJsonString()); // BigInt-safe JSON round-trip
console.log(restored.getTrialBalance().isBalanced);      // true (driftMinor === 0n)
```

*(Need SHA-256 tamper-evident hash chaining in Node.js? Pass `{ hashFn: computeSha256Hex }` and verify via `verifyLedgerChainSha256(ledger.listEntries())`.)*

---

## Fork & Add Your Bank Adapter in 2 Minutes

```bash
git clone https://github.com/Suranyx-Intelligence/suranyx-ledger-core.git
cd suranyx-ledger-core
npm ci && npm run build && npm test

# Scaffold adapter, unit test & synthetic sample CSV in 1 second:
npm run new:adapter revolut-business -- --out src/adapters/bank
```

- Open the **zero-backend browser playground** at [`docs/playground/index.html`](./docs/playground/index.html) (or enable GitHub Pages to host it automatically via `.github/workflows/pages.yml`).
- Explore [`ARCHITECTURE.md`](./ARCHITECTURE.md), runnable recipes in [`examples/`](./examples/), and synthetic sample files in [`examples/samples/`](./examples/samples/).

---

## Head-to-Head Comparison

| Capability | `@suranyx/ledger-core` | Native JS `Number` | `decimal.js` / `dinero.js` | LLM Raw Math |
|---|---|---|---|---|
| Floating-point / rounding drift | **`0n` (pure `BigInt`)** | IEEE-754 noise | Safe, heavier bundle | Hallucinates totals |
| Runtime npm dependencies | **`0`** | `0` | `1+` | External API + tokens |
| Immutable Double-Entry Ledger (`./ledger`) | **Built-in (hash-chainable)** | DIY | DIY | None |
| Built-in MCP stdio server (`./mcp`) | **6 tools** | None | None | N/A |
| Everyday CLI (`inspect`, `audit-csv`, `init-adapter`, `bench`, `tax`) | **Built-in** | None | None | None |
| Global + India parsers (Mercury, Wise, Chase, Stripe, Razorpay, `camt.053`, `MT940`, OFX, QBO, Xero, SAF-T, HDFC/ICICI/SBI/Kotak/Axis, Tally XML, GSTR-2B) | **Built-in** | None | None | Truncates / misreads |
| `O(N)` 3-Way Reconciler (`10,000` rows) | **`251.69 ms` (`39,731 rows/sec`)** | DIY | DIY | Fails context limits |
| Hostile-file guards + Excel DDE shield (ASCII + full-width + bidi) | **Built-in (CI exit `1`)** | None | None | Rarely caught |
| Browser-safe Tax Year 2026–27 engine (`./tax`) | **Built-in (`0` `node:*`, `0` `Math.*`)** | None | None | Stale / hallucinated |

---

## Measured Benchmark (`node dist/cli.js bench`)

- **Rows processed:** `10,000` (**`5,000` bank + `4,500` books + `500` GST**)
- **Elapsed time:** **`251.69 ms`** (**`39,731 rows/sec`**; elapsed ms varies by host CPU) | **Matched:** `4,500` | **Findings:** `5,025`
- **Conservation drift:** **`0n`** (`EXACT ZERO DRIFT`)
- **Float vs. `BigInt` (`3,000` fractional rows + `18%` GST):**
  - JS `Number` float: `38012.5199999998` (`abs drift = 3.4800000002` vs. statutory line-item half-up rounding)
  - Pure `BigInt`: **`38016.00`** (`drift = 0n`)
- **Test suite:** **`256 passed / 0 failed / 0 skipped`** (`7` files: golden, global banks, tax, reconciler, double-entry ledger, MCP stdio, CLI)

---

## Open-Core Ecosystem

`@suranyx/ledger-core` is **MIT-licensed and free forever** with zero runtime dependencies. For teams that want a hosted, read-only workspace on top of the exact same pure-`BigInt` kernel:

| Edition | Pricing | Document Quota | Included Capabilities |
|---|---|---|---|
| **MIT Core** (`@suranyx/ledger-core`) | `₹0` / Free Forever (MIT) | Unlimited local | Double-entry `./ledger`, global & India parsers, `O(N)` reconciler, DDE CI gate, `./tax` engine, 6-tool `./mcp` stdio server |
| **Hosted Starter** (`app.suranyx.com`) | `₹0` / Free Forever | `5 docs/day` (`40/mo` fair-use) | Hosted read-only Ledger Core, cash balance walk, basic 3-way match, standalone tax calculator, 1-click delete |
| **Growth** *(7-day no-card free trial)* | `₹499/mo` or `₹4,999/yr` | `20 docs/day` (`300/mo`) | 13-week cash runway stress simulator, Decision Intelligence (AR, TDS, FX, hiring), SURA multilingual copilot, DDE-safe exports |
| **Pro / Scale** | `₹1,499/mo` | `50 docs/day` (`1,000/mo`) | CA Audit View, canonical SHA-256 working papers, multi-entity workspaces |
| **CA Practice** | `₹2,999/mo` | `100 docs/day` (`2,500/mo`) | `15` isolated client vaults and firm-branded audit packs |

Try without signup: [Interactive Demo](https://app.suranyx.com/demo) · [Tax Year 2026–27 Calculator](https://app.suranyx.com/tax-calculator) · [Plans & Specs](https://app.suranyx.com/pricing)

## Disclaimer & License

All tax calculations are marked **`Indicative — Needs CA Review`** for planning and verification — not legal, audit, or tax-filing advice.

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
