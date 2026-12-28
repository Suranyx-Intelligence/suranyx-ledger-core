# Reproducible Benchmarks (`BENCHMARKS.md`)

Measured locally with **zero external dependencies** against compiled `dist/` output on **Node.js `v24.13.0`** (`win32-x64`, `AMD Ryzen 5 5600H with Radeon Graphics`).

> Measured locally; run `npm run build && npm run bench:all` (and `npm run bench`) to reproduce on your hardware.

## Summary (`npm run bench:all`)

| Benchmark | Workload | Time | Throughput | Accuracy / Drift |
|---|---|---:|---:|---|
| **Float vs `BigInt` Conservation** | `10,000` rows (`+18% GST`) | `4.95 ms` | `2,020,774/s` | `BigInt` `0n` vs Float `11.5999999980` |
| **SHA-256 Ledger & Statements** | `1,000` balanced entries + `verifyChain()` + TB / P&L / BS | `169.39 ms` | `5,903/s` | `chain=true`, `BS=true`, drift `0n` |
| **Statement Auditor (`check`)** | `200` audits (`100` Stripe CSV + `100` OFX) | `98.54 ms` | `2,030/s` | Stripe `0n`, OFX `0n` |
| **Code Bug Scanner (`scan`)** | `100` TS files + SARIF 2.1.0 (`36,541 B`) | `30.61 ms` | `3,267/s` | `40` findings caught |
| **Metrics, QBO/Xero & HTML Certs** | `1,000` metrics + `100` QBO/Xero/SHA-256 certs | `79.53 ms` | `12,574/s` | `verified=true`, drift `0n` |

## `O(N)` 3-Way Reconciler (`npm run bench`)

```text
Rows processed   : 10,000 (5,000 bank + 4,500 books + 500 GST)
Elapsed time     : 309.24 ms
Throughput       : 32,337 rows/sec
Matched count    : 4500
Findings emitted : 5025
Conservation     : drift=0n (EXACT ZERO DRIFT)
```

## IEEE-754 Float vs Pure `BigInt` Proof

| Workload | IEEE-754 JS `Number` | Absolute Drift | `@suranyx/ledger-core` (`BigInt`) | Conservation Drift |
|---|---:|---:|---:|---:|
| `3,000` fractional rows + `18% GST` | `38012.5199999998` | `3.4800000002` | `38016.00` | **`0n`** |
| `10,000` fractional rows + `18% GST` | `126708.4000000020` | `11.5999999980` | `126720.00` | **`0n`** |

## Footprint & Zero-Dependency Budget

| Property | Value |
|---|---|
| Runtime `dependencies` | `{}` (`0` external packages) |
| Public ESM Subpaths | `11` (`.`, `./studio`, `./scan`, `./money`, `./ledger`, `./metrics`, `./ai`, `./check`, `./global`, `./tax`, `./mcp`) |
| Browser-Safe Subpaths (`0` `node:*`, `0` `Math.*`, `0` wall-clock) | `8` (`./scan`, `./money`, `./ledger`, `./metrics`, `./ai`, `./check`, `./global`, `./tax`) + `src/report` |
| Bundled MIT Agent Skills (`skills/*/SKILL.md`) | `10` (LF-only) |
| Deterministic MCP Tools | `12` |

## Reproduce Locally

```bash
npm ci
npm run build
npm run bench:all
npm run bench
```
