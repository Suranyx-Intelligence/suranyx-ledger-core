-- Intentional negative SQL fixture for @suranyx/ledger-core/scan.

CREATE TABLE payouts (
  id BIGINT PRIMARY KEY,
  amount FLOAT NOT NULL,
  currency TEXT NOT NULL
);

UPDATE ledger_entries SET amount = 0 WHERE id = 42;

SELECT SUM(amount) FROM payouts;
