# Contributing to `@suranyx/ledger-core`

Thank you for helping make deterministic, zero-dependency financial engineering accessible to builders and accountants worldwide.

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
   npm test
   npm run build
   node dist/cli.js bench
   ```

## Updating Tax Rules (`src/tax/`)

- Keep `src/tax/**` **100% browser-safe**: zero `node:*` imports, zero `Math.*` calls, pure `BigInt` paise & basis points.
- Cite the exact statutory section/Finance Act notification in PR descriptions and include boundary unit tests (threshold - ₹1, exact threshold, threshold + ₹1, marginal relief, non-resident exclusions).

## Non-Negotiable Ground Rules

- Zero runtime dependencies (`"dependencies": {}`).
- Zero floating-point currency math.
- Synthetic fixtures only — never submit real bank statements, PANs, GSTINs, or account numbers.
- No unearned compliance claims.
