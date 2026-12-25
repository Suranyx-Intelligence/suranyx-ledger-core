/**
 * Runnable Example 10 — Local-First Zero-Dependency Studio Server Smoke Demo
 * Run: npx tsx examples/10-local-studio-server.ts
 */

import {
  LEDGER_STARTUP_MONTH_ENTRIES,
  STRIPE_CLEAN_SAMPLE,
  startStudioServer,
} from "../src/studio/index.js";

const studio = await startStudioServer({ port: 0, host: "127.0.0.1" });
try {
  const health = await fetch(`${studio.url}/api/health`).then((r) => r.json()) as { status: string; telemetry: boolean };
  const check = await fetch(`${studio.url}/api/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: STRIPE_CLEAN_SAMPLE, filenameHint: "stripe-balance-usd.csv" }),
  }).then((r) => r.json()) as { report: { passedStrict: boolean; totalDriftMinor: string } };
  const ledger = await fetch(`${studio.url}/api/ledger/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currency: "USD", entries: LEDGER_STARTUP_MONTH_ENTRIES }),
  }).then((r) => r.json()) as { chain: { valid: boolean; checkedCount: number }; balanceSheet: { balanced: boolean; driftMinor: string } };

  console.log("STUDIO_HEALTH:", health.status, "TELEMETRY:", health.telemetry);
  console.log("STUDIO_CHECK:", check.report.passedStrict, "DRIFT:", check.report.totalDriftMinor + "n");
  console.log(
    "STUDIO_LEDGER:",
    "chainValid=" + ledger.chain.valid,
    "blocks=" + ledger.chain.checkedCount,
    "bsBalanced=" + ledger.balanceSheet.balanced,
    "drift=" + ledger.balanceSheet.driftMinor + "n"
  );
} finally {
  await studio.close();
}
