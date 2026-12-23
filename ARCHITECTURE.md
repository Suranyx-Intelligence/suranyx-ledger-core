# Architecture — `@suranyx/ledger-core`

`@suranyx/ledger-core` is a strictly zero-dependency (`"dependencies": {}`) TypeScript financial toolkit designed for deterministic accuracy across Node.js, browsers, edge workers, and AI agent MCP runtimes.

## Module Map

```text
src/
├── cfir/              # Pure-BigInt ISO-4217 MoneyMinor, canonical types & provenance
├── parsers/           # Linear O(N) CSV, XML (XXE-blocked), JSON & bomb guards
├── detector/          # Header/signature format auto-detection
├── adapters/
│   ├── bank/          # Mercury, Wise Business, Chase, HDFC, ICICI, SBI, Kotak, Axis
│   ├── gateways/      # Stripe, Razorpay, Cashfree
│   ├── global/        # ISO 20022 camt.053, SWIFT MT940, OFX/QFX, QBO/IIF, Xero, SAF-T
│   ├── indian-erp/    # TallyPrime XML (&#4; sanitizer), Zoho Books, Busy/Marg/Vyapar
│   └── indian-tax/    # GSTR-2B (b2b/b2ba/cdnr/cdnra/impg/impgsez), IMS, Form 168/26AS
├── reconciliation/    # O(N) hash-bucketed 3-way reconciler (bank ↔ books ↔ tax)
├── ledger/            # Browser-safe immutable double-entry kernel (0 node:*, 0 Math.*)
├── tax/               # Browser-safe Tax Year 2026–27 engine (0 node:*, 0 Math.*)
├── export/            # RFC-4180 CSV serializer & Excel DDE formula shield
├── internal/          # SHA-256 manifests, GSTIN Mod-36 checksum, IST dates, guards
├── mcp/               # Zero-dep JSON-RPC 2.0 stdio MCP server (6 tools)
├── index.ts           # Root ESM export (".")
└── cli.ts             # CLI: demo, bench, mcp, inspect, audit-csv, init-adapter, tax, reconcile
```

## Five Non-Negotiable Invariants

1. **Zero Runtime Dependencies**: `"dependencies": {}` strictly. Only Node built-ins (`node:crypto`, `node:readline`, `node:fs`, `node:path`) where needed.
2. **Browser-Safe Subpaths (`./tax` & `./ledger`)**: Zero `node:*` imports and zero `Math.*` calls inside `src/tax/**` and `src/ledger/**`.
3. **Pure `BigInt` Conservation (`drift === 0n`)**: Per-ISO-4217 currency isolation — never add USD + EUR + INR or use JS `Number` for money arithmetic.
4. **Hostile-File & DDE Firewall**: Linear `O(N)` scanning (no ReDoS), XXE blocking, Tally `&#4;` control-char stripping, ASCII + Unicode full-width + bidi DDE neutralization.
5. **Zero Leak Release Guard**: `node scripts/verify-clean-release.mjs` runs in CI on Node 20 and Node 22.

## Add a Bank Adapter in 3 Steps

```bash
# 1. Scaffold adapter, test, and synthetic sample CSV
npx suranyx-ledger init-adapter revolut-business --out src/adapters/bank

# 2. Wire header detection in src/internal/bankFormatDetector.ts & src/ingestFinancialDocument.ts

# 3. Verify types, build, tests, and leak guard
npx tsc --noEmit && npm run build && npm test && npm run verify:release
```
