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
  <a href="https://www.npmjs.com/package/@suranyx/ledger-core"><img src="https://img.shields.io/badge/npm-v0.3.1-D8CBB3?style=flat-square&labelColor=0B0E14" alt="npm" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square&labelColor=0B0E14" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-22C55E?style=flat-square&labelColor=0B0E14" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/MCP-12%20Tools-D8CBB3?style=flat-square&labelColor=0B0E14" alt="12-Tool MCP Server" />
  <img src="https://img.shields.io/badge/Skills-10%20MIT-D8CBB3?style=flat-square&labelColor=0B0E14" alt="10 Agent Skills" />
  <img src="https://img.shields.io/badge/Agents-8%20Harnessed-D8CBB3?style=flat-square&labelColor=0B0E14" alt="8 Coding Agents" />
  <img src="https://img.shields.io/badge/Subpaths-11%20ESM-F8FAFC?style=flat-square&labelColor=0B0E14" alt="11 ESM Subpaths" />
  <a href="https://suranyx-intelligence.github.io/suranyx-ledger-core/"><img src="https://img.shields.io/badge/Live-6--Tab%20Playground-0B0E14?style=flat-square&labelColor=22C55E" alt="Live 6-Tab Browser Playground" /></a>
</p>

<p align="center">
  <strong>0 Runtime Deps · 12-Tool MCP · 10 Agent Skills · 8 Coding Agents · Safe Auto-Fix · 5-Tab Local Studio · 11 ESM Subpaths · MIT</strong>
</p>

---

## 5 Instant Zero-Install Commands

```bash
# 1. Catch AND safely auto-fix float money bugs, mutable ledger SQL & CSV DDE leaks
npx -y @suranyx/ledger-core scan . --fix-dry-run
npx -y @suranyx/ledger-core init-hooks

# 2. Launch the 100% local, zero-account 5-tab visual Studio (Audit, Auto-Fix, Ledger, Runway, Tax)
npx -y @suranyx/ledger-core studio

# 3. Audit Stripe, PayPal, Wise, Revolut, or OFX exports + seal a SHA-256 HTML Audit Certificate
npx -y @suranyx/ledger-core check ./stripe-payouts.csv --strict --report audit.html

# 4. Calculate pure-BigInt Cash Runway, Burn Multiple & SaaS NRR/GRR
npx -y @suranyx/ledger-core metrics --cash 500000 --burn 45000 --revenue 15000

# 5. Wire 12 MCP tools + 10 MIT Skills + Claude PostToolUse hooks across 8 coding agents
npx -y @suranyx/ledger-core init-agent --with-skills --with-claude-hooks
npx skills add Suranyx-Intelligence/suranyx-ledger-core
```

Try all 6 labs right in your browser with zero backend: **[Open the 6-Tab Live Playground](https://suranyx-intelligence.github.io/suranyx-ledger-core/)**

---

## Why Developers Star `@suranyx/ledger-core`

| Capability | `@suranyx/ledger-core` | JS `Number` / Float | Dinero.js | Stripe-Only Helpers |
|---|:-:|:-:|:-:|:-:|
| Zero Float Drift (`0n` pure `BigInt`) | Yes | No | Partial | No |
| Odd-Cent Penny Allocation (`.allocate()`) | Yes | No | Yes | No |
| SHA-256 Ledger + QuickBooks `.iif` &amp; Xero `.csv` | Yes | No | No | No |
| SaaS Metrics &amp; Cash Runway (`./metrics`) | Yes | No | No | No |
| Code Bug Scanner + Safe Auto-Fix (`--fix` / `--staged`) | Yes | No | No | No |
| Offline SHA-256 HTML Audit Certificates (`--report`) | Yes | No | No | No |
| 5-Tab Local Studio (`npx ... studio`) | Yes | No | No | No |
| 12-Tool MCP Server + 10 MIT Skills + 8 Agents | Yes | No | No | No |
| Runtime Dependencies | **`0`** | `0` | `>= 0` | `> 0` |

<p align="center">
  <img src="./assets/terminal-demo.svg" alt="suranyx-ledger scan --fix-dry-run, check --report, and metrics output" width="100%" />
</p>

---

## 5-Second TypeScript Snippets (Strict-`tsc` &amp; Runtime Verified)

### 1. Fluent `money()` Penny-Exact Allocation (`@suranyx/ledger-core/money`)

```ts
import { money } from "@suranyx/ledger-core/money";

const parts = money("$10.00").allocate([1, 1, 1]);
console.log(parts.map((p) => p.format())); // ["$3.34", "$3.33", "$3.33"] (sum === $10.00, 0n drift)
console.log(money("₹1,000.00").percentage(18).format()); // "₹180.00"
```

### 2. AI Agent Financial Guardrail SDK (`@suranyx/ledger-core/ai`)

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

// Zero-dep drop-in tools for every major AI SDK (12 deterministic tools)
const openai = toOpenAITools();
const anthropic = toAnthropicTools();
const gemini = toGeminiTools();
const vercel = toVercelAITools();
console.log(openai.length, anthropic.length, gemini[0].functionDeclarations.length, Object.keys(vercel).length);
```

### 3. Immutable SHA-256 Hash-Chained Ledger (`@suranyx/ledger-core/ledger`)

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

### 4. Deterministic Financial Code Scanner &amp; Safe Auto-Fix (`@suranyx/ledger-core/scan`)

```ts
import { autoFixFinancialSource, formatScanReportSarif, scanFinancialFiles } from "@suranyx/ledger-core/scan";

const report = scanFinancialFiles([{ filePath: "billing.ts", content: "const total = price * 1.18;\n" }]);
console.log(report.passedStrict, report.byRule); // false { "FIN-001": 1 }
const sarifJson = formatScanReportSarif(report); // SARIF 2.1.0 for GitHub Code Scanning
const fixedSql = autoFixFinancialSource("CREATE TABLE payouts (amount FLOAT NOT NULL);\n", "schema.sql");
console.log(fixedSql.changed, fixedSql.appliedCount, sarifJson.length > 0); // true 1 true
```

### 5. Universal Statement Auditor (`@suranyx/ledger-core/check`)

```ts
import { auditFinancialFileContent } from "@suranyx/ledger-core/check";

const stripeCsvText = "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.80,usd,2026-12-01,Pro";
const audit = auditFinancialFileContent(stripeCsvText, "stripe-balance-usd.csv");
console.log(audit.detectedFormat, audit.passedStrict, audit.totalDriftMinor); // "stripe-balance" true 0n
```

### 6. Global Currency, Tax &amp; VAT Engine (`@suranyx/ledger-core/global` · `./tax`)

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

### 7. SaaS Metrics, Runway, QuickBooks `.iif` / Xero `.csv` &amp; HTML Audit Certificate (`@suranyx/ledger-core/metrics` · `./ledger` · `./check`)

```ts
import { auditFinancialFileContent, generateCheckAuditCertificateHtml, verifyAuditCertificateHtml } from "@suranyx/ledger-core/check";
import { HashChainedLedger, exportLedgerToQuickBooksIif, exportLedgerToXeroManualJournalCsv } from "@suranyx/ledger-core/ledger";
import { calculateCashRunway, calculateMrrFromSubscriptions, calculateSaasGrowthMetrics } from "@suranyx/ledger-core/metrics";

const mrr = calculateMrrFromSubscriptions([{ id: "s1", status: "active", amountMinor: 120_000n, billingInterval: "annual", currency: "USD" }], "USD");
const growth = calculateSaasGrowthMetrics({ currency: "USD", startingMrrMinor: 10_000_000n, newMrrMinor: 1_200_000n, expansionMrrMinor: 1_800_000n, contractionMrrMinor: 0n, churnedMrrMinor: 0n });
const runway = calculateCashRunway({ currency: "USD", cashBalanceMinor: 50_000_000n, monthlyGrossBurnMinor: 4_500_000n, monthlyRevenueMinor: 1_500_000n, netNewArrMinor: growth.netNewArrMinor });
const ledger = new HashChainedLedger();
ledger.post({ idempotencyKey: "inv-1", postedAtIso: "2026-12-01T00:00:00Z", description: "Annual Sub", lines: [{ accountCode: "1000", accountName: "Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 120_000n, currency: "USD" }, { accountCode: "4000", accountName: "Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: 120_000n, currency: "USD" }] });
const certHtml = generateCheckAuditCertificateHtml(auditFinancialFileContent("id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.80,usd,2026-12-01,Sub", "stripe.csv"));
console.log(mrr.formatted.mrr, growth.quickRatioLabel, runway.status, runway.runwayLabel, exportLedgerToQuickBooksIif(ledger.getEntries()).includes("!TRNS"), exportLedgerToXeroManualJournalCsv(ledger.getEntries()).includes("*Narration"), verifyAuditCertificateHtml(certHtml).valid);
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

## 11 ESM Subpaths

| Subpath | Runtime | Contents |
|---|---|---|
| `@suranyx/ledger-core` | Node `>=20` | Full bundle: bank/ERP/GST parsers, `O(N)` 3-way reconciler, DDE shield, SHA-256 manifests, offline HTML certificates, `./metrics`, `./scan`, `./money`, `./ledger`, `./ai`, `./check`, `./global`, `./tax` |
| `@suranyx/ledger-core/studio` | Node `>=20` | Zero-account **5-tab** localhost visual Studio (`127.0.0.1` bound, DNS-rebinding &amp; XSS shielded, zero telemetry) |
| `@suranyx/ledger-core/scan` | **Browser / Edge / Node** | Deterministic `FIN-001..010` static scanner, safe auto-fixer (`--fix` / `--fix-dry-run`), unified diff, SARIF 2.1.0 &amp; scan HTML certificates (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/money` | **Browser / Edge / Node** | Fluent `money("$10.00").allocate([1, 1, 1])` value object (`0` `node:*`, `0` `Math.*`, `0n` drift) |
| `@suranyx/ledger-core/ledger` | **Browser / Edge / Node** | Pure-TS SHA-256 `HashChainedLedger`, Trial Balance, P&amp;L, Balance Sheet, QuickBooks `.iif` &amp; Xero `.csv` exporters (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/metrics` | **Browser / Edge / Node** | Pure-`BigInt` MRR/ARR/ARPU, NRR/GRR/Churn/Quick Ratio, 5 Cash Runway regimes &amp; Burn Multiple (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/ai` | **Browser / Edge / Node** | `verifyAgentFinancialOutput()` + zero-dep tool compilers for OpenAI, Anthropic, Gemini &amp; Vercel AI SDK (`12` tools) |
| `@suranyx/ledger-core/check` | **Browser / Edge / Node** | Universal file auditor, OFX/QFX 1.x/2.x parser &amp; offline SHA-256 HTML audit certificates (`0` `node:*`, `0` `Math.*`) |
| `@suranyx/ledger-core/global` | **Browser / Edge / Node** | `7` ISO-4217 currencies (`USD`, `EUR`, `GBP`, `INR`, `AED`, `SGD`, `JPY`) + `US` / `UK` / `EU_GLOBAL` / `IN` tax &amp; VAT engine |
| `@suranyx/ledger-core/tax` | **Browser / Edge / Node** | Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) pure-`BigInt` engine |
| `@suranyx/ledger-core/mcp` | Node `>=20` | Zero-dependency JSON-RPC 2.0 stdio **12-Tool MCP Server** (incl. `autofix_financial_code` &amp; `calculate_saas_metrics`) |

---

## 10 Bundled MIT Agent Skills (`skills/*/SKILL.md`)

Install across 8 coding agents (`claude`, `cursor`, `windsurf`, `codex`, `antigravity`, `opencode`, `cline`, `pi`) plus offline `.agents/skills/` sync &amp; Claude Code `PostToolUse` guardrail hooks:

```bash
npx -y @suranyx/ledger-core init-agent --agents all --with-skills --with-claude-hooks
npx skills add Suranyx-Intelligence/suranyx-ledger-core
# or auto-sync directly from node_modules after npm install:
npx skills sync
```

| Skill | Focus |
|---|---|
| `zero-float-financial-math` | Pure-`BigInt` minor units, half-up/half-even rounding &amp; odd-cent allocation |
| `double-entry-ledger-architecture` | Immutable journals, SHA-256 hash chains, contra reversals &amp; live statements |
| `ai-agent-financial-guardrails` | 12-tool MCP workflow, `verifyAgentFinancialOutput()`, safe auto-fix &amp; SaaS metrics |
| `financial-csv-dde-security` | Excel/Sheets formula injection shielding &amp; safe RFC-4180 CSV export |
| `stripe-billing-and-idempotency` | SaaS proration, marketplace splits, negative refunds &amp; idempotency keys |
| `multi-currency-fx-and-treasury` | ISO-4217 bucket isolation, `1e6`-scaled FX &amp; zero-decimal `JPY` handling |
| `global-tax-vat-and-gst-engine` | `US`, `UK`, `EU_GLOBAL` &amp; `IN` pure-`BigInt` tax and inclusive VAT splits |
| `immutable-financial-sql-schema` | PostgreSQL `BIGINT` / SQLite `INTEGER` DDL, append-only triggers &amp; `GROUP BY currency` |
| `financial-code-review-and-ci-gates` | `FIN-001..010` triage, `--fix`, `--staged`, `init-hooks`, SARIF 2.1.0 &amp; HTML certificates |
| `payment-reconciliation-and-ofx-parsing` | Stripe, PayPal, Wise, Revolut, OFX/QFX 1.x/2.x XXE guards &amp; 3-way match |

---

## Production Starter Recipes (`recipes/`)

All 5 templates pass `npx -y @suranyx/ledger-core scan recipes --strict` with **`0` findings**:

- [`recipes/stripe-proration-and-marketplace-split.ts`](./recipes/stripe-proration-and-marketplace-split.ts) — SaaS proration, odd-cent 3-way marketplace split (`$99.97`), deterministic idempotency keys &amp; contra refund reversal
- [`recipes/ai-refund-agent-guardrail.ts`](./recipes/ai-refund-agent-guardrail.ts) — LLM refund-bot middleware blocking hallucinations (`DRIFT_DETECTED`) &amp; unbacked claims (`REFUSE_TO_GUESS`)
- [`recipes/saas-runway-and-qbo-xero-export.ts`](./recipes/saas-runway-and-qbo-xero-export.ts) — Pure-`BigInt` MRR/NRR/GRR/Runway/Burn Multiple, balanced QuickBooks `.iif` &amp; Xero `.csv` exports, and offline SHA-256 HTML Audit Certificate
- [`recipes/immutable-ledger-postgres.sql`](./recipes/immutable-ledger-postgres.sql) — Append-only PostgreSQL `BIGINT` schema with immutability triggers &amp; `GROUP BY currency` view
- [`recipes/immutable-ledger-sqlite.sql`](./recipes/immutable-ledger-sqlite.sql) — Local-first SQLite WAL `INTEGER` schema with `RAISE(ABORT)` immutability triggers

See [`recipes/README.md`](./recipes/README.md) for copy-paste commands.

---

## Reproducible Benchmarks (`BENCHMARKS.md`)

Run `npm run build && npm run bench:all` and `npm run bench` to reproduce on your hardware. Full tables live in [`BENCHMARKS.md`](./BENCHMARKS.md).

---

## Fork &amp; Contribute

```bash
git clone https://github.com/Suranyx-Intelligence/suranyx-ledger-core.git
cd suranyx-ledger-core
npm ci && npm run build && npm test
npm run new:adapter revolut-business -- --out src/adapters/bank
```

Try the zero-backend [6-Tab Live Playground](https://suranyx-intelligence.github.io/suranyx-ledger-core/), read [`ARCHITECTURE.md`](./ARCHITECTURE.md), or run `npx tsx examples/01..14`.

Governance: [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md) · [`ROADMAP.md`](./ROADMAP.md) · [`SECURITY.md`](./SECURITY.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md)

---

## Looking for the Full Business &amp; CA Finance OS?

`@suranyx/ledger-core` is the stateless, MIT-licensed developer engine. Need persistent multi-bank cash runway, 13-week forecasting, GST/TDS compliance, CA multi-client snapshots, and the verified SURA copilot without writing code? Try the zero-signup sandbox at **https://app.suranyx.com/demo** or visit **https://www.suranyx.com**.

Read the full scope split and trademark notice in the [Open-Core Boundary Policy](./OPEN_CORE_POLICY.md).

---

## Open-Core Ecosystem

| Edition | Pricing | Document Quota | Highlights |
|---|---|---|---|
| **`@suranyx/ledger-core`** *(MIT Open Source)* | Free Forever (MIT) | Unlimited local | `./studio`, `./scan`, `./money`, `./ledger`, `./metrics`, `./ai`, `./check`, `./global`, `./tax`, `12`-tool `./mcp`, `10` Agent Skills |
| **Starter** ([`app.suranyx.com`](https://app.suranyx.com)) | Free Forever | `5 docs/day` · `40/mo` | Hosted Ledger Core, cash balance walk, basic 3-way match, standalone tax calculator, 1-click delete *(Suranyx Plugin &amp; MCP Suite excluded)* |
| **Growth** *(7-Day No-Card Trial)* | `₹499/mo` (`~$6/mo` indicative) | `20 docs/day` · `300/mo` | **Suranyx Plugin &amp; MCP Suite**, 13-Week Stress Simulator, Decision Intelligence, SURA Copilot, Global + India Tax Planner |
| **Pro / Scale** | `₹1,499/mo` (`~$18/mo` indicative) | `50 docs/day` · `1,000/mo` | CA Audit View, canonical SHA-256 working papers, multi-entity workspaces |
| **CA Practice** | `₹2,999/mo` (`~$36/mo` indicative) | `100 docs/day` · `2,500/mo` | `15` isolated client vaults and firm-branded audit packs |

Explore without signup: [Interactive Demo](https://app.suranyx.com/demo) · [Global Tax Calculator](https://app.suranyx.com/tax-calculator) · [Pricing &amp; Specs](https://app.suranyx.com/pricing)

## Disclaimer &amp; License

All tax and VAT/GST outputs carry the notice **`Indicative estimate — verify with a licensed CPA / CA / tax advisor`** (`Indicative — Needs CA Review`).

MIT © 2026 Suranyx · Battle-tested inside [Suranyx](https://app.suranyx.com).
