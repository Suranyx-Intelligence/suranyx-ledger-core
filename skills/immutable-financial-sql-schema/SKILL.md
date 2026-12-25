---
name: immutable-financial-sql-schema
description: Design audit-safe Postgres and SQLite financial schemas using BIGINT minor units, append-only immutable journals, unique tenant idempotency constraints, per-currency GROUP BY aggregations, and SHA-256 hash chaining.
license: MIT
---

# Immutable Financial SQL Schema

Use this skill whenever you design or review SQL migrations, wallet tables, ledger schemas, payout tables, or audit logs in PostgreSQL, MySQL, or SQLite.

## Anti-Patterns vs Exact Fixes

1. **`FLOAT` / `DOUBLE` / `REAL` money columns (`FIN-004`).** Use strictly `BIGINT` integer minor units (`amount_minor`, `fee_minor`, `balance_minor`) or exact `NUMERIC(20,0)`.
2. **Mutable `UPDATE`/`DELETE` on ledgers (`FIN-005`).** Never overwrite posted `ledger`, `journal_entries`, `ledger_entries`, or `audit_log` rows; append an immutable contra-entry reversal referencing `reverses_seq`.
3. **Missing idempotency uniqueness.** Always enforce `UNIQUE (tenant_id, idempotency_key)` on every posting table so retries never double-credit.
4. **Missing currency partitioning (`FIN-010`).** Always store `currency CHAR(3) NOT NULL` and write `GROUP BY currency` on every `SUM()`.

## Reference SQL Schema

```sql
CREATE TABLE journal_entries (
  seq BIGSERIAL PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  posted_at TIMESTAMPTZ NOT NULL,
  description TEXT NOT NULL,
  reverses_seq BIGINT REFERENCES journal_entries(seq),
  prev_hash CHAR(64) NOT NULL,
  entry_hash CHAR(64) NOT NULL,
  UNIQUE (tenant_id, idempotency_key)
);

CREATE TABLE journal_lines (
  id BIGSERIAL PRIMARY KEY,
  entry_seq BIGINT NOT NULL REFERENCES journal_entries(seq),
  account_code TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL
);

SELECT currency, SUM(amount_minor) AS total_debits_minor
FROM journal_lines
WHERE side = 'DEBIT'
GROUP BY currency;
```
