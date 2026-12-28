# Roadmap

`@suranyx/ledger-core` evolves transparently around zero dependencies, pure-`BigInt` conservation (`0n` drift), and practical agent/fintech tooling.

## `v0.1.0` — Foundation & Global Wedge
- [x] Pure-`BigInt` minor-unit parser & 7 ISO-4217 currencies (`USD`, `EUR`, `GBP`, `INR`, `AED`, `SGD`, `JPY`)
- [x] Immutable double-entry ledger (`./ledger`) with optional `SHA-256` hash chaining
- [x] Global 4-jurisdiction tax & VAT/GST engine (`./global`: `US`, `UK`, `EU_GLOBAL`, `IN`) + India TY 2026–27 (`./tax`)
- [x] `O(N)` 3-way reconciler (`bank` + `books` + `GST`), DDE formula shield (`audit-csv --strict`), and `SHA-256` manifests
- [x] 7-tool stdio JSON-RPC 2.0 MCP server (`./mcp`)
- [x] Zero-backend interactive browser playground (`docs/playground/index.html`)

## `v0.2.0` — AI Guardrail SDK, Fluent `money()`, Universal `check` CLI & Multi-Registry Distribution *(Shipped)*
- [x] Drop-in `./ai` Financial Guardrail SDK (OpenAI, Anthropic, Gemini, Vercel AI SDK + `verifyAgentFinancialOutput()`)
- [x] Ergonomic fluent `money("$19.99")` API (`./money`) with `allocate()` penny-conserving splits & live Trial Balance / Income Statement / Balance Sheet helpers
- [x] Universal `check` CLI & `./check` browser-safe auditor covering Stripe Balance/Payouts, PayPal Activity, Wise Business, Revolut Business, and OFX/QFX 1.x & 2.x (with XXE blocking)
- [x] 9-tool stdio MCP server, Official MCP Registry `server.json`, `glama.json`, and 4 bundled MIT Agent Skills (`npx skills add` / `npx skills sync`)
- [x] `444/444` passing offline tests across `12` suites

## `v0.3.0` — Wave 2 Complete: Auto-Fix, 8-Agent Harness, `./metrics`, QBO/Xero, HTML Certs, 5-Tab Studio & 12-Tool MCP *(Shipped)*
- [x] Deterministic financial code scanner (`./scan`, `FIN-001`..`FIN-010`, SARIF 2.1.0, `action.yml`) + provably safe `scan --fix` / `--fix-dry-run` codemods (`FIN-002`/`004`/`007`/`008`), `scan --staged`, and `init-hooks`
- [x] Universal 8-agent harness (`claude`, `cursor`, `windsurf`, `codex`, `antigravity`, `opencode`, `cline`, `pi`), `--with-skills` (`.agents/skills/`), `--with-claude-hooks` (`.claude/settings.json`), and `10` bundled MIT Agent Skills
- [x] Pure-`BigInt` SaaS metrics & cash runway (`./metrics`, `metrics` CLI), QuickBooks `.iif` & Xero `.csv` exporters, and offline SHA-256 HTML Audit Certificates (`--report <file.html>`, `verifyAuditCertificateHtml()`)
- [x] **12-tool** stdio MCP server & `./ai` SDK (`scan_financial_code`, `autofix_financial_code`, `calculate_saas_metrics`) + Official MCP Registry `2025-12-11` OIDC (`publish-mcp.yml`)
- [x] **5-Tab Local Studio** (`studio`), **6-Tab Live Browser Playground**, `5` zero-finding recipes (`recipes/`), refreshed `BENCHMARKS.md`, `11` ESM subpaths & `717/717` passing tests across `18` suites

## `v0.4.0+` — Next-Wave Growth & Ecosystem Expansion

> **Scope Guardrail:** Per [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md), `v0.4.0+` stays 100% stateless, zero-dependency developer tooling — never overlapping multi-tenant `Suranyx.os` SaaS workflows (persistence/RLS, auth/billing, live bank sync, rolling 13-week workspaces, GST/TDS filing, or stateful `SURA` copilot memory).

- [ ] Native VS Code / Cursor diagnostics extension powered by `./scan` & safe auto-fix quick actions
- [ ] Python / PyPI parity package (`suranyx-ledger-core`) sharing identical pure-integer invariants
- [ ] Pure-`BigInt` Canada, Australia, and Japan tax & consumption-tax modules
- [ ] Streaming `100,000+` row reconciliation engine with bounded constant memory & ISO-20022 `camt.054` intraday parser

Want to ship a piece of this? Pick an open [`good first issue`](https://github.com/Suranyx-Intelligence/suranyx-ledger-core/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or scaffold an adapter in 1 second with `npm run new:adapter <slug>`.
