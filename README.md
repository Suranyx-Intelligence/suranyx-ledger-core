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
  <a href="https://www.npmjs.com/package/@suranyx/ledger-core"><img src="https://img.shields.io/badge/npm-v0.3.0-D8CBB3?style=flat-square&labelColor=0B0E14" alt="npm" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square&labelColor=0B0E14" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-22C55E?style=flat-square&labelColor=0B0E14" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/MCP-10%20Tools-D8CBB3?style=flat-square&labelColor=0B0E14" alt="10-Tool MCP Server" />
  <img src="https://img.shields.io/badge/Skills-10%20MIT-D8CBB3?style=flat-square&labelColor=0B0E14" alt="10 Agent Skills" />
  <img src="https://img.shields.io/badge/Studio-Local%20Zero--Telemetry-F8FAFC?style=flat-square&labelColor=0B0E14" alt="Local Studio" />
  <img src="https://img.shields.io/badge/Scanner-FIN--001..010%20SARIF-D8CBB3?style=flat-square&labelColor=0B0E14" alt="Code Scanner" />
  <a href="https://suranyx-intelligence.github.io/suranyx-ledger-core/"><img src="https://img.shields.io/badge/Live-Playground-0B0E14?style=flat-square&labelColor=22C55E" alt="Live Browser Playground" /></a>
</p>

<p align="center">
  <strong>The zero-dependency Financial Engineering toolkit for TypeScript &amp; AI agents — pure-<code>BigInt</code> <code>money()</code>, SHA-256 double-entry ledger, <code>FIN-001..010</code> code scanner, local visual Studio, 10-tool MCP server &amp; 10 Agent Skills.</strong>
</p>

---

## 4 Instant Zero-Install Commands

```bash
# 1. Catch float money bugs, mutable ledger SQL & missing Stripe idempotency in your repo
npx -y @suranyx/ledger-core scan . --strict

# 2. Launch the 100% local, zero-account visual Studio (Statement Auditor + Ledger + Scanner + Tax)
npx -y @suranyx/ledger-core studio

# 3. Audit any Stripe, PayPal, Wise, Revolut, or OFX/QFX export in 2 seconds
npx -y @suranyx/ledger-core check ./stripe-payouts.csv --strict

# 4. Upgrade Claude Code, Cursor, Windsurf, Codex & Antigravity (10 MCP tools + 10 MIT Skills)
npx -y @suranyx/ledger-core init-agent
npx skills add Suranyx-Intelligence/suranyx-ledger-core
```

Try all 5 tools right in your browser with zero backend: **[Open the 5-Tab Live Playground](https://suranyx-intelligence.github.io/suranyx-ledger-core/)**

---

## Why Developers Star `@suranyx/ledger-core`

| Capability | `@suranyx/ledger-core` | JS `Number` / Float | Dinero.js | Stripe-Only Helpers |
|---|:-:|:-:|:-:|:-:|
| Zero Float Drift (`0n` pure `BigInt`) | Yes | No | Partial | No |
| Odd-Cent Penny Allocation (`.allocate()`) | Yes | No | Yes | No |
| SHA-256 Hash-Chained Ledger + Balance Sheet | Yes | No | No | No |
| Code Bug Scanner (`FIN-001..010` + SARIF 2.1.0) | Yes | No | No | No |
| Local Visual Studio (`npx ... studio`) | Yes | No | No | No |
| 10-Tool MCP Server + `./ai` Hallucination Catcher | Yes | No | No | No |
| 10 Bundled MIT Agent Skills (`npx skills add`) | Yes | No | No | No |
| Runtime Dependencies | **`0`** | `0` | `>= 0` | `> 0` |

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger scan, check --strict, and bench real measured output" width="100%" />
</p>

---

## 5-Second TypeScript Snippets

### Fluent `money()` Penny-Exact Allocation (`@suranyx/ledger-core/money`)

```ts
import { money } from "@suranyx/ledger-core/money";

const parts = money("$10.00").allocate([1, 1, 1]);
console.log(parts.map((p) => p.format())); // ["$3.34", "$3.33", "$3.33"] (sum === $10.00, 0n drift)
console.log(money("₹1,000.00").percentage(18).format()); // "₹180.00"
```

### AI Agent Financial Guardrail SDK (`@suranyx/ledger-core/ai`)

```ts
import {
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
  verifyAgentFinancialOutput,
} from "@suranyx/ledger-core/ai";

// Catch a 1-cent LLM hallucination before sending to a customer
const audit = verifyAgentFinancialOutput({
  agentText: "Subtotal is $100.00, tax is $18.00, and total is $118.01.",
  groundTruth: { subtotal: "$100.00", tax: "$18.00", total: "$118.00" },
});
console.log(audit.verdict); // "DRIFT_DETECTED" (driftMinor: "1")

// Zero-dep drop-in tools for every major AI SDK (10 deterministic tools)
const openai = toOpenAITools();
const anthropic = toAnthropicTools();
const gemini = toGeminiTools();
const vercel = toVercelAITools();
```

### Immutable SHA-256 Hash-Chained Ledger (`@suranyx/ledger-core/ledger`)

```ts
import { HashChainedLedger, generateBalanceSheet } from "@suranyx/ledger-core/ledger";

const ledger = new HashChainedLedger();
ledger.post({
  idempotencyKey: "seed-1",
  postedAtIso: "2026-12-01T09:00:00Z",
  description: "Founder equity",
  lines: [
    { accountCode: "1000", accountName: "Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 500_000n, currency: "USD" },
    { accountCode: "3000", accountName: "Equity", accountType: "EQUITY", side: "CREDIT", amountMinor: 500_000n, currency: "USD" },
  ],
});
console.log(ledger.verifyChain().valid); // true (synchronous FIPS 180-4 SHA-256, zero node:crypto)
console.log(generateBalanceSheet(ledger.getEntries(), "USD").driftMinor); // 0n
```

### Deterministic Financial Code Scanner (`@suranyx/ledger-core/scan`)

```ts
import { formatScanReportSarif, scanFinancialFiles } from "@suranyx/ledger-core/scan";

const report = scanFinancialFiles([{ filePath: "billing.ts", content: "const total = price * 1.18;\n" }]);
console.log(report.passedStrict, report.byRule); // false { "FIN-001": 1 }
const sarifJson = formatScanReportSarif(report); // SARIF 2.1.0 for GitHub Code Scanning
```

### Universal Statement Auditor (`@suranyx/ledger-core/check`)

```ts
import { auditFinancialFileContent } from "@suranyx/ledger-core/check";

const audit = auditFinancialFileContent(stripeCsvText, "stripe-balance-usd.csv");
console.log(audit.detectedFormat, audit.passedStrict, audit.totalDriftMinor); // "stripe-balance" true 0n
```

### Global Currency, Tax &amp; VAT Engine (`@suranyx/ledger-core/global` · `./tax`)

```ts
import {
  convertCurrencyMinorScaled1e6,
  evaluateGlobalTaxScenario,
  formatMoneyMinorExact,
  splitTaxInclusiveOrExclusiveMinor,
} from "@suranyx/ledger-core/global";
import { compareEntityStructures } from "@suranyx/ledger-core/tax";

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

const inPlan = compareEntityStructures({
  annualGrossRevenuePaise: 450_000_000n,
  annualBusinessExpensesPaise: 80_000_000n,
  category: "PROFESSION",
  digitalReceiptsPercentBps: 10_000n,
});
console.log(inPlan.bestStructureId); // "PROP_PRESUMPTIVE_SEC58"
```

---

## GitHub Action (`action.yml`) — Upload SARIF 2.1.0 to Code Scanning

Drop this into `.github/workflows/financial-audit.yml` to block floating-point money bugs, mutable ledger SQL, and missing payment idempotency keys on every pull request:

```yaml
name: Financial Code Audit
on: [pull_request, push]

permissions:
  contents: read
  security-events: write

jobs:
  suranyx-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: Suranyx-Intelligence/suranyx-ledger-core@main
        with:
          path: "."
          strict: "true"
          sarif-file: "suranyx-financial-scan.sarif"
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: "suranyx-financial-scan.sarif"
```

---

## 10 ESM Subpaths

| Subpath | Runtime | Contents |
|---|---|---|
| `@suranyx/ledger-core` | Node `>=20` | Full bundle: bank/ERP/GST parsers, `O(N)` 3-way reconciler, DDE shield, SHA-256 manifests, `./scan`, `./money`, `./ledger`, `./ai`, `./check`, `./global`, `./tax` |
| `@suranyx/ledger-core/studio` | Node `>=20` | Zero-account localhost visual Studio (`127.0.0.1` bound, DNS-rebinding &amp; XSS shielded, zero telemetry) |
| `@suranyx/ledger-core/scan` | **Browser / Edge / Node** | Deterministic `FIN-001..010` static code bug scanner &amp; SARIF 2.1.0 formatter (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/money` | **Browser / Edge / Node** | Fluent `money("$10.00").allocate([1, 1, 1])` value object (`0` `node:*`, `0` `Math.*`, `0n` drift) |
| `@suranyx/ledger-core/ledger` | **Browser / Edge / Node** | Pure-TS SHA-256 `HashChainedLedger`, Trial Balance, Income Statement &amp; Balance Sheet (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/ai` | **Browser / Edge / Node** | `verifyAgentFinancialOutput()` + zero-dep tool compilers for OpenAI, Anthropic, Gemini &amp; Vercel AI SDK (`10` tools) |
| `@suranyx/ledger-core/check` | **Browser / Edge / Node** | Universal file auditor &amp; OFX/QFX 1.x/2.x parser (`Stripe`, `PayPal`, `Wise`, `Revolut`, `OFX/QFX`, `Mercury`, `Chase`, `HDFC`, `camt.053`) |
| `@suranyx/ledger-core/global` | **Browser / Edge / Node** | `7` ISO-4217 currencies (`USD`, `EUR`, `GBP`, `INR`, `AED`, `SGD`, `JPY`) + `US` / `UK` / `EU_GLOBAL` / `IN` tax &amp; VAT engine |
| `@suranyx/ledger-core/tax` | **Browser / Edge / Node** | Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) pure-`BigInt` engine |
| `@suranyx/ledger-core/mcp` | Node `>=20` | Zero-dependency JSON-RPC 2.0 stdio **10-Tool MCP Server** (incl. `scan_financial_code`) |

---

## 10 Bundled MIT Agent Skills (`skills/*/SKILL.md`)

Install across 77+ coding agents (Claude Code, Cursor, Windsurf, Codex, Gemini CLI, Antigravity):

```bash
npx skills add Suranyx-Intelligence/suranyx-ledger-core
# or auto-sync directly from node_modules after npm install:
npx skills sync
```

| Skill | Focus |
|---|---|
| `zero-float-financial-math` | Pure-`BigInt` minor units, half-up/half-even rounding &amp; odd-cent allocation |
| `double-entry-ledger-architecture` | Immutable journals, SHA-256 hash chains, contra reversals &amp; live statements |
| `ai-agent-financial-guardrails` | 10-tool MCP workflow, `verifyAgentFinancialOutput()` &amp; refusal gates |
| `financial-csv-dde-security` | Excel/Sheets formula injection shielding &amp; safe RFC-4180 CSV export |
| `stripe-billing-and-idempotency` | SaaS proration, marketplace splits, negative refunds &amp; idempotency keys |
| `multi-currency-fx-and-treasury` | ISO-4217 bucket isolation, `1e6`-scaled FX &amp; zero-decimal `JPY` handling |
| `global-tax-vat-and-gst-engine` | `US`, `UK`, `EU_GLOBAL` &amp; `IN` pure-`BigInt` tax and inclusive VAT splits |
| `immutable-financial-sql-schema` | PostgreSQL `BIGINT` / SQLite `INTEGER` DDL, append-only triggers &amp; `GROUP BY currency` |
| `financial-code-review-and-ci-gates` | `FIN-001..010` triage, SARIF 2.1.0 uploads &amp; strict PR checks |
| `payment-reconciliation-and-ofx-parsing` | Stripe, PayPal, Wise, Revolut, OFX/QFX 1.x/2.x XXE guards &amp; 3-way match |

---

## Production Starter Recipes (`recipes/`)

All 4 templates pass `npx -y @suranyx/ledger-core scan recipes --strict` with **`0` findings**:

- [`recipes/stripe-proration-and-marketplace-split.ts`](./recipes/stripe-proration-and-marketplace-split.ts) — SaaS proration, odd-cent 3-way marketplace split (`$99.97`), deterministic idempotency keys &amp; contra refund reversal
- [`recipes/ai-refund-agent-guardrail.ts`](./recipes/ai-refund-agent-guardrail.ts) — LLM refund-bot middleware blocking hallucinations (`DRIFT_DETECTED`) &amp; unbacked claims (`REFUSE_TO_GUESS`)
- [`recipes/immutable-ledger-postgres.sql`](./recipes/immutable-ledger-postgres.sql) — Append-only PostgreSQL `BIGINT` schema with immutability triggers &amp; `GROUP BY currency` view
- [`recipes/immutable-ledger-sqlite.sql`](./recipes/immutable-ledger-sqlite.sql) — Local-first SQLite WAL `INTEGER` schema with `RAISE(ABORT)` immutability triggers

See [`recipes/README.md`](./recipes/README.md) for copy-paste commands.

---

## Reproducible Benchmarks (`BENCHMARKS.md`)

Measured locally on Node.js `v24.13.0` (`npm run bench:all` / `npm run bench`):

- **Float vs `BigInt` (`10,000` rows, `+18% GST`):** `6.52 ms` (`1,533,789/s`) — `BigInt` `0n` vs Float `11.5999999980`
- **SHA-256 Ledger &amp; Statements (`1,000` balanced entries + verify + TB/P&amp;L/BS):** `140.72 ms` (`7,106/s`) — `drift=0n`
- **Statement Auditor (`200` Stripe CSV + OFX audits):** `80.19 ms` (`2,494/s`) — `drift=0n`
- **Code Bug Scanner (`100` TS files + SARIF 2.1.0):** `19.92 ms` (`5,020/s`) — `40` findings caught
- **`O(N)` 3-Way Reconciler (`10,000` rows = `5,000` bank + `4,500` books + `500` GST):** `216.10 ms` (`46,274 rows/sec`) — `drift=0n`

Full tables and reproduction steps: [`BENCHMARKS.md`](./BENCHMARKS.md).

---

## Fork &amp; Contribute

```bash
git clone https://github.com/Suranyx-Intelligence/suranyx-ledger-core.git
cd suranyx-ledger-core
npm ci && npm run build && npm test
npm run new:adapter revolut-business -- --out src/adapters/bank
```

Try the zero-backend [5-Tab Live Playground](https://suranyx-intelligence.github.io/suranyx-ledger-core/), read [`ARCHITECTURE.md`](./ARCHITECTURE.md), or run `npx tsx examples/01..11`.

Governance: [`ROADMAP.md`](./ROADMAP.md) · [`SECURITY.md`](./SECURITY.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md)

---

## Open-Core Ecosystem

| Edition | Pricing | Document Quota | Highlights |
|---|---|---|---|
| **`@suranyx/ledger-core`** *(MIT Open Source)* | Free Forever (MIT) | Unlimited local | `./studio`, `./scan`, `./money`, `./ledger`, `./ai`, `./check`, `./global`, `./tax`, `10`-tool `./mcp`, `10` Agent Skills |
| **Starter** ([`app.suranyx.com`](https://app.suranyx.com)) | Free Forever | `5 docs/day` · `40/mo` | Hosted Ledger Core, cash balance walk, basic 3-way match, standalone tax calculator, 1-click delete *(Suranyx Plugin &amp; MCP Suite excluded)* |
| **Growth** *(7-Day No-Card Trial)* | `₹499/mo` (`~$6/mo` indicative) | `20 docs/day` · `300/mo` | **Suranyx Plugin &amp; MCP Suite**, 13-Week Stress Simulator, Decision Intelligence, SURA Copilot, Global + India Tax Planner |
| **Pro / Scale** | `₹1,499/mo` (`~$18/mo` indicative) | `50 docs/day` · `1,000/mo` | CA Audit View, canonical SHA-256 working papers, multi-entity workspaces |
| **CA Practice** | `₹2,999/mo` (`~$36/mo` indicative) | `100 docs/day` · `2,500/mo` | `15` isolated client vaults and firm-branded audit packs |

Explore without signup: [Interactive Demo](https://app.suranyx.com/demo) · [Global Tax Calculator](https://app.suranyx.com/tax-calculator) · [Pricing &amp; Specs](https://app.suranyx.com/pricing)

## Disclaimer &amp; License

All tax and VAT/GST outputs carry the notice **`Indicative estimate — verify with a licensed CPA / CA / tax advisor`** (`Indicative — Needs CA Review`).

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
