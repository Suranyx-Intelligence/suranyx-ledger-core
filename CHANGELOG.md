# Changelog

All notable changes to `@suranyx/ledger-core` are documented in this file.

## [0.1.0] — 2026-12-22

### Added
- **Pure-`BigInt` ISO-4217 Money Engine** (`moneyMinor.ts`): supports 0/2/3-decimal currencies (JPY, INR, USD, EUR, GBP, AED, SGD, KWD, BHD, OMR), accounting parentheses `₹(45,000.00)`, scientific notation bounds, and half-up/half-even rounding with `0n` float drift.
- **Hostile-File Parser Guards & Adapters**: linear `O(N)` CSV/XML/ZIP/PDF bomb guards, XXE rejection, TallyPrime `&#4;` control-char stripping, Indian bank CSV preamble + full-month date parser, Stripe/Razorpay/Cashfree settlement adapters, GSTR-2B (`b2b`/`b2ba`/`cdnr`/`cdnra`/`impg`/`impgsez`) + IMS + Form 168/26AS, ISO 20022 `camt.053`, SWIFT `MT940`, OFX/QFX, QBO/IIF, Xero, and SAF-T.
- **`O(N)` 3-Way Cross-Source Reconciler**: hash-bucketed Legs 1–3 matching, cross-file SHA-256 dedupe, Sec 194C/194J TDS net-payment matching, and strict currency bucket isolation.
- **Excel DDE Formula-Injection Shield & Tamper-Evident SHA-256 Manifests** (`csvFormulaGuard.ts`, `auditManifest.ts`).
- **Browser-Safe Tax Year 2026–27 Engine (`@suranyx/ledger-core/tax`)**: Income-tax Act, 2025 + Finance Act, 2026 pure-`BigInt` engine covering New vs Old Regime (`₹12L` Sec 157 rebate & marginal relief), Presumptive Sec 58 (`44AD`/`44ADA`), Corporate Sec 200 (`22%`) vs Normal + `14%` MAT, LLP Sec 40(b)/194T, 4-Way Entity Structure Optimizer, Advance Tax `234B`/`234C`, and GST Rule 88A waterfall (zero `node:*` imports, zero `Math.*`).
- **Zero-Dependency Stdio MCP Server (`@suranyx/ledger-core/mcp` & `suranyx-ledger mcp`)**: spec-compliant JSON-RPC 2.0 over stdio using `node:readline` exposing 6 deterministic tools (`parse_money_exact`, `verify_double_entry_journal`, `reconcile_three_way`, `sanitize_csv_dde`, `calculate_tax_2026`, `verify_audit_manifest`) with zero stdout pollution.
- **Browser-Safe Double-Entry Ledger Kernel (`@suranyx/ledger-core/ledger`)**: immutable `createLedger()`, per-currency `debits === credits` conservation, `LedgerImbalanceError`, idempotent replay protection, BigInt-safe JSON snapshots, and pluggable SHA-256 hash-chain verification (zero `node:*`, zero `Math.*`).
- **Global Startup Bank CSV Adapters**: Mercury (US, skips Pending/Failed, USD cents), Wise Business (per-row ISO-4217 multi-currency isolation), and Chase Business Checking (`MM/DD/YYYY` auto-detection).
- **Developer Toolkit & Forkability**: `inspect <file> [--json]`, `audit-csv <file> [--strict] [--json]` (exit `1` on DDE threats), `init-adapter <slug> [--out <dir>]`, `.devcontainer/devcontainer.json` (Codespaces), `examples/` runnable kit & synthetic samples, `ARCHITECTURE.md`, and zero-backend `docs/playground/index.html` with GitHub Pages workflow.
- **Zero-Config CLI (`suranyx-ledger`)**: `demo`, `bench` (exact `5,000 + 4,500 + 500 = 10,000` breakdown + live Float vs `BigInt` drift comparison), `mcp`, `inspect`, `audit-csv`, `init-adapter`, `tax`, and `reconcile`.
