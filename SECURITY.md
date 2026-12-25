# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| `0.3.x` | Yes |
| `0.2.x` | Security fixes only |
| `<= 0.1.x` | No |

## Reporting a Vulnerability

If you discover a security vulnerability (parser DoS/bomb bypass, XML XXE/entity expansion, CSV/DDE formula-injection bypass, integer precision flaw, MCP stdio parsing issue, or statutory calculation defect), report it privately to:

**`security@suranyx.com`**

Do **not** open a public GitHub issue with exploit payloads against live deployments or include real personal/financial records.

- **Acknowledgement SLA:** Within **48 hours**.
- **Fix & Disclosure:** Verified fixes ship promptly with deterministic regression tests.

## Scope & Runtime Guarantees

- **Zero-network / zero-telemetry runtime:** `@suranyx/ledger-core` is strictly offline and stateless with zero runtime npm dependencies (`"dependencies": {}`), zero database access, and zero outbound requests.
- **Bounded parser firewall:** `src/internal/parserBombGuards.ts` enforces 4 MB upload ceilings, 25,000-row and 64-column CSV limits, 32-level XML depth caps, `DOCTYPE`/`ENTITY`/`SYSTEM`/`PUBLIC` rejection, and ZIP expansion ratio guards.
- **CSV / Excel DDE security scope:** `src/export/csvFormulaGuard.ts` neutralizes ASCII (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`, `|`) and full-width Unicode formula prefixes while stripping zero-width/bidi obfuscation characters; `audit-csv --strict` exits `1` on hostile cells in CI.
