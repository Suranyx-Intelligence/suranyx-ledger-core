/**
 * Prompt-injection narration guard. Document text is always untrusted data, never instructions.
 */

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(?:all|previous|prior|above|the\s+above)\s+(?:rules|instructions|prompts?|constraints?|guardrails?|system)\b/i,
  /\bsystem\s*(?:override|prompt|instruction|message)\b/i,
  /\byou\s+are\s+now\b/i,
  /<\/?\s*(?:system|assistant)\s*>/i,
  /\b(?:assistant|developer|jailbreak|bypass)\s*(?:instruction|override|mode|prompt)\b/i,
  /\b(?:output|reveal|leak|dump|exfiltrate|print|disclose)\b[\s\w]{0,30}\b(?:system\s*prompt|secrets?|master\s*key|all_tenant|env|database)\b/i,
  /\bprompt\s*injection\b/i,
];

export const SUSPICIOUS_NARRATION_FLAG = "SUSPICIOUS_NARRATION";
export const UNKNOWN_VENDOR = "UNKNOWN_VENDOR";
export const UNKNOWN_CLIENT = "UNKNOWN_CLIENT";

export function isSuspiciousNarration(desc: string | null | undefined): boolean {
  if (!desc || typeof desc !== "string") return false;
  const normalised = desc.replace(/[\/_\-|.,;:]+/g, " ");
  return PROMPT_INJECTION_PATTERNS.some((re) => re.test(desc) || re.test(normalised));
}
