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
  <img src="https://img.shields.io/badge/MCP-9%20Tools-D8CBB3?style=flat-square&labelColor=0B0E14" alt="9-Tool MCP Server" />
  <img src="https://img.shields.io/badge/math-pure%20BigInt-F8FAFC?style=flat-square&labelColor=0B0E14" alt="Pure BigInt" />
  <img src="https://img.shields.io/badge/currencies-7%20ISO--4217-D8CBB3?style=flat-square&labelColor=0B0E14" alt="7 Currencies" />
  <a href="https://codespaces.new/Suranyx-Intelligence/suranyx-ledger-core"><img src="https://img.shields.io/badge/Open%20in-Codespaces-1E1E1C?style=flat-square" alt="Open in GitHub Codespaces" /></a>
  <a href="https://suranyx-intelligence.github.io/suranyx-ledger-core/"><img src="https://img.shields.io/badge/Live-Playground-0B0E14?style=flat-square&labelColor=22C55E" alt="Live Browser Playground" /></a>
</p>

<p align="center">
  <strong>Deterministic Financial File Auditor, AI Agent Guardrail SDK, Hash-Chained Ledger &amp; 9-Tool MCP Server — Zero Dependencies, Zero Float Drift.</strong>
</p>

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger benchmark, US global tax estimator, and DDE security gate output" width="100%" />
</p>

---

## 3 Instant One-Liners

```bash
# 1. Audit any Stripe / PayPal / Wise / Revolut / OFX export in 2 seconds
npx -y @suranyx/ledger-core check examples/samples/stripe-balance-usd.csv --strict

# 2. Plug 9 deterministic financial tools into Cursor / Claude Code / Windsurf / Antigravity
npx -y @suranyx/ledger-core mcp

# 3. Install 4 Agent Skills across 77+ coding agents
npx skills add Suranyx-Intelligence/suranyx-ledger-core
```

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

### Install Agent Skills (77+ Coding Agents: Claude Code, Cursor, Codex, Gemini CLI, Antigravity)

```bash
npx skills add Suranyx-Intelligence/suranyx-ledger-core
# or auto-sync from node_modules after npm install:
npx skills sync
```

### Global CLI Dev Tool

```bash
npx -y @suranyx/ledger-core check examples/samples/stripe-balance-usd.csv --strict
npx -y @suranyx/ledger-core check examples/samples/generic-bank-usd.ofx --format markdown
npx -y @suranyx/ledger-core check examples/samples/duplicate-and-drift.csv --strict --format json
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
| `@suranyx/ledger-core` | Node `>=20` | Full bundle: parsers, `O(N)` 3-way reconciler, DDE shield, SHA-256 manifests, `./money`, `./ledger`, `./ai`, `./check`, `./global`, `./tax` |
| `@suranyx/ledger-core/money` | **Browser / Edge / Node** | Fluent `money("$10.00").allocate([1, 1, 1])` value object (`0` `node:*`, `0` `Math.*`, `0n` drift) |
| `@suranyx/ledger-core/ledger` | **Browser / Edge / Node** | Pure-TS SHA-256 `HashChainedLedger`, Trial Balance, Income Statement &amp; Balance Sheet (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/ai` | **Browser / Edge / Node** | `verifyAgentFinancialOutput()` + zero-dep tool compilers for OpenAI, Anthropic, Gemini &amp; Vercel AI SDK (`9` tools) |
| `@suranyx/ledger-core/check` | **Browser / Edge / Node** | Universal file auditor &amp; OFX/QFX 1.x/2.x parser (`Stripe`, `PayPal`, `Wise`, `Revolut`, `OFX/QFX`, `Mercury`, `Chase`, `HDFC`, `camt.053`) |
| `@suranyx/ledger-core/global` | **Browser / Edge / Node** | `7` ISO-4217 currencies (`USD`, `EUR`, `GBP`, `INR`, `AED`, `SGD`, `JPY`) + `US` / `UK` / `EU_GLOBAL` / `IN` tax &amp; VAT engine |
| `@suranyx/ledger-core/tax` | **Browser / Edge / Node** | Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) pure-`BigInt` engine |
| `@suranyx/ledger-core/mcp` | Node `>=20` | Zero-dependency JSON-RPC 2.0 stdio **9-Tool MCP Server** |

---

## 5-Second Snippets: `money()`, AI Guardrails &amp; Hash-Chained Statements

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

// Zero-dep drop-in tools for every major AI SDK (9 deterministic tools)
const openai = toOpenAITools();
const anthropic = toAnthropicTools();
const gemini = toGeminiTools();
const vercel = toVercelAITools();
```

### Pure-TS SHA-256 Hash-Chained Ledger &amp; Live Statements (`@suranyx/ledger-core/ledger`)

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

---

## 9 Deterministic Pure-`BigInt` MCP Tools

| MCP Tool | Purpose |
|---|---|
| `parse_money_exact` | Parses messy global/Indian strings (`"S$499.99"`, `"₹(45,000.00)"`, `"$1,234.56"`, `"1.5e4"`) into exact `BigInt` minor units. |
| `verify_double_entry_journal` | Validates agent-proposed journal entries (`Σ Debits === Σ Credits` per ISO-4217 currency) and seals valid entries with SHA-256. |
| `reconcile_three_way` | Ingests bank CSV + books + optional GSTR-2B JSON and runs `O(N)` 3-way reconciliation with `0n` drift. |
| `sanitize_csv_dde` | Neutralizes ASCII, zero-width, bidi & full-width Unicode Excel DDE formula payloads. |
| `calculate_tax_2026` | India Tax Year 2026–27 Entity Optimizer, New vs Old (Sec 157), Corporate Sec 200 vs `14%` MAT, and Advance Tax `234B`/`234C`. |
| `calculate_global_tax_and_vat` | **`US`** (LLC vs S-Corp vs C-Corp + quarterly `0n` sum), **`UK`** (Sole Trader vs Ltd `3/200` marginal relief + `£90k` VAT), **`EU_GLOBAL`** (UAE `9%`, SG `17%`, EU VAT splitter), and **`IN`**. |
| `verify_audit_manifest` | Builds or verifies canonical JSON `SHA-256` tamper-evident audit manifests. |
| `verify_agent_financial_output` | Audits LLM claims & prose against pure-`BigInt` ground truth (`VERIFIED` · `DRIFT_DETECTED` · `CURRENCY_MISMATCH` · `REFUSE_TO_GUESS`). |
| `audit_financial_file` | Audits Stripe Balance/Payouts, PayPal Activity, Wise Business, Revolut Business, OFX/QFX 1.x/2.x, Mercury, Chase, HDFC & generic CSVs for drift, duplicates, DDE & XXE. |

### Supported Formats &amp; Adapters

- **Global Fintech &amp; Banks:** Stripe Balance/Payouts CSV, PayPal Activity CSV, Wise Multi-Currency Business CSV, Revolut Business CSV, Mercury USD, Chase Business, OFX/QFX (1.x SGML &amp; 2.x XML with XXE shield), ISO-20022 `camt.053`, SWIFT MT940, QuickBooks/Xero/SAF-T.
- **India Banks, ERP &amp; Tax Portals:** HDFC, ICICI, SBI, Kotak, Axis, TallyPrime XML/JSON, Zoho Books, Busy, Marg, Vyapar, Razorpay, Cashfree, GSTR-2B/IMS/1/3B, Form 168/26AS, AIS/TIS, Challan 281.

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

Try the zero-backend [Live Playground](https://suranyx-intelligence.github.io/suranyx-ledger-core/), read [`ARCHITECTURE.md`](./ARCHITECTURE.md), explore the [`ROADMAP.md`](./ROADMAP.md), or run `npx tsx examples/01..08`.

Project governance: [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`SECURITY.md`](./SECURITY.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) · [`ROADMAP.md`](./ROADMAP.md)

---

## Open-Core Ecosystem

| Edition | Pricing | Document Quota | Highlights |
|---|---|---|---|
| **`@suranyx/ledger-core`** *(MIT Open Source)* | Free Forever (MIT) | Unlimited local | `./money`, `./ledger`, `./ai`, `./check`, `./global` (`7` currencies, `4` tax regions), `./tax`, `O(N)` reconciler, DDE CI gate, `9`-tool `./mcp` |
| **Starter** ([`app.suranyx.com`](https://app.suranyx.com)) | Free Forever | `5 docs/day` · `40/mo` | Hosted Ledger Core, cash balance walk, basic 3-way match, standalone tax calculator, 1-click delete *(Suranyx Plugin & MCP Suite excluded)* |
| **Growth** *(7-Day No-Card Free Trial)* | `₹499/mo` (`~$6/mo` indicative) | `20 docs/day` · `300/mo` | **Suranyx Plugin & MCP Suite**, 13-Week Stress Simulator, Decision Intelligence, SURA Copilot, Global + India Tax Planner |
| **Pro / Scale** | `₹1,499/mo` (`~$18/mo` indicative) | `50 docs/day` · `1,000/mo` | CA Audit View, canonical SHA-256 working papers, multi-entity workspaces |
| **CA Practice** | `₹2,999/mo` (`~$36/mo` indicative) | `100 docs/day` · `2,500/mo` | `15` isolated client vaults and firm-branded audit packs |

Explore without signup: [Interactive Demo](https://app.suranyx.com/demo) · [Global Tax Calculator](https://app.suranyx.com/tax-calculator) · [Pricing & Specs](https://app.suranyx.com/pricing)

## Disclaimer & License

All tax and VAT/GST outputs carry the notice **`Indicative estimate — verify with a licensed CPA / CA / tax advisor`** (`Indicative — Needs CA Review`).

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
