<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-wordmark-light.svg" />
    <img src="./assets/logo-wordmark-dark.svg" alt="@suranyx/ledger-core" height="58" />
  </picture>
</p>

<p align="center">
  <a href="./.github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-Node%2020%20%7C%2022-0B0E14?style=flat-square" alt="CI Node 20 and 22" /></a>
  <a href="https://www.npmjs.com/package/@suranyx/ledger-core"><img src="https://img.shields.io/badge/npm-v0.3.2-D8CBB3?style=flat-square&labelColor=0B0E14" alt="npm" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square&labelColor=0B0E14" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-22C55E?style=flat-square&labelColor=0B0E14" alt="0 Runtime Dependencies" />
  <img src="https://img.shields.io/badge/MCP-12%20Tools-D8CBB3?style=flat-square&labelColor=0B0E14" alt="12-Tool MCP Server" />
  <a href="https://suranyx-intelligence.github.io/suranyx-ledger-core/"><img src="https://img.shields.io/badge/Playground-Live-0B0E14?style=flat-square&labelColor=22C55E" alt="Live Browser Playground" /></a>
  <a href="https://www.tensorblock.co/mcp/servers/github-suranyx-intelligence-suranyx-ledger-core-778bcd02"><img src="https://mcp-index.tensorblock.co/v1/servers/github-suranyx-intelligence-suranyx-ledger-core-778bcd02/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
</p>

Deterministic `BigInt` accounting, statement reconciliation, and CSV formula-injection shielding for TypeScript and MCP agents, shipped with zero runtime dependencies.

Optional modules—including the `FIN-001..FIN-010` static scanner, local Studio, SaaS runway metrics, AI guardrail adapters, global/India tax estimators, and 12-tool stdio MCP server—are exported as separate subpaths under `package.json#exports`.

Live browser playground (client-side only, no backend): [suranyx-intelligence.github.io/suranyx-ledger-core](https://suranyx-intelligence.github.io/suranyx-ledger-core/)

---

## Cold-Machine Quickstart (`npx`, No Clone Required)

Every command below runs from any empty directory using bundled sanitized fixtures (`--sample <name>`) and writes no remote telemetry:

```bash
# List bundled sanitized sample files
npx -y @suranyx/ledger-core --list-samples

# Inspect a bundled Mercury checking CSV as exact integer minor units
npx -y @suranyx/ledger-core inspect --sample mercury-usd --json

# Audit a bundled hostile DDE CSV (exits 1 under --strict)
npx -y @suranyx/ledger-core audit-csv --sample hostile-dde --strict

# Audit a bundled Stripe balance CSV and emit a SHA-256 HTML audit certificate
npx -y @suranyx/ledger-core check --sample stripe-balance-usd --strict --report audit.html

# Scan the current repo for float money math, mutable ledger SQL, and CSV formula leaks
npx -y @suranyx/ledger-core scan . --fix-dry-run
npx -y @suranyx/ledger-core init-hooks

# Compute pure-BigInt SaaS cash runway and burn metrics
npx -y @suranyx/ledger-core metrics --cash 500000 --burn 45000 --revenue 15000

# Run the 10,000-row O(N) 3-way reconciliation benchmark
npx -y @suranyx/ledger-core bench --rows 10000

# Start the localhost-only visual workbench (binds 127.0.0.1)
npx -y @suranyx/ledger-core studio

# Configure coding agents with MCP + bundled MIT Agent Skills
npx -y @suranyx/ledger-core init-agent --with-skills --with-claude-hooks
npx skills add Suranyx-Intelligence/suranyx-ledger-core
```

Note: `audit-csv --sample hostile-dde --strict` intentionally exits `1` because the fixture contains `=HYPERLINK(...)`, zero-width `=CMD`, and full-width `＝1+1` payloads.

---

## Float Drift vs Pure `BigInt` (Reproducible)

Run `npx -y @suranyx/ledger-core bench --rows 10000` (or `npm run bench:all` in a clone) to reproduce this locally. Measured on Node `v24.13.0`, `win32-x64`, `AMD Ryzen 5 5600H with Radeon Graphics`:

```text
IEEE-754 Float vs Pure BigInt (3,000 fractional rows + 18% GST):
  JS Number float: 38012.5199999998 (abs drift=3.4800000002)
  Pure BigInt    : 38016.00 (drift=0n)
```

| Benchmark (`npm run bench:all`) | Workload | Time | Throughput | Drift / Result |
|---|---|---:|---:|---|
| Float vs `BigInt` conservation | 10,000 rows (+18% GST) | `4.95 ms` | `2,020,774/s` | `BigInt` `0n` vs Float `11.5999999980` |
| SHA-256 ledger + statements | 1,000 entries + verify + TB/P&amp;L/BS | `169.39 ms` | `5,903/s` | `chain=true`, `BS=true`, drift `0n` |
| Statement auditor (`check`) | 200 audits (100 Stripe + 100 OFX) | `98.54 ms` | `2,030/s` | Stripe `0n`, OFX `0n` |
| Code scanner (`scan`) + SARIF | 100 TS files (`36,541 B` SARIF) | `30.61 ms` | `3,267/s` | `40` findings caught |
| Metrics, QBO/Xero &amp; HTML certs | 1,000 metrics + 100 exports/certs | `79.53 ms` | `12,574/s` | `verified=true`, drift `0n` |
| `O(N)` 3-way reconciler (`bench`) | 10,000 rows (5k bank, 4.5k books, 500 GST) | `309.24 ms` | `32,337/s` | `4,500` matched, drift `0n` |

Full machine details and methodology: [`BENCHMARKS.md`](./BENCHMARKS.md).

---

## When NOT to Use This / Tradeoffs

- **If you only need decimal/money arithmetic in JS/TS**, use `decimal.js` or `Dinero.js` instead—they are smaller and more focused when you do not need statement parsing, CSV neutralization, reconciliation, static scanning, or MCP tools.
- **`BigInt` requires explicit currency scale.** Values are stored as integer minor units (e.g., USD cents, INR paise, JPY whole units); callers must track currency codes and pass integer strings across JSON boundaries.
- **Tax estimators are indicative reference math only.** The `./global` and `./tax` modules use simplified statutory rules without state/local overlays, treaty logic, or filing advice—always verify outputs with a licensed CPA, CA, or tax advisor.
- **Single-process, stateless engine.** There is no database driver, auth layer, background scheduler, live bank feed, or multi-tenant storage here by design. See [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md) for what stays out of scope.
- **Heuristic static scanner (`./scan`).** Regex-based `FIN-001..FIN-010` rules favor fast CI signal over full AST dataflow analysis; treat findings and `--fix-dry-run` diffs as reviewable engineering checks, not formal verification.

---

## Local Development (`git clone`)

```bash
git clone https://github.com/Suranyx-Intelligence/suranyx-ledger-core.git
cd suranyx-ledger-core
npm ci && npm run build && npm test
npm run verify:release
npm run bench:all
npm run new:adapter revolut-business -- --out src/adapters/bank
```

Local examples using repository fixtures (`examples/samples/`):

```bash
node dist/cli.js inspect examples/samples/mercury-usd.csv --json
node dist/cli.js check examples/samples/generic-bank-usd.ofx --strict
node dist/cli.js scan examples/samples/scan-fixtures/buggy-billing.ts --format sarif
npx tsx examples/01-reconcile-mercury-tally.ts
```

---

## TypeScript API Examples

### Fluent `money()` Allocation (`@suranyx/ledger-core/money`)

```ts
import { money } from "@suranyx/ledger-core/money";

const parts = money("$10.00").allocate([1, 1, 1]);
console.log(parts.map((p) => p.format())); // ["$3.34", "$3.33", "$3.33"]
console.log(money("₹1,000.00").percentage(18).format()); // "₹180.00"
```

### AI Output Verification &amp; Tool Compilers (`@suranyx/ledger-core/ai`)

```ts
import {
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
  verifyAgentFinancialOutput,
} from "@suranyx/ledger-core/ai";

const audit = verifyAgentFinancialOutput({
  agentText: "Subtotal is $100.00, tax is $18.00, and total is $118.01.",
  groundTruth: { subtotal: "$100.00", tax: "$18.00", total: "$118.00" },
});
console.log(audit.verdict); // "DRIFT_DETECTED" (driftMinor: "1")

const openai = toOpenAITools();
const anthropic = toAnthropicTools();
const gemini = toGeminiTools();
const vercel = toVercelAITools();
console.log(openai.length, anthropic.length, gemini[0].functionDeclarations.length, Object.keys(vercel).length);
```

### SHA-256 Hash-Chained Double-Entry Ledger (`@suranyx/ledger-core/ledger`)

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
console.log(ledger.verifyChain().valid); // true (synchronous FIPS 180-4 SHA-256, no node:crypto)
console.log(generateBalanceSheet(ledger.getEntries(), "USD").driftMinor); // 0n
```

### Static Scanner &amp; Safe Auto-Fix (`@suranyx/ledger-core/scan`)

```ts
import { autoFixFinancialSource, formatScanReportSarif, scanFinancialFiles } from "@suranyx/ledger-core/scan";

const report = scanFinancialFiles([{ filePath: "billing.ts", content: "const total = price * 1.18;\n" }]);
console.log(report.passedStrict, report.byRule); // false { "FIN-001": 1 }
const sarifJson = formatScanReportSarif(report);
const fixedSql = autoFixFinancialSource("CREATE TABLE payouts (amount FLOAT NOT NULL);\n", "schema.sql");
console.log(fixedSql.changed, fixedSql.appliedCount, sarifJson.length > 0); // true 1 true
```

### Statement Auditor, Global FX/Tax &amp; SaaS Metrics

```ts
import { auditFinancialFileContent } from "@suranyx/ledger-core/check";
import { convertCurrencyMinorScaled1e6, formatMoneyMinorExact, splitTaxInclusiveOrExclusiveMinor } from "@suranyx/ledger-core/global";
import { calculateCashRunway } from "@suranyx/ledger-core/metrics";

const stripeCsv = "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.80,usd,2026-12-01,Pro";
const audit = auditFinancialFileContent(stripeCsv, "stripe-balance-usd.csv");
const jpy = convertCurrencyMinorScaled1e6(10_000n, "USD", "JPY", 150_500_000n);
const vat = splitTaxInclusiveOrExclusiveMinor({ amountMinor: 9_999n, currency: "EUR", rateBps: 2_000n, taxMode: "INCLUSIVE" });
const runway = calculateCashRunway({ currency: "USD", cashBalanceMinor: 50_000_000n, monthlyGrossBurnMinor: 4_500_000n, monthlyRevenueMinor: 1_500_000n });
console.log(audit.totalDriftMinor, formatMoneyMinorExact(jpy, "JPY"), vat.conservationBalanced, runway.runwayLabel);
```

---

## MCP Server (12 Tools, Stdio JSON-RPC 2.0)

Writes JSON-RPC frames only to `stdout`; no startup banner or telemetry. All 12 tools are stateless and declare `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.

### Client Configuration (Claude Desktop / Cursor / Generic Stdio)

```json
{
  "mcpServers": {
    "suranyx-ledger-core": {
      "command": "npx",
      "args": ["-y", "@suranyx/ledger-core@0.3.2", "mcp"]
    }
  }
}
```

### Registered Tools (`src/mcp/server.ts`)

| Tool | `readOnlyHint` | `destructiveHint` | Purpose |
|---|:-:|:-:|---|
| `parse_money_exact` | `true` | `false` | Parse formatted currency strings into integer minor units using `BigInt` |
| `verify_double_entry_journal` | `true` | `false` | Check per-currency debit/credit balance and compute SHA-256 entry digest |
| `reconcile_three_way` | `true` | `false` | Run `O(N)` reconciliation across bank, books/gateway, and GSTR-2B inputs |
| `sanitize_csv_dde` | `true` | `false` | Neutralize leading `=`, `+`, `-`, `@`, tab/CR, zero-width, and bidi override cells |
| `calculate_tax_2026` | `true` | `false` | Indicative India Tax Year 2026–27 entity, individual, corporate, and advance tax |
| `calculate_global_tax_and_vat` | `true` | `false` | Indicative US/UK/EU/Global/IN tax comparisons and VAT/GST splits |
| `verify_audit_manifest` | `true` | `false` | Build or verify a canonical JSON SHA-256 manifest for a CSV export |
| `verify_agent_financial_output` | `true` | `false` | Compare monetary claims in agent output against ground-truth values |
| `audit_financial_file` | `true` | `false` | Audit Stripe, PayPal, Wise, Revolut, OFX/QFX, and bank CSVs for drift, duplicates, DDE, and XXE |
| `scan_financial_code` | `true` | `false` | Scan TS/JS/Python/SQL snippets for `FIN-001..FIN-010` patterns |
| `autofix_financial_code` | `true` | `false` | Return deterministic codemods (`FIN-002`/`004`/`007`/`008`) and unified diff |
| `calculate_saas_metrics` | `true` | `false` | Compute MRR/ARR/ARPU, NRR/GRR/Quick Ratio, runway status, and Burn Multiple |

Official MCP Registry ID: `io.github.Suranyx-Intelligence/suranyx-ledger-core` ([`server.json`](./server.json), [Glama listing & MCP Inspector](https://glama.ai/mcp/servers/Suranyx-Intelligence/suranyx-ledger-core) · [`glama.json`](./glama.json)).

---

## Subpath Exports (11 ESM)

| Subpath | Runtime | Contents |
|---|---|---|
| `@suranyx/ledger-core` | Node `>=20` | Full bundle: bank/ERP/tax adapters, `O(N)` 3-way reconciler, DDE guard, manifests, HTML certs, and re-exports |
| `@suranyx/ledger-core/studio` | Node `>=20` | Localhost-bound (`127.0.0.1`) 5-tab visual workbench |
| `@suranyx/ledger-core/scan` | Browser / Edge / Node | `FIN-001..010` static scanner, safe auto-fixer, SARIF 2.1.0, and HTML cert output |
| `@suranyx/ledger-core/money` | Browser / Edge / Node | Immutable `money()` value object with odd-cent allocation |
| `@suranyx/ledger-core/ledger` | Browser / Edge / Node | Synchronous FIPS 180-4 SHA-256 `HashChainedLedger`, TB/P&amp;L/BS, QBO `.iif`, Xero `.csv` |
| `@suranyx/ledger-core/metrics` | Browser / Edge / Node | Pure-`BigInt` MRR/ARR/ARPU, NRR/GRR/Churn/Quick Ratio, runway regimes, Burn Multiple |
| `@suranyx/ledger-core/ai` | Browser / Edge / Node | `verifyAgentFinancialOutput()` + 12-tool adapters for OpenAI, Anthropic, Gemini, Vercel AI SDK |
| `@suranyx/ledger-core/check` | Browser / Edge / Node | Statement auditor, linear OFX/QFX parser, and offline HTML audit certificates |
| `@suranyx/ledger-core/global` | Browser / Edge / Node | 7 ISO-4217 currencies, `1e6`-scaled FX, and indicative US/UK/EU/Global/IN tax &amp; VAT |
| `@suranyx/ledger-core/tax` | Browser / Edge / Node | Indicative India Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) rules |
| `@suranyx/ledger-core/mcp` | Node `>=20` | JSON-RPC 2.0 stdio 12-tool MCP server |

CSV neutralization covers leading `=`, `+`, `-`, `@`, tab/CR, full-width Unicode prefixes, zero-width format characters, and bidi overrides during export and `audit-csv` / `check` runs. Browser-safe subpaths avoid `node:*`, `Buffer`, `Math.*`, and wall-clock reads (verified transitively across `src/cfir/moneyMinor.ts`, `src/internal/parserBombGuards.ts`, and `src/parsers/safeTextParsers.ts`).

---

## GitHub Action (`action.yml`)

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
      - uses: actions/checkout@v7
      - uses: Suranyx-Intelligence/suranyx-ledger-core@v0.3.2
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

## Bundled Agent Skills (10 MIT, `skills/*/SKILL.md`)

Install via `npx skills add Suranyx-Intelligence/suranyx-ledger-core` or sync from `node_modules` with `npx skills sync`:

`zero-float-financial-math` · `double-entry-ledger-architecture` · `ai-agent-financial-guardrails` · `financial-csv-dde-security` · `stripe-billing-and-idempotency` · `multi-currency-fx-and-treasury` · `global-tax-vat-and-gst-engine` · `immutable-financial-sql-schema` · `financial-code-review-and-ci-gates` · `payment-reconciliation-and-ofx-parsing`

---

## Recipes &amp; Governance

Starter templates (all passing `scan recipes --strict` with `0` findings): [`recipes/README.md`](./recipes/README.md)

Governance: [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md) · [`ROADMAP.md`](./ROADMAP.md) · [`SECURITY.md`](./SECURITY.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`ARCHITECTURE.md`](./ARCHITECTURE.md)

---

## Looking for the Full Business &amp; CA Finance OS?

`@suranyx/ledger-core` is the stateless MIT developer engine; for hosted multi-bank workspaces, see the [Open-Core Boundary Policy](./OPEN_CORE_POLICY.md), [app.suranyx.com/demo](https://app.suranyx.com/demo), or [www.suranyx.com](https://www.suranyx.com).

## Disclaimer &amp; License

Tax and VAT/GST outputs carry the notice: `Indicative estimate — verify with a licensed CPA / CA / tax advisor` (`Indicative — Needs CA Review`).

MIT © 2026 Suranyx.
