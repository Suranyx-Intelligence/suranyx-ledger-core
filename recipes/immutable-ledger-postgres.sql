-- Production Recipe 3 — Append-Only Immutable Double-Entry Ledger (PostgreSQL)
--
-- Design invariants:
--   1. Strictly BIGINT minor units (zero IEEE-754 floating-point columns).
--   2. Unique (tenant_id, idempotency_key) prevents duplicate postings on retry.
--   3. SHA-256 prev_hash / entry_hash columns anchor tamper-evident audit chains.
--   4. Immutability trigger blocks modifying or erasing posted entries (use contra reversals).
--   5. Currency-partitioned SUM() view guarantees zero cross-currency mixing.

CREATE TABLE IF NOT EXISTS ledger_accounts (
  tenant_id     TEXT NOT NULL,
  account_code  TEXT NOT NULL,
  account_name  TEXT NOT NULL,
  account_type  TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  currency      CHAR(3) NOT NULL CHECK (currency = UPPER(currency)),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, account_code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       TEXT NOT NULL,
  seq_no          BIGINT NOT NULL CHECK (seq_no > 0),
  idempotency_key TEXT NOT NULL,
  description     TEXT NOT NULL,
  reverses_seq_no BIGINT NULL,
  posted_at       TIMESTAMPTZ NOT NULL,
  prev_hash       CHAR(64) NOT NULL,
  entry_hash      CHAR(64) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, seq_no),
  UNIQUE (tenant_id, entry_hash)
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  entry_id      BIGINT NOT NULL REFERENCES journal_entries(id),
  account_code  TEXT NOT NULL,
  side          TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
  amount_minor  BIGINT NOT NULL CHECK (amount_minor > 0),
  currency      CHAR(3) NOT NULL CHECK (currency = UPPER(currency)),
  FOREIGN KEY (tenant_id, account_code) REFERENCES ledger_accounts(tenant_id, account_code)
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_tenant_currency
  ON journal_lines (tenant_id, currency, account_code);

CREATE OR REPLACE FUNCTION reject_posted_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Posted journal records are append-only. Append a contra reversal entry instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_journal_entries_immutable ON journal_entries;
CREATE TRIGGER trg_journal_entries_immutable
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION reject_posted_ledger_mutation();

DROP TRIGGER IF EXISTS trg_journal_lines_immutable ON journal_lines;
CREATE TRIGGER trg_journal_lines_immutable
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION reject_posted_ledger_mutation();

CREATE OR REPLACE VIEW v_trial_balance_by_currency AS
SELECT
  jl.tenant_id,
  jl.currency,
  jl.account_code,
  COALESCE(SUM(CASE WHEN jl.side = 'DEBIT' THEN jl.amount_minor ELSE 0 END), 0)::BIGINT AS debits_minor,
  COALESCE(SUM(CASE WHEN jl.side = 'CREDIT' THEN jl.amount_minor ELSE 0 END), 0)::BIGINT AS credits_minor
FROM journal_lines jl
GROUP BY jl.tenant_id, jl.currency, jl.account_code;
