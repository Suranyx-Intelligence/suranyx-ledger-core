/**
 * Production Recipe 2 — Zero-Hallucination AI Refund Agent Middleware
 *
 * Demonstrates:
 *  - Exporting all 10 deterministic tools for OpenAI, Anthropic, and Gemini
 *  - Executing exact pure-BigInt calculations outside the LLM
 *  - Blocking hallucinated totals (DRIFT_DETECTED) and ungrounded claims (REFUSE_TO_GUESS)
 *    before any response reaches a customer
 *
 * Run: npx tsx recipes/ai-refund-agent-guardrail.ts
 */

import {
  executeFinancialTool,
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  verifyAgentFinancialOutput,
} from "../src/ai/index.js";
import { money } from "../src/money/index.js";

export const REFUND_AGENT_TOOLS = {
  openai: toOpenAITools(),
  anthropic: toAnthropicTools(),
  gemini: toGeminiTools(),
};

function computeAuthoritativeRefund(grossText: string, feeText: string) {
  const gross = executeFinancialTool("parse_money_exact", { value: grossText });
  const fee = executeFinancialTool("parse_money_exact", { value: feeText });
  if (!gross.ok || !fee.ok) {
    throw new Error("Could not parse refund figures deterministically.");
  }
  const grossData = gross.data as { amountMinor: string; currency: "USD" };
  const feeData = fee.data as { amountMinor: string; currency: "USD" };
  const grossMoney = money(BigInt(grossData.amountMinor), grossData.currency);
  const feeMoney = money(BigInt(feeData.amountMinor), feeData.currency);
  const netMoney = grossMoney.subtract(feeMoney);
  return {
    gross: grossMoney.format(),
    fee: feeMoney.format(),
    refund: netMoney.format(),
  };
}

function gateRefundReply(draftReply: string, groundTruth: Readonly<Record<string, string>>) {
  return verifyAgentFinancialOutput({
    agentText: draftReply,
    groundTruth,
  });
}

const truth = computeAuthoritativeRefund("$120.00", "$3.48");

// Case A: Exact grounded response -> SAFE TO SEND
const safeCheck = gateRefundReply(
  `Gross charge: ${truth.gross}, processor fee: ${truth.fee}, net refund: ${truth.refund}.`,
  truth
);

// Case B: Hallucinated 1-cent refund error -> BLOCKED
const hallucinatedCheck = gateRefundReply(
  `Gross charge: ${truth.gross}, processor fee: ${truth.fee}, net refund: $116.53.`,
  truth
);

// Case C: Unbacked courtesy credit invented by the model -> BLOCKED
const unbackedCheck = verifyAgentFinancialOutput({
  claims: [{ label: "courtesy_credit", claimed: "$25.00" }],
});

console.log(
  "AGENT_TOOLS_READY:",
  `openai=${REFUND_AGENT_TOOLS.openai.length}`,
  `anthropic=${REFUND_AGENT_TOOLS.anthropic.length}`,
  `gemini=${REFUND_AGENT_TOOLS.gemini[0]!.functionDeclarations.length}`
);
console.log("CASE_A_SAFE:", safeCheck.verdict, `verified=${safeCheck.verified}`, `driftCount=${safeCheck.driftCount}`);
console.log("CASE_B_HALLUCINATED:", hallucinatedCheck.verdict, `verified=${hallucinatedCheck.verified}`, `driftCount=${hallucinatedCheck.driftCount}`);
console.log("CASE_C_UNBACKED:", unbackedCheck.verdict, `verified=${unbackedCheck.verified}`, `missing=${unbackedCheck.missingGroundTruthCount}`);
