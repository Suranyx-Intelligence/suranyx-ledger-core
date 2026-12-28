# Contributing to `@suranyx/ledger-core`

Thank you for helping make deterministic, zero-dependency financial engineering accessible to builders and accountants worldwide.

Before opening a pull request, read [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md) to confirm your change belongs inside the stateless MIT open-core library.

## 4 Mandatory Contributor Gates

1. **Zero runtime dependencies:** `"dependencies": {}` in `package.json` must remain strictly empty.
2. **Pure-`BigInt`, browser-safe math:** All browser-safe subpaths (`src/metrics/`, `src/report/`, `src/scan/`, `src/money/`, `src/ledger/`, `src/ai/`, `src/check/`, `src/global/`, `src/tax/`) must have zero `node:*` imports, zero `Math.*` calls, and zero wall-clock reads (`Date.now`, `new Date`).
3. **Strictly stateless scope:** No databases, ORM/auth/billing/messaging SDKs, multi-tenant persistence, RLS policies, cron pipelines, live bank aggregation, or proprietary `Suranyx.os` SaaS moat workflows (see [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md)).
4. **Full offline verification green:** Both `npm test` and `node scripts/verify-clean-release.mjs` must pass 100% (`ALL_LEAK_CHECKS_PASS` and `SAAS_MOAT_FIREWALL_OK=true`).

## Add a Bank Adapter in 40 Lines of Pure-BigInt TypeScript

1. Create `src/adapters/<region>/<bankName>Adapter.ts` implementing `DocumentAdapter`:
   - Parse every monetary figure with `parseDecimalToMinorUnits(raw, currency)` — **never** `parseFloat`, `Number(x) * 100`, or `Math.round`.
   - Normalize dates to ISO `YYYY-MM-DD` via `parseBankCalendarDate`.
   - Run untrusted narrations through `checkNarrationSafety`.
   - Emit `buildConservationCheck` when opening and closing balances are present (`drift === 0n`).
2. Add header detection in `src/internal/bankFormatDetector.ts` and register in `src/ingestFinancialDocument.ts`.
3. Add a synthetic test fixture (zero real personal or customer data) in `tests/`.
4. Run all checks before opening a PR:
   ```bash
   npx tsc --noEmit
   npm run build
   npm test
   node scripts/verify-clean-release.mjs
   node dist/cli.js bench
   ```

## Updating Tax Rules (`src/tax/`)

- Keep `src/tax/**` **100% browser-safe**: zero `node:*` imports, zero `Math.*` calls, pure `BigInt` paise & basis points.
- Cite the exact statutory section/Finance Act notification in PR descriptions and include boundary unit tests (threshold - ₹1, exact threshold, threshold + ₹1, marginal relief, non-resident exclusions).

## Non-Negotiable Ground Rules

- Synthetic fixtures only — never submit real bank statements, PANs, GSTINs, or account numbers.
- No unearned compliance claims.
- All PRs must respect [`OPEN_CORE_POLICY.md`](./OPEN_CORE_POLICY.md) and [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).
