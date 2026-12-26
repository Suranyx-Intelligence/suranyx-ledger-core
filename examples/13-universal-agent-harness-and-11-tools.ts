/**
 * Example 13 — Universal 2026 Agent Harness & 11-Tool AI SDK (`autofix_financial_code`)
 *
 * Run: npx tsx examples/13-universal-agent-harness-and-11-tools.ts
 */

import os from "node:os";
import path from "node:path";
import {
  executeFinancialTool,
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
} from "../src/ai/index.js";
import { initAgentProject } from "../src/initAgent.js";

console.log(
  `AI_SDK_TOOLS: openai=${toOpenAITools().length} anthropic=${toAnthropicTools().length} gemini=${toGeminiTools()[0]!.functionDeclarations.length} vercel=${Object.keys(toVercelAITools()).length}`
);

const sqlFix = executeFinancialTool("autofix_financial_code", {
  source: "CREATE TABLE payments (amount DOUBLE PRECISION NOT NULL, latitude FLOAT);\n",
  filePath: "payments.sql",
});
console.log("SQL_AUTOFIX_OK:", sqlFix.ok, "applied:", (sqlFix.data as { appliedCount: number }).appliedCount);
console.log((sqlFix.data as { unifiedDiff: string }).unifiedDiff.trimEnd());

const tsFix = executeFinancialTool("autofix_financial_code", {
  source: [
    "const amount = parseFloat(rawAmount);",
    "const csvLine = `${invoiceNote},${amount}`;",
    "const payload = JSON.stringify({ amountMinor: 100n });",
    "",
  ].join("\n"),
  filePath: "billing.ts",
});
console.log("TS_AUTOFIX_OK:", tsFix.ok, "applied:", (tsFix.data as { appliedCount: number }).appliedCount);

const preview = initAgentProject({
  targetDir: path.join(os.tmpdir(), "srx-ex13-dryrun-preview"),
  agents: ["all"],
  withSkills: true,
  withClaudeHooks: true,
  dryRun: true,
});
console.log(
  `HARNESS_DRY_RUN: agents=${preview.agents.length} plannedFiles=${preview.actions.length} withSkills=${preview.withSkills} withClaudeHooks=${preview.withClaudeHooks}`
);
