# Open-Core Boundary Policy

`@suranyx/ledger-core` and `Suranyx.os` are designed with a clear, permanent separation between open-source developer infrastructure and proprietary multi-tenant SaaS operations.

---

## 1. Purpose & Clean Separation

`@suranyx/ledger-core` is **100% MIT open source**, zero-dependency, stateless financial engineering infrastructure built so developers, auditors, and AI coding agents can verify every calculation directly in source code:

- Pure-`BigInt` minor-unit arithmetic (`0n` drift, zero IEEE-754 floating-point currency math)
- Single-file bank/gateway/ERP/tax statement parsing, DDE/XXE shielding, and SHA-256 verification
- Deterministic `FIN-001`..`FIN-010` static financial code scanning, safe codemods, and SARIF 2.1.0 output
- Stateless MCP tooling and MIT Agent Skills for coding agents

[`Suranyx.os`](https://www.suranyx.com) ([`app.suranyx.com`](https://app.suranyx.com)) is the proprietary multi-tenant Financial OS built for founders, SMEs, freelancers, and Chartered Accountants who want persistent cash-flow intelligence, automated compliance workflows, and team workspaces without building or operating infrastructure themselves.

---

## 2. Hard Open-Core Boundary

| Layer | MIT Open Core (`@suranyx/ledger-core`) | Strictly Proprietary (`Suranyx.os` — Out of Scope) |
|---|---|---|
| **Arithmetic & Money** | Stateless pure-`BigInt` `money()`, currency registry, half-up/half-even rounding, allocation, FX conversion | Persistent org-wide treasury policies and multi-entity consolidation state |
| **Parsing & Security** | Single-file CSV/OFX/QFX/MT940/`camt.053`/ERP parsers, DDE formula shield, XXE guards | Live bank aggregation, Indian Account Aggregator connectors, automated bank sync pipelines |
| **Ledger & Proofs** | Single-file double-entry journals, SHA-256 hash chaining, trial balance/P&L/BS helpers, offline HTML audit certificates | Multi-tenant persistence, databases, SQL schemas, migrations, PostgreSQL row-level isolation policies |
| **Identity & Commercial** | None (stateless library & localhost CLI) | User authentication, OTP/session/RBAC, team permissions, billing/subscriptions, payment webhooks |
| **Forecasting & Ops** | Generic reference SaaS metrics & cash runway formulas (`./metrics`) | Persistent rolling 13-week cash-flow workspaces, scheduled cron jobs, email/WhatsApp/Slack alerts, client outreach engines |
| **Tax & Compliance** | Generic reference formulas (`./global`, `./tax`) — indicative estimates only | Stateful multi-month GST (`GSTR-2B`/`GSTR-3B`) portal reconciliation, automated TDS filing workflows, CA multi-client management portals |
| **AI & UX** | Stateless 12-tool stdio MCP server, `./ai` verification SDK, 10 coding-agent skills, stateless localhost Studio | Stateful multi-language `SURA` CFO copilot memory, scenario planners, proprietary web/desktop/mobile workspaces |

**Out of scope for MIT pull requests and future releases:**

1. Multi-tenant persistence, databases, SQL schemas, migrations, or PostgreSQL row-level security policies.
2. User authentication, OTP/session/RBAC, team permissions, billing/subscriptions, or payment webhooks.
3. Live bank aggregation, Account Aggregator connectors, or automated bank sync pipelines.
4. Persistent rolling 13-week cash-flow workspaces, scheduled cron jobs, email/WhatsApp/Slack alert pipelines, or client outreach engines.
5. Stateful multi-month GST (`GSTR-2B`/`GSTR-3B`) portal reconciliation, automated TDS filing workflows, or CA multi-client management portals.
6. Stateful multi-language `SURA` CFO copilot memory, scenario planners, or proprietary UI workspaces.

This boundary is enforced automatically in CI by `scripts/verify-clean-release.mjs` (`SAAS_MOAT_FIREWALL_OK=true`) and `tests/open-core-boundary.test.ts`.

---

## 3. Post-`v0.3.x` Scope Discipline

`@suranyx/ledger-core` intentionally stays **zero-dependency, stateless, and lightweight**:

- **Accepted:** bug fixes, statutory tax rate updates (with citations and boundary tests), synthetic parser fixtures and bank adapters, safer static scanner rules, deterministic auto-fixes, and MCP/CLI polish.
- **Declined:** stateful backend services, SaaS dashboards, database drivers, cloud auth/billing SDKs, external telemetry, or hosted connector integrations.

If you need a feature that crosses into the proprietary column, try the zero-signup sandbox at [https://app.suranyx.com/demo](https://app.suranyx.com/demo) or open a discussion before writing code.

---

## 4. Trademark & Commercial Boundary

The standard OSI **MIT License** in [`LICENSE`](./LICENSE) applies **strictly to the source code in this repository**.

- It does **not** grant trademark, logo, or brand rights to **Suranyx**, **Suranyx.os**, **SURA**, the Suranyx wordmarks/icons, or the `suranyx.com` domains.
- Forks, commercial products, or hosted wrappers built on `@suranyx/ledger-core` must use their own distinct brand name and must **not** imply official affiliation with or endorsement by Suranyx.
