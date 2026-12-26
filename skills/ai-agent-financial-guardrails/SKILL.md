---
name: ai-agent-financial-guardrails
description: Prevent LLM arithmetic hallucinations in financial assistants, refund bots, CFO copilots, and MCP tool chains by routing all money math, journal checks, and tax estimates through deterministic @suranyx/ledger-core MCP tools.
license: MIT
---

# AI Agent Financial Guardrails

Use this skill whenever you build or prompt AI financial assistants, invoicing/refund agents, bookkeeping copilots, or MCP-enabled accounting workflows.

## Non-Negotiable Rules

1. **Never let an LLM calculate totals, taxes, FX, interest, or balances in free text.** Delegate every numeric step to deterministic pure-`BigInt` tools (`parse_money_exact`, `verify_double_entry_journal`, `reconcile_three_way`, `calculate_tax_2026`, `calculate_global_tax_and_vat`).
2. **Validate every agent-proposed journal entry before approval.** Always call `verify_double_entry_journal` and reject drafts with non-zero `driftMinor`.
3. **Refuse to guess missing figures.** When source statements, tax residency, or invoice dates are absent, state what is missing instead of inventing estimates.
4. **Keep agents read-only / draft-only for financial mutations.** Never execute bank transfers, statutory filings, or ERP writes automatically from model output.
5. **Label statutory outputs honestly.** Always append `"Indicative estimate — verify with a licensed CPA / CA / tax advisor"`.

## MCP Server Configuration

```json
{
  "mcpServers": {
    "suranyx-ledger": {
      "command": "npx",
      "args": ["-y", "@suranyx/ledger-core", "mcp"]
    }
  }
}
```

## Available Deterministic Tools (12)

- `parse_money_exact`: Parse messy strings (`"S$499.99"`, `"₹(45,000.00)"`) into exact `BigInt` minor units.
- `verify_double_entry_journal`: Enforce `debits === credits` per currency with `driftMinor` and `SHA-256` hash.
- `reconcile_three_way`: `O(N)` reconciliation across bank exports, books, and GST records (`0n` drift).
- `sanitize_csv_dde`: Neutralize spreadsheet formula-injection payloads.
- `calculate_tax_2026`: India Tax Year 2026–27 (Income-tax Act, 2025) engine.
- `calculate_global_tax_and_vat`: `US`, `UK`, `EU_GLOBAL`, and `IN` estimators and VAT/GST splitters.
- `verify_audit_manifest`: Build or verify tamper-evident `SHA-256` audit manifests.
- `verify_agent_financial_output`: Audit LLM claims & prose against pure-`BigInt` ground truth (`VERIFIED`, `DRIFT_DETECTED`, `CURRENCY_MISMATCH`, `REFUSE_TO_GUESS`).
- `audit_financial_file`: Audit Stripe, PayPal, Wise, Revolut, OFX/QFX, Mercury, Chase, HDFC & generic CSVs for drift, duplicates, DDE & XXE.
- `scan_financial_code`: Scan TS/JS/Python/SQL source code for `FIN-001`..`FIN-010` bugs (float math, missing idempotency, mutable ledgers, raw CSV joins, cross-currency `SUM()`).
- `autofix_financial_code`: Apply provably safe deterministic codemods (`FIN-004`, `FIN-002`, `FIN-007`, `FIN-008`) and return `fixedSource`, `unifiedDiff`, and `manualFindings` without corrupting complex ASTs.
- `calculate_saas_metrics`: Compute exact pure-`BigInt` MRR/ARR/ARPU, NRR/GRR/Churn/Quick Ratio, Cash Runway (`DEFAULT_ALIVE`/`DEPLETED`/`CRITICAL`/`CAUTION`/`HEALTHY`), and Burn Multiple with zero division-by-zero crashes.

## One-Command Universal Agent Harness

```bash
# Configure 8 coding agents (Claude, Cursor, Windsurf, Codex, Antigravity, OpenCode, Cline, Pi)
# plus offline .agents/skills/ sync and Claude Code PostToolUse guardrail hooks
npx -y @suranyx/ledger-core init-agent --agents all --with-skills --with-claude-hooks
```

## Browser-Safe AI Guardrail SDK (`@suranyx/ledger-core/ai`)

```ts
import {
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
  verifyAgentFinancialOutput,
} from "@suranyx/ledger-core/ai";
```

Compile all 12 deterministic tools into OpenAI, Anthropic, Gemini, or Vercel AI SDK definitions with zero runtime dependencies and zero `node:*` imports.
