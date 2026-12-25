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

## `v0.3.0` — Scale, Persistence & More Jurisdictions
- [ ] Streaming `100,000+` row reconciliation engine with bounded constant memory
- [ ] Pure-`BigInt` Canada, Australia, and Japan tax & consumption-tax modules
- [ ] Reference PostgreSQL & SQLite append-only ledger persistence recipes
- [ ] ISO-20022 `camt.054` intraday credit/debit notification parser & expanded fuzz corpus

Want to ship a piece of this? Pick an open [`good first issue`](https://github.com/Suranyx-Intelligence/suranyx-ledger-core/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or scaffold an adapter in 1 second with `npm run new:adapter <slug>`.
