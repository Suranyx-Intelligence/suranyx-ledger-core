# Production Starter Recipes (`recipes/`)

Copy-paste-ready financial engineering templates dogfooded through `npx -y @suranyx/ledger-core scan recipes --strict` (`0` findings across `FIN-001`..`FIN-010`).

| Recipe | Problem Solved | Run / Apply | Subpaths Used |
|---|---|---|---|
| [`stripe-proration-and-marketplace-split.ts`](./stripe-proration-and-marketplace-split.ts) | SaaS mid-cycle proration, odd-cent 3-way marketplace payout split (`$99.97`), deterministic idempotency keys & contra refund reversal | `npx tsx recipes/stripe-proration-and-marketplace-split.ts` | `./money`, `./ledger` |
| [`ai-refund-agent-guardrail.ts`](./ai-refund-agent-guardrail.ts) | Multi-provider LLM tool exports + middleware blocking hallucinated refund totals (`DRIFT_DETECTED`) & ungrounded claims (`REFUSE_TO_GUESS`) | `npx tsx recipes/ai-refund-agent-guardrail.ts` | `./ai`, `./money` |
| [`saas-runway-and-qbo-xero-export.ts`](./saas-runway-and-qbo-xero-export.ts) | Pure-`BigInt` MRR/NRR/GRR/Runway/Burn Multiple, balanced QuickBooks `.iif` & Xero `.csv` exports, and offline SHA-256 HTML Audit Certificate | `npx tsx recipes/saas-runway-and-qbo-xero-export.ts` | `./metrics`, `./ledger`, `./check` |
| [`immutable-ledger-postgres.sql`](./immutable-ledger-postgres.sql) | Production PostgreSQL schema with `BIGINT` minor units, unique idempotency keys, SHA-256 chain columns, immutability triggers & `GROUP BY currency` view | `psql "$DB_URL" -f recipes/immutable-ledger-postgres.sql` | SQL DDL (`FIN-004`/`005`/`010` clean) |
| [`immutable-ledger-sqlite.sql`](./immutable-ledger-sqlite.sql) | Local-first SQLite WAL schema with `INTEGER` minor units, `RAISE(ABORT)` append-only triggers & per-currency trial balance view | `sqlite3 ledger.db < recipes/immutable-ledger-sqlite.sql` | SQL DDL (`FIN-004`/`005`/`010` clean) |

> **Verify zero regressions after copying into your repo:**
> ```bash
> npx -y @suranyx/ledger-core scan recipes --strict
> ```
