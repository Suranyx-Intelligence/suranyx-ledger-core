## Summary

<!-- Briefly describe what changed and why. -->

## Maintainer Checklist

- [ ] Zero runtime dependencies added (`"dependencies": {}` in `package.json`).
- [ ] Zero floating-point currency math (`parseFloat`, `Number(x) * 100`, or `Math.*` on money).
- [ ] Zero `node:*`, `Math.*`, or wall-clock reads inside browser-safe subpaths (`src/tax/**`, `src/ledger/**`, `src/global/**`).
- [ ] `npx tsc --noEmit`, `npm run build`, and `npm test` all pass cleanly.
- [ ] `node scripts/verify-clean-release.mjs` passes (`ALL_LEAK_CHECKS_PASS`).
- [ ] Synthetic data only — zero personal data, credentials, real statements, or machine paths.
