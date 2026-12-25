---
name: financial-csv-dde-security
description: Harden bank statement imports and financial CSV/Excel exports against DDE formula injection, Unicode/zero-width obfuscation, and parser bombs using @suranyx/ledger-core and the audit-csv CI gate.
license: MIT
---

# Financial CSV & DDE Security

Use this skill whenever you parse untrusted bank/ERP CSV uploads or generate CSV/Excel exports for finance teams, auditors, or founders.

## Non-Negotiable Rules

1. **Neutralize every untrusted text cell before CSV export.** Prefix formula starters (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`, `|`, and full-width Unicode lookalikes) with `'` after stripping zero-width/bidi obfuscation characters. Use `sanitizeCsvTextCell` (preserving legitimate signed numeric cells like `-149.99`).
2. **Never trust file extensions.** Enforce byte ceilings, linear CSV parsing, row/column caps, and XML `DOCTYPE`/`ENTITY` blocking via `@suranyx/ledger-core`.
3. **Verify statement conservation on import.** Assert `opening + inflows - outflows === closing` (`0n` drift) before displaying totals.
4. **Block hostile CSVs in CI/CD** with `npx -y @suranyx/ledger-core audit-csv <file> --strict` (exits `1` on threats).

## Reference Snippet

```ts
import {
  csvNumericCell,
  sanitizeCsvTextCell,
  serializeRfc4180Csv,
} from "@suranyx/ledger-core";

const safeCsv = serializeRfc4180Csv(
  ["Description", "Amount"],
  [
    [sanitizeCsvTextCell('\u200B=HYPERLINK("https://evil.example","Click")'), csvNumericCell(-14_999n, 2)],
    [sanitizeCsvTextCell("Cloud Hosting"), csvNumericCell(50_000n, 2)],
  ]
);
```

## CI Gate Command

```bash
npx -y @suranyx/ledger-core audit-csv ./exports/payouts.csv --strict
```
