/**
 * Runnable Example 11 — 10-Tool AI SDK Compilers, scan_financial_code & init-agent Preview
 * Run: npx tsx examples/11-agent-init-and-10-tools.ts
 */

import {
  FINANCIAL_TOOL_SCHEMAS,
  executeFinancialTool,
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
} from "../src/ai/index.js";
import { initAgentProject } from "../src/initAgent.js";

console.log(
  "TOOL_COMPILERS_10:",
  `canonical=${FINANCIAL_TOOL_SCHEMAS.length}`,
  `openai=${toOpenAITools().length}`,
  `anthropic=${toAnthropicTools().length}`,
  `gemini=${toGeminiTools()[0]!.functionDeclarations.length}`,
  `vercel=${Object.keys(toVercelAITools()).length}`
);

const scanRes = executeFinancialTool("scan_financial_code", {
  source: "const taxTotal = price * 1.18;\n",
  filePath: "billing.ts",
});
console.log(
  "SCAN_TOOL_RESULT:",
  scanRes.ok,
  `passedStrict=${(scanRes.data as { passedStrict: boolean }).passedStrict}`,
  `rule=${Object.keys((scanRes.data as { byRule: Record<string, number> }).byRule).join(",")}`
);

const preview = initAgentProject({ dryRun: true });
console.log(
  "INIT_AGENT_DRY_RUN:",
  `agents=${preview.agents.length}`,
  `planned=${preview.actions.length}`,
  `dryRun=${preview.dryRun}`
);
