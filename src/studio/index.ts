/**
 * @suranyx/ledger-core/studio — Local-First Interactive Workbench Public Barrel
 *
 * Node.js >=20 only (uses `node:http`, `node:fs`, `node:path`).
 * Zero external runtime dependencies, zero telemetry, binds strictly to `127.0.0.1`.
 */

export {
  scanWorkspaceDirectory,
  serializeBigIntJson,
  startStudioServer,
  type StartStudioOptions,
  type StudioServerHandle,
} from "./studioServer.js";

export {
  BUGGY_CODE_SQL_SAMPLE,
  BUGGY_CODE_TS_SAMPLE,
  DUPLICATE_AND_DRIFT_SAMPLE,
  GUARDRAIL_DEMO_AGENT_TEXT,
  GUARDRAIL_DEMO_GROUND_TRUTH,
  HOSTILE_DDE_SAMPLE,
  LEDGER_STARTUP_MONTH_ENTRIES,
  OFX_SAMPLE,
  STRIPE_CLEAN_SAMPLE,
  getStudioFixturesPayload,
  type StudioDemoLedgerEntry,
  type StudioDemoLedgerLine,
} from "./studioFixtures.js";
