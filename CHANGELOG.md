# Changelog

All notable changes to `@suranyx/ledger-core` are documented in this file.

## [0.3.0] - 2026-12-25

### Added
- **Deterministic Financial Code Bug Scanner (`./scan`, `scan . --strict`, `action.yml`)**: catches `FIN-001`..`FIN-010` across TypeScript, JavaScript, Python & SQL (float money math, unsafe float rounding, SQL `DOUBLE`/`REAL` columns, mutable ledger `UPDATE`/`DELETE`, missing payment idempotency keys, raw CSV DDE joins, `BigInt` `JSON.stringify` traps, LLM arithmetic prompts, and ungrouped `SUM()`), emits **SARIF 2.1.0** for GitHub Code Scanning, and ships a composite GitHub Action (`action.yml`).
- **Zero-Account Local-First Visual Workbench (`npx -y @suranyx/ledger-core studio`, `./studio`)**: `127.0.0.1`-bound HTTP workbench hardened against DNS rebinding, cross-origin requests, path traversal & XSS (`0` `localStorage`, `0` telemetry), featuring 4 interactive tabs and Dark/Light themes.
- **10-Skill "Financial Engineering Pro" MIT Agent Pack & Non-Destructive `init-agent` Wizard**: expanded `skills/*/SKILL.md` from `4` → `10` LF-only MIT skills (`npx skills add` & `npx skills sync`) plus idempotent `init-agent` setup supporting Claude Code, Cursor, Windsurf, Codex & Antigravity (preserving sibling MCP servers and prose).
- **10th Canonical MCP & `./ai` Tool (`scan_financial_code`) + `2025-12-11` Official MCP Registry OIDC**: upgraded `server.json` to schema `2025-12-11` with case-sensitive `io.github.Suranyx-Intelligence/suranyx-ledger-core` namespace and Sigstore-verified GitHub Actions OIDC publisher (`.github/workflows/publish-mcp.yml`).
- **Production Starter Recipes, Reproducible Benchmarks & 5-Tab Live Browser Studio**: added 4 zero-finding templates under `recipes/` (SaaS proration/marketplace split, AI refund guardrail, PostgreSQL & SQLite append-only schemas), `scripts/run-benchmarks.mjs` + `BENCHMARKS.md`, upgraded `docs/playground/index.html` to 5 interactive zero-backend tabs (`375px` exact), and reached **`590` offline tests across `16` suites & `10` ESM subpaths**.

## [0.2.0] — 2026-12-25

### Added
- **Fluent `./money` Value Object** (`src/money/`): immutable `money("$10.00").allocate([1, 1, 1])` -> `["$3.34", "$3.33", "$3.33"]`, symmetric negative conservation, `.split()`, `.multiplyBps()`, `.percentage()`, `.convert()`, `Money.sum/min/max`, `CurrencyMismatchError` (`0` `node:*`, `0` `Math.*`).
- **Zero-Dep `./ai` Financial Guardrail SDK** (`src/ai/`): `verifyAgentFinancialOutput()` catching 1-cent LLM hallucinations (`DRIFT_DETECTED`), currency mismatches (`CURRENCY_MISMATCH`), and missing ground truth (`REFUSE_TO_GUESS`) plus drop-in 9-tool compilers for OpenAI, Anthropic, Gemini, and Vercel AI SDK.
- **Pure-TS FIPS 180-4 SHA-256 `HashChainedLedger` & Live Statements** (`src/ledger/`): synchronous `pureSha256Hex`, deep-frozen append-only ledger with idempotency conflict checks & contra reversals, plus `generateTrialBalance()`, `generateIncomeStatement()`, and `generateBalanceSheet()` (`Assets === Liabilities + Equity`, `0n` drift).
- **Universal `./check` Auditor & `check <file>` CLI** (`src/check/`): zero-config Stripe Balance/Payouts, PayPal Activity, Wise Business, Revolut Business, OFX/QFX 1.x SGML & 2.x XML (hard XXE block), Mercury, Chase, HDFC, and `camt.053` checks with `--format text|json|markdown --strict`.
- **9-Tool Stdio MCP Server & Multi-Registry Distribution**: added `verify_agent_financial_output` and `audit_financial_file`, Official MCP Registry `server.json` (`0.2.0` parity), `glama.json` (`["Suranyx"]`), and 4 bundled LF-only MIT Agent Skills (`npx skills add` / `npx skills sync`).
- **444/444 Offline Tests** across `12` suites (incl. real fixes for signed negative Stripe refunds/payouts, OFX SGML XXE blocking, and PayPal running-balance net conservation).

## [0.1.0] — 2026-12-24

### Added
- **8 Clean ESM Subpaths (`"dependencies": {}`, `6` strictly browser-safe):**
  - `@suranyx/ledger-core` (full Node `>=20` bundle)
  - `@suranyx/ledger-core/money` *(browser-safe)*: fluent immutable `money()` value object (`money("$10.00").allocate([1, 1, 1])` -> `["$3.34", "$3.33", "$3.33"]`, symmetric negative conservation, `.split()`, `.multiplyBps()`, `.percentage()`, `.convert()`, `Money.sum/min/max`, `CurrencyMismatchError`).
  - `@suranyx/ledger-core/ledger` *(browser-safe)*: pure TypeScript synchronous FIPS 180-4 SHA-256 (`pureSha256Hex`, `pureSha256BytesHex`), append-only deep-frozen `HashChainedLedger` (idempotency replay vs conflict protection, contra reversals), `createLedger()`, and live `generateTrialBalance()`, `generateIncomeStatement()`, and `generateBalanceSheet()` (`Assets === Liabilities + Equity`, `0n` drift).
  - `@suranyx/ledger-core/ai` *(browser-safe)*: `verifyAgentFinancialOutput()` deterministic LLM arithmetic hallucination & currency-mismatch catcher (`VERIFIED` | `DRIFT_DETECTED` | `CURRENCY_MISMATCH` | `REFUSE_TO_GUESS`) plus zero-dep 9-tool compilers for OpenAI (`toOpenAITools()`), Anthropic (`toAnthropicTools()`), Google Gemini (`toGeminiTools()`), and Vercel AI SDK (`toVercelAITools()`).
  - `@suranyx/ledger-core/check` *(browser-safe)*: zero-config `auditFinancialFileContent()` auditor and pure linear OFX/QFX 1.x SGML & 2.x XML parser with hard `<!DOCTYPE` / `<!ENTITY` XXE blocking, fee-net & running-balance conservation checks, duplicate ID & signature detection, DDE scanning, and text/Markdown report formatters.
  - `@suranyx/ledger-core/global` *(browser-safe)*: `7` ISO-4217 currencies (`USD`, `EUR`, `GBP`, `INR`, `AED`, `SGD`, `JPY`), `1e6`-scaled pure-`BigInt` FX conversion, and indicative `US` / `UK` / `EU_GLOBAL` / `IN` tax & VAT/GST splitters (`net + tax === gross` conserved with `0n` drift).
  - `@suranyx/ledger-core/tax` *(browser-safe)*: India Tax Year 2026–27 (Income-tax Act, 2025 + Finance Act, 2026) pure-`BigInt` engine (New vs Old Sec 157 marginal relief, Presumptive Sec 58, Corporate Sec 200 vs `14%` MAT, LLP Sec 40(b)/194T, 4-Way Entity Optimizer, Advance Tax `234B`/`234C`).
  - `@suranyx/ledger-core/mcp`: zero-dependency JSON-RPC 2.0 stdio **9-Tool MCP Server** (`parse_money_exact`, `verify_double_entry_journal`, `reconcile_three_way`, `sanitize_csv_dde`, `calculate_tax_2026`, `calculate_global_tax_and_vat`, `verify_audit_manifest`, `verify_agent_financial_output`, `audit_financial_file`).
- **Zero-Config CLI (`suranyx-ledger`)**:
  - Featured `check <file> [--format text|json|markdown] [--strict]` covering Stripe Balance/Payouts CSV, PayPal Activity CSV, Wise Multi-Currency Business CSV, Revolut Business CSV, OFX/QFX 1.x & 2.x, Mercury, Chase, HDFC, ISO-20022 `camt.053`, and generic CSVs.
  - Also ships `demo`, `bench` (`10,000` rows in `148.32 ms`, `67,421 rows/sec`, `drift=0n` vs JS `Number` `3.48` drift), `mcp`, `inspect`, `audit-csv`, `init-adapter`, `tax`, and `reconcile`.
- **Global Fintech, Banking & Security Adapters**:
  - Fixed signed negative Stripe refunds/payouts conservation (`amount - fee - tax === net`).
  - Hardened `OFX_SGML` and `OFX_V2_XML` adapters against `<!DOCTYPE` / `<!ENTITY` XXE payloads.
  - Preserved exact PayPal running-balance net conservation (`gross + fee`), Revolut `REVERTED` exclusion, and Wise multi-currency bucket isolation.
  - Includes Indian bank CSV, TallyPrime XML/JSON (`&#4;` stripping), Zoho Books, Busy, Marg, Vyapar, Razorpay, Cashfree, GSTR-2B/IMS/1/3B, Form 168/26AS, AIS/TIS, Challan 281, `camt.053`, `MT940`, QBO/IIF, Xero, and SAF-T.
- **Multi-Registry Distribution & Governance**:
  - Official MCP Registry `server.json` (`mcpName` parity), `glama.json` (`["Suranyx"]`), `4` LF-only MIT Agent Skills bundled in `skills/` for `npx skills add` / `npx skills sync`.
  - GitHub Codespaces `.devcontainer/`, runnable `examples/01..08`, zero-backend GitHub Pages Playground, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ROADMAP.md`, `.github/dependabot.yml`, structured YAML issue templates, and `444` passing offline tests across `12` suites.
