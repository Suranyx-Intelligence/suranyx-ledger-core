---
name: New Bank / ERP Adapter
about: Propose a zero-dependency pure-BigInt adapter for a bank or accounting export
title: "[adapter] <Bank / ERP Name> (<Country>)"
labels: enhancement, good first issue
---

## Bank / Platform Name & Country
- Example: Mercury (US), Wise (Global), Chase (US), Brex (US), Federal Bank (IN)

## Synthetic Header Sample (NO real customer data)
```csv
Date,Description,Amount,Balance
```

## Currency, Date & Sign Conventions
- ISO-4217 currency & minor-unit exponent:
- Date format (`DD/MM/YYYY`, `YYYY-MM-DD`, etc.):
- Debit/Credit representation (separate cols, signed amount, parens):
