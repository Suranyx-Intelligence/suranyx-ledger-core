<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-wordmark-light.svg" />
    <img src="./assets/logo-wordmark-dark.svg" alt="@suranyx/ledger-core" height="58" />
  </picture>
</p>

<p align="center">
  <img src="./assets/hero-banner.svg" alt="JS Number Float drift vs @suranyx/ledger-core pure-BigInt 0n drift" width="100%" />
</p>

<p align="center">
  <a href="./.github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-Node%2020%20%7C%2022-0B0E14?style=flat-square" alt="CI Node 20 and 22" /></a>
  <a href="https://www.npmjs.com/package/@suranyx/ledger-core"><img src="https://img.shields.io/badge/npm-v0.1.0-D8CBB3?style=flat-square&labelColor=0B0E14" alt="npm v0.1.0" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square&labelColor=0B0E14" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-22C55E?style=flat-square&labelColor=0B0E14" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/MCP-7%20Tools-D8CBB3?style=flat-square&labelColor=0B0E14" alt="7-Tool MCP Server" />
  <img src="https://img.shields.io/badge/math-pure%20BigInt-F8FAFC?style=flat-square&labelColor=0B0E14" alt="Pure BigInt" />
  <img src="https://img.shields.io/badge/currencies-7%20ISO--4217-D8CBB3?style=flat-square&labelColor=0B0E14" alt="7 Currencies" />
  <a href="https://codespaces.new/Suranyx-Intelligence/suranyx-ledger-core"><img src="https://img.shields.io/badge/Open%20in-Codespaces-1E1E1C?style=flat-square" alt="Open in GitHub Codespaces" /></a>
  <a href="https://suranyx-intelligence.github.io/suranyx-ledger-core/"><img src="https://img.shields.io/badge/Live-Playground-0B0E14?style=flat-square&labelColor=22C55E" alt="Live Browser Playground" /></a>
</p>

<p align="center">
  <strong>Deterministic Financial Math, Double-Entry Ledger &amp; 7-Tool MCP Server for AI Agents — Zero Dependencies, Zero Float Drift.</strong>
</p>

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger benchmark, US global tax estimator, and DDE security gate output" width="100%" />
</p>

---

## 15-Second Copy-Paste Toolkit

### AI Agents (Cursor · Claude Code · Windsurf · Antigravity)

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

### Global CLI Dev Tool

```bash
npx -y @suranyx/ledger-core bench
npx -y @suranyx/ledger-core inspect examples/samples/mercury-usd.csv --json
npx -y @suranyx/ledger-core audit-csv examples/samples/hostile-dde.csv --strict
npx -y @suranyx/ledger-core tax --region US --profit 150000
npx -y @suranyx/ledger-core tax --region UK --profit 120000
npx -y @suranyx/ledger-core tax --region EU_GLOBAL --gross 99.99 --vat-bps 2000 --currency EUR
npx -y @suranyx/ledger-core init-adapter revolut --out src/adapters/bank
```

### TypeScript Subpath Exports

| Subpath | Runtime | Contents |
|---|---|---|
| `@suranyx/ledger-core` | Node `>=20` | Parsers, `O(N)` 3-way reconciler, DDE shield, SHA-256 audit manifests, ledger, global & India engines |
| `@suranyx/ledger-core/ledger` | **Browser / Edge / Node** | Immutable double-entry ledger (`0` `node:*`, `0` `Math.*`, hash-chainable) |
| `@suranyx/ledger-core/global` | **Browser / Edge / Node** | `7` ISO-4217 currencies (`USD`, `EUR`, `GBP`, `INR`, `AED`, `SGD`, `JPY`) + `US` / `UK` / `EU_GLOBAL` / `IN` tax & VAT engine |
| `@suranyx/ledger-core/tax` | **Browser / Edge / Node** | Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) pure-`BigInt` engine |
| `@suranyx/ledger-core/mcp` | Node `>=20` | Zero-dependency JSON-RPC 2.0 stdio **7-Tool MCP Server** |

---

## 7 Deterministic Pure-`BigInt` MCP Tools

| MCP Tool | Purpose |
|---|---|
| `parse_money_exact` | Parses messy global/Indian strings (`"S$499.99"`, `"₹(45,000.00)"`, `"$1,234.56"`, `"1.5e4"`) into exact `BigInt` minor units. |
| `verify_double_entry_journal` | Validates agent-proposed journal entries (`Σ Debits === Σ Credits` per ISO-4217 currency) and seals valid entries with SHA-256. |
| `reconcile_three_way` | Ingests bank CSV + books + optional GSTR-2B JSON and runs `O(N)` 3-way reconciliation with `0n` drift. |
| `sanitize_csv_dde` | Neutralizes ASCII, zero-width, bidi & full-width Unicode Excel DDE formula payloads. |
| `calculate_tax_2026` | India Tax Year 2026–27 Entity Optimizer, New vs Old (Sec 157), Corporate Sec 200 vs `14%` MAT, and Advance Tax `234B`/`234C`. |
| `calculate_global_tax_and_vat` | **`US`** (LLC vs S-Corp vs C-Corp + quarterly `0n` sum), **`UK`** (Sole Trader vs Ltd `3/200` marginal relief + `£90k` VAT), **`EU_GLOBAL`** (UAE `9%`, SG `17%`, EU VAT splitter), and **`IN`**. |
| `verify_audit_manifest` | Builds or verifies canonical JSON `SHA-256` tamper-evident audit manifests. |

---

## Global Currency & Tax Quick Example (`@suranyx/ledger-core/global`)

```ts
import {
  convertCurrencyMinorScaled1e6,
  evaluateGlobalTaxScenario,
  formatMoneyMinorExact,
  splitTaxInclusiveOrExclusiveMinor,
} from "@suranyx/ledger-core/global";

const jpy = convertCurrencyMinorScaled1e6(10_000n, "USD", "JPY", 150_500_000n);
console.log(formatMoneyMinorExact(jpy, "JPY")); // "¥15,050"

const vat = splitTaxInclusiveOrExclusiveMinor({
  amountMinor: 9_999n,
  currency: "EUR",
  rateBps: 2_000n,
  taxMode: "INCLUSIVE",
});
console.log(vat.formattedNet, "+", vat.formattedTax, "=", vat.formattedGross); // exact 0n drift

const uk = evaluateGlobalTaxScenario({ jurisdiction: "UK", netProfitPence: 12_000_000n });
console.log(uk.jurisdiction === "UK" && uk.vatRegistrationRequired); // true (>= £90,000)
```

---

## Fork & Contribute

```bash
git clone https://github.com/Suranyx-Intelligence/suranyx-ledger-core.git
cd suranyx-ledger-core
npm ci && npm run build && npm test
npm run new:adapter revolut-business -- --out src/adapters/bank
```

Try the zero-backend [Live Playground](https://suranyx-intelligence.github.io/suranyx-ledger-core/), read [`ARCHITECTURE.md`](./ARCHITECTURE.md), or run `npx tsx examples/01..05`.

---

## Open-Core Ecosystem

| Edition | Pricing | Document Quota | Highlights |
|---|---|---|---|
| **`@suranyx/ledger-core`** *(MIT Open Source)* | Free Forever (MIT) | Unlimited local | `./ledger`, `./global` (`7` currencies, `4` tax regions), `./tax`, `O(N)` reconciler, DDE CI gate, `7`-tool `./mcp` |
| **Starter** ([`app.suranyx.com`](https://app.suranyx.com)) | Free Forever | `5 docs/day` · `40/mo` | Hosted Ledger Core, cash balance walk, basic 3-way match, standalone tax calculator, 1-click delete *(Suranyx Plugin & MCP Suite excluded)* |
| **Growth** *(7-Day No-Card Free Trial)* | `₹499/mo` (`~$6/mo` indicative) | `20 docs/day` · `300/mo` | **Suranyx Plugin & MCP Suite**, 13-Week Stress Simulator, Decision Intelligence, SURA Copilot, Global + India Tax Planner |
| **Pro / Scale** | `₹1,499/mo` (`~$18/mo` indicative) | `50 docs/day` · `1,000/mo` | CA Audit View, canonical SHA-256 working papers, multi-entity workspaces |
| **CA Practice** | `₹2,999/mo` (`~$36/mo` indicative) | `100 docs/day` · `2,500/mo` | `15` isolated client vaults and firm-branded audit packs |

Explore without signup: [Interactive Demo](https://app.suranyx.com/demo) · [Global Tax Calculator](https://app.suranyx.com/tax-calculator) · [Pricing & Specs](https://app.suranyx.com/pricing)

## Disclaimer & License

All tax and VAT/GST outputs carry the notice **`Indicative estimate — verify with a licensed CPA / CA / tax advisor`** (`Indicative — Needs CA Review`).

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
