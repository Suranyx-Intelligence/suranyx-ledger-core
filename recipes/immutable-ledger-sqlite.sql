-- Production Recipe 4 — Local-First Immutable Double-Entry Ledger (SQLite WAL)
--
-- Design invariants:
--   1. Strictly INTEGER minor units (zero IEEE-754 floating-point columns).
--   2. Unique (tenant_id, idempotency_key) prevents duplicate postings on retry.
--   3. SHA-256 prev_hash / entry_hash columns anchor tamper-evident audit chains.
--   4. BEFORE UPDATE / BEFORE DELETE triggers raise ABORT on posted entries.
--   5. Currency-partitioned GROUP BY currency trial-balance view.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ledger_accounts (
  tenant_id     TEXT NOT NULL,
  account_code  TEXT NOT NULL,
  account_name  TEXT NOT NULL,
  account_type  TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  currency      TEXT NOT NULL CHECK (LENGTH(currency) = 3 AND currency = UPPER(currency)),
  created_at    TEXT NOT NULL,
  PRIMARY KEY (tenant_id, account_code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id       TEXT NOT NULL,
  seq_no          INTEGER NOT NULL CHECK (seq_no > 0),
  idempotency_key TEXT NOT NULL,
  description     TEXT NOT NULL,
  reverses_seq_no INTEGER NULL,
  posted_at       TEXT NOT NULL,
  prev_hash       TEXT NOT NULL CHECK (LENGTH(prev_hash) = 64),
  entry_hash      TEXT NOT NULL CHECK (LENGTH(entry_hash) = 64),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, seq_no),
  UNIQUE (tenant_id, entry_hash)
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id     TEXT NOT NULL,
  entry_id      INTEGER NOT NULL REFERENCES journal_entries(id),
  account_code  TEXT NOT NULL,
  side          TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
  amount_minor  INTEGER NOT NULL CHECK (amount_minor > 0),
  currency      TEXT NOT NULL CHECK (LENGTH(currency) = 3 AND currency = UPPER(currency)),
  FOREIGN KEY (tenant_id, account_code) REFERENCES ledger_accounts(tenant_id, account_code)
);

CREATE INDEX IF NOT EXISTS idx_sqlite_journal_lines_currency
  ON journal_lines (tenant_id, currency, account_code);

CREATE TRIGGER IF NOT EXISTS trg_sqlite_entries_no_modify
  BEFORE UPDATE ON journal_entries
BEGIN
  SELECT RAISE(ABORT, 'journal_entries is append-only; post a contra reversal instead');
END;

CREATE TRIGGER IF NOT EXISTS trg_sqlite_entries_no_erase
  BEFORE DELETE ON journal_entries
BEGIN
  SELECT RAISE(ABORT, 'journal_entries is append-only; post a contra reversal instead');
END;

CREATE TRIGGER IF NOT EXISTS trg_sqlite_lines_no_modify
  BEFORE UPDATE ON journal_lines
BEGIN
  SELECT RAISE(ABORT, 'journal_lines is append-only; post a contra reversal instead');
END;

CREATE TRIGGER IF NOT EXISTS trg_sqlite_lines_no_erase
  BEFORE DELETE ON journal_lines
BEGIN
  SELECT RAISE(ABORT, 'journal_lines is append-only; post a contra reversal instead');
END;

CREATE VIEW IF NOT EXISTS v_trial_balance_by_currency AS
SELECT
  tenant_id,
  currency,
  account_code,
  SUM(CASE WHEN side = 'DEBIT' THEN amount_minor ELSE 0 END) AS debits_minor,
  SUM(CASE WHEN side = 'CREDIT' THEN amount_minor ELSE 0 END) AS credits_minor
FROM journal_lines
GROUP BY tenant_id, currency, account_code;
