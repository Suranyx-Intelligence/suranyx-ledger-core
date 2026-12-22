# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability (parser DoS/bomb bypass, XML XXE/entity expansion, CSV/DDE formula-injection bypass, integer precision flaw, or statutory calculation defect), please report it privately to:

**`security@suranyx.com`**

Do **not** open a public GitHub issue with exploit payloads against live deployments or include any real personal/financial records.

## Scope & Guarantees

- `@suranyx/ledger-core` is strictly offline and stateless (zero network requests, zero database access, zero runtime npm dependencies).
- Upload parsing is bounded in `src/internal/parserBombGuards.ts` (4 MB CSV/PDF ceiling, 25,000 rows, 64 columns, 32 XML depth, DOCTYPE/ENTITY/SYSTEM/PUBLIC blocking, ZIP expansion ratio caps).
- Spreadsheet output neutralizes ASCII and full-width Unicode formula prefixes and strips invisible zero-width/bidi characters via `src/export/csvFormulaGuard.ts`.

We aim to acknowledge reports within 48 hours and release verified fixes with regression tests promptly.
