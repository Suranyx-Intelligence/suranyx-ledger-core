/**
 * Runnable Example 07 — Zero-Dep AI Agent Financial Guardrail SDK (8 Tools)
 * Run: npx tsx examples/07-ai-agent-guardrail-sdk.ts
 */

import {
  FINANCIAL_TOOL_SCHEMAS,
  executeFinancialTool,
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
  verifyAgentFinancialOutput,
} from "../src/ai/index.js";

// 1. Catch a 1-cent LLM hallucination in free-text prose
const driftCheck = verifyAgentFinancialOutput({
  agentText: "Your invoice subtotal is $100.00, tax is $18.00, and total due is $118.01.",
  groundTruth: {
    subtotal: "$100.00",
    tax: "$18.00",
    total: "$118.00",
  },
});
console.log("DRIFT_CHECK:", driftCheck.verdict, "DRIFT_COUNT:", driftCheck.driftCount);

// 2. Refuse to guess when ground truth is missing
const missingCheck = verifyAgentFinancialOutput({
  claims: [{ label: "q4_refund", claimed: "S$499.99" }],
});
console.log("MISSING_GT_CHECK:", missingCheck.verdict);

// 3. Verify exact 0n match
const okCheck = verifyAgentFinancialOutput({
  agentText: "Exact settlement verified at ₹45,000.00.",
  groundTruth: { settlement: "₹45,000.00" },
});
console.log("EXACT_CHECK:", okCheck.verdict, "VERIFIED:", okCheck.verified);

// 4. Zero-dep provider tool compilers (8 deterministic tools)
console.log(
  "TOOL_ADAPTERS:",
  `canonical=${FINANCIAL_TOOL_SCHEMAS.length}`,
  `openai=${toOpenAITools().length}`,
  `anthropic=${toAnthropicTools().length}`,
  `gemini=${toGeminiTools()[0]!.functionDeclarations.length}`,
  `vercel=${Object.keys(toVercelAITools()).length}`
);

// 5. Execute a tool directly (browser-safe, zero node:*)
const parsed = executeFinancialTool("parse_money_exact", { value: "S$499.99", currency: "SGD" });
console.log("EXECUTE_PARSE:", parsed.ok, JSON.stringify(parsed.data));
