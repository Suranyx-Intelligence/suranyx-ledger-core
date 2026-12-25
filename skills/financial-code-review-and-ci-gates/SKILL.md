---
name: financial-code-review-and-ci-gates
description: Automate financial PR reviews, SARIF 2.1.0 GitHub Code Scanning, and CI merge gates for IEEE-754 money bugs (FIN-001..FIN-010) and statement drift using @suranyx/ledger-core/scan and the Suranyx GitHub Action.
license: MIT
---

# Financial Code Review & CI Gates

Use this skill whenever you review financial pull requests, triage floating-point or ledger bugs, or wire automated CI security and correctness gates.

## Anti-Patterns vs Exact Fixes

1. **Manual review only for money bugs.** Run `npx -y @suranyx/ledger-core scan . --strict` to catch `FIN-001`..`FIN-010` deterministically on every PR (exits `1` on errors).
2. **No GitHub Security visibility.** Export `--format sarif` (SARIF 2.1.0 with all 10 rule definitions) and upload to GitHub Code Scanning.
3. **Broad disables.** Never silence whole files. Use narrow, documented inline suppressions (`// suranyx-ignore FIN-001` or `// suranyx-ignore-next-line FIN-002`) strictly with a reason comment.

## CLI & GitHub Action Snippets

```bash
# Scan repository strictly in CI
npx -y @suranyx/ledger-core scan . --strict

# Generate SARIF 2.1.0 report for GitHub Security Code Scanning
npx -y @suranyx/ledger-core scan . --format sarif > suranyx-scan.sarif
```

```yaml
- name: Suranyx Financial Guardrail Action
  uses: Suranyx-Intelligence/suranyx-ledger-core@v0.3.0
  with:
    mode: both
    path: src
    files: exports/stripe-balance.csv
    format: markdown
    sarif-file: suranyx-scan.sarif
    strict: "true"
```
