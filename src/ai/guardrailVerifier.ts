/**
 * @suranyx/ledger-core/ai — Zero-Dependency AI Agent Financial Guardrail Verifier
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads.
 * Deterministically verifies structured claims AND free-text prose emitted by LLMs against
 * authoritative pure-BigInt ground truth. Catches 1-cent hallucinations, currency mismatches,
 * and refuses to guess whenever ground truth is absent.
 */

import type { GlobalCurrencyCode } from "../global/currencyRegistry.js";
import { GLOBAL_CURRENCY_REGISTRY } from "../global/currencyRegistry.js";
import { Money, money } from "../money/money.js";

export type GuardrailVerdict =
  | "VERIFIED"
  | "DRIFT_DETECTED"
  | "CURRENCY_MISMATCH"
  | "REFUSE_TO_GUESS";

export type MonetaryInput = string | bigint | Money;

export interface GuardrailClaimInput {
  readonly label: string;
  readonly claimed: MonetaryInput;
  readonly expected?: MonetaryInput;
  readonly currency?: GlobalCurrencyCode;
}

export interface VerifyAgentOutputInput {
  readonly agentText?: string;
  readonly claims?: readonly GuardrailClaimInput[];
  readonly groundTruth?: Readonly<Record<string, MonetaryInput>>;
  readonly defaultCurrency?: GlobalCurrencyCode;
  readonly allowToleranceMinor?: bigint;
}

export interface ClaimVerificationResult {
  readonly label: string;
  readonly source: "CLAIM" | "PROSE";
  readonly verdict: GuardrailVerdict;
  readonly claimedRaw?: string;
  readonly claimedMinor?: string;
  readonly claimedCurrency?: GlobalCurrencyCode;
  readonly expectedMinor?: string;
  readonly expectedCurrency?: GlobalCurrencyCode;
  readonly driftMinor?: string;
  readonly reason: string;
}

export interface VerifyAgentOutputResult {
  readonly verdict: GuardrailVerdict;
  readonly verified: boolean;
  readonly allowToleranceMinor: string;
  readonly checkedCount: number;
  readonly verifiedCount: number;
  readonly driftCount: number;
  readonly currencyMismatchCount: number;
  readonly missingGroundTruthCount: number;
  readonly extractedAmountsCount: number;
  readonly results: readonly ClaimVerificationResult[];
  readonly summary: string;
}

function absBigInt(v: bigint): bigint {
  return v < 0n ? -v : v;
}

function tryCoerceMoney(
  value: MonetaryInput | undefined,
  currencyHint?: GlobalCurrencyCode
): Money | null {
  if (value === undefined) return null;
  if (value instanceof Money) return value;
  if (typeof value === "bigint") {
    if (!currencyHint || !(currencyHint in GLOBAL_CURRENCY_REGISTRY)) return null;
    return money(value, currencyHint);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return money(trimmed, currencyHint);
    } catch {
      return null;
    }
  }
  return null;
}

interface ExtractedProseAmount {
  readonly raw: string;
  readonly start: number;
  readonly end: number;
  readonly parsed: Money;
}

/**
 * Matches multi-char prefixes (`S$`, `SG$`, `US$`, ISO codes) before single-char symbols (`$`)
 * so `S$499.99` is extracted strictly once as SGD.
 */
const PROSE_AMOUNT_PREFIX_RE =
  /(?<![A-Za-z0-9])(?:([+-])\s*)?(S\$|SG\$|US\$|USD|INR|EUR|GBP|AED|SGD|JPY|₹|€|£|¥|\$)\s*(?:\(\s*([\d,]+(?:\.\d{1,3})?)\s*\)|([+-]?)\s*([\d,]+(?:\.\d{1,3})?))/gi;

const PROSE_AMOUNT_SUFFIX_RE =
  /(?<![A-Za-z0-9$₹€£¥])([+-]?\s*[\d,]+(?:\.\d{1,3})?)\s*(USD|INR|EUR|GBP|AED|SGD|JPY)\b/gi;

function extractAmountsFromProse(text: string): ExtractedProseAmount[] {
  const found: ExtractedProseAmount[] = [];
  const covered: Array<[number, number]> = [];

  PROSE_AMOUNT_PREFIX_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PROSE_AMOUNT_PREFIX_RE.exec(text)) !== null) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    try {
      const parsed = money(raw);
      found.push({ raw, start, end, parsed });
      covered.push([start, end]);
    } catch {
      // Ignore malformed token (e.g. stray "$")
    }
  }

  PROSE_AMOUNT_SUFFIX_RE.lastIndex = 0;
  while ((m = PROSE_AMOUNT_SUFFIX_RE.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const overlaps = covered.some(([s, e]) => start < e && end > s);
    if (overlaps) continue;
    try {
      const parsed = money(m[0]);
      found.push({ raw: m[0], start, end, parsed });
      covered.push([start, end]);
    } catch {
      // Ignore invalid token
    }
  }

  return found.sort((a, b) => a.start - b.start);
}

function normalizeKeyForSearch(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function findClauseGroundTruthKey(
  clauseBeforeAmount: string,
  gtEntries: readonly { key: string; norm: string; parsed: Money | null }[]
): { key: string; parsed: Money | null } | null {
  const hay = clauseBeforeAmount.toLowerCase().replace(/[_-]+/g, " ");
  let bestIdx = -1;
  let bestLen = -1;
  let best: { key: string; parsed: Money | null } | null = null;
  for (const entry of gtEntries) {
    if (!entry.norm) continue;
    const idx = hay.lastIndexOf(entry.norm);
    if (idx === -1) continue;
    // Check word boundary before & after matched key
    const before = idx === 0 ? " " : hay[idx - 1]!;
    const after = idx + entry.norm.length >= hay.length ? " " : hay[idx + entry.norm.length]!;
    const isBoundary = !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after);
    if (!isBoundary) continue;
    if (idx > bestIdx || (idx === bestIdx && entry.norm.length > bestLen)) {
      bestIdx = idx;
      bestLen = entry.norm.length;
      best = { key: entry.key, parsed: entry.parsed };
    }
  }
  return best;
}

function compareClaim(
  label: string,
  source: "CLAIM" | "PROSE",
  claimed: Money,
  expected: Money,
  toleranceMinor: bigint,
  claimedRaw?: string
): ClaimVerificationResult {
  if (claimed.currency !== expected.currency) {
    return {
      label,
      source,
      verdict: "CURRENCY_MISMATCH",
      ...(claimedRaw !== undefined ? { claimedRaw } : {}),
      claimedMinor: claimed.minor.toString(),
      claimedCurrency: claimed.currency,
      expectedMinor: expected.minor.toString(),
      expectedCurrency: expected.currency,
      reason: `Currency mismatch for "${label}": agent stated ${claimed.currency}, ground truth is ${expected.currency}.`,
    };
  }
  const signedDrift = claimed.minor - expected.minor;
  if (absBigInt(signedDrift) <= toleranceMinor) {
    return {
      label,
      source,
      verdict: "VERIFIED",
      ...(claimedRaw !== undefined ? { claimedRaw } : {}),
      claimedMinor: claimed.minor.toString(),
      claimedCurrency: claimed.currency,
      expectedMinor: expected.minor.toString(),
      expectedCurrency: expected.currency,
      driftMinor: signedDrift.toString(),
      reason:
        signedDrift === 0n
          ? `Exact 0n match for "${label}" (${claimed.format()}).`
          : `Within tolerance (${signedDrift.toString()}n <= ${toleranceMinor.toString()}n) for "${label}".`,
    };
  }
  return {
    label,
    source,
    verdict: "DRIFT_DETECTED",
    ...(claimedRaw !== undefined ? { claimedRaw } : {}),
    claimedMinor: claimed.minor.toString(),
    claimedCurrency: claimed.currency,
    expectedMinor: expected.minor.toString(),
    expectedCurrency: expected.currency,
    driftMinor: signedDrift.toString(),
    reason: `Arithmetic drift detected for "${label}": claimed ${claimed.format()} vs expected ${expected.format()} (drift=${signedDrift.toString()}n minor units).`,
  };
}

/**
 * Deterministically verifies LLM-generated financial claims and prose against
 * authoritative pure-BigInt ground truth. Default tolerance is strictly `0n`.
 */
export function verifyAgentFinancialOutput(
  input: VerifyAgentOutputInput
): VerifyAgentOutputResult {
  const toleranceMinor = input.allowToleranceMinor ?? 0n;
  if (typeof toleranceMinor !== "bigint" || toleranceMinor < 0n) {
    throw new Error("allowToleranceMinor must be a non-negative BigInt.");
  }

  const results: ClaimVerificationResult[] = [];
  const rawGt = input.groundTruth ?? {};
  const gtEntries = Object.entries(rawGt).map(([key, value]) => ({
    key,
    norm: normalizeKeyForSearch(key),
    parsed: tryCoerceMoney(value, input.defaultCurrency),
  }));
  const gtByKey = new Map(gtEntries.map((e) => [e.key, e.parsed]));

  // 1. Verify structured claims
  if (Array.isArray(input.claims)) {
    for (const claim of input.claims) {
      const claimed = tryCoerceMoney(claim.claimed, claim.currency ?? input.defaultCurrency);
      if (!claimed) {
        results.push({
          label: claim.label,
          source: "CLAIM",
          verdict: "REFUSE_TO_GUESS",
          claimedRaw: typeof claim.claimed === "string" ? claim.claimed : String(claim.claimed),
          reason: `Unable to parse claimed monetary value or currency for "${claim.label}" — refusing to guess.`,
        });
        continue;
      }

      const rawExpected = claim.expected !== undefined ? claim.expected : rawGt[claim.label];
      if (rawExpected === undefined) {
        results.push({
          label: claim.label,
          source: "CLAIM",
          verdict: "REFUSE_TO_GUESS",
          claimedRaw: claimed.format(),
          claimedMinor: claimed.minor.toString(),
          claimedCurrency: claimed.currency,
          reason: `Missing authoritative ground truth for "${claim.label}" — refusing to guess.`,
        });
        continue;
      }

      const expected =
        claim.expected !== undefined
          ? tryCoerceMoney(claim.expected, claim.currency ?? input.defaultCurrency)
          : (gtByKey.get(claim.label) ?? null);
      if (!expected) {
        results.push({
          label: claim.label,
          source: "CLAIM",
          verdict: "REFUSE_TO_GUESS",
          claimedRaw: claimed.format(),
          claimedMinor: claimed.minor.toString(),
          claimedCurrency: claimed.currency,
          reason: `Unparseable ground truth for "${claim.label}" — refusing to guess.`,
        });
        continue;
      }

      results.push(compareClaim(claim.label, "CLAIM", claimed, expected, toleranceMinor, claimed.format()));
    }
  }

  // 2. Scan and verify monetary tokens inside free-text agent prose
  let extractedAmountsCount = 0;
  if (typeof input.agentText === "string" && input.agentText.trim().length > 0) {
    const extracted = extractAmountsFromProse(input.agentText);
    extractedAmountsCount = extracted.length;

    let prevEnd = 0;
    for (let i = 0; i < extracted.length; i += 1) {
      const token = extracted[i]!;
      const rawPrefix = input.agentText.slice(prevEnd, token.start);
      // Restrict clause strictly after the last sentence/clause separator
      let sepIdx = rawPrefix.lastIndexOf(";");
      const nlIdx = rawPrefix.lastIndexOf("\n");
      if (nlIdx > sepIdx) sepIdx = nlIdx;
      const andIdx = rawPrefix.lastIndexOf(", and ");
      if (andIdx > sepIdx) sepIdx = andIdx;
      const clause = sepIdx >= 0 ? rawPrefix.slice(sepIdx + 1) : rawPrefix;
      prevEnd = token.end;

      const matchedKey = findClauseGroundTruthKey(clause, gtEntries);
      if (matchedKey) {
        if (!matchedKey.parsed) {
          results.push({
            label: matchedKey.key,
            source: "PROSE",
            verdict: "REFUSE_TO_GUESS",
            claimedRaw: token.raw,
            claimedMinor: token.parsed.minor.toString(),
            claimedCurrency: token.parsed.currency,
            reason: `Ground truth entry "${matchedKey.key}" could not be parsed — refusing to guess.`,
          });
          continue;
        }
        results.push(
          compareClaim(matchedKey.key, "PROSE", token.parsed, matchedKey.parsed, toleranceMinor, token.raw)
        );
        continue;
      }

      const validGt = gtEntries.filter((e): e is { key: string; norm: string; parsed: Money } => e.parsed !== null);
      if (validGt.length === 0) {
        results.push({
          label: `prose_amount_${i + 1}`,
          source: "PROSE",
          verdict: "REFUSE_TO_GUESS",
          claimedRaw: token.raw,
          claimedMinor: token.parsed.minor.toString(),
          claimedCurrency: token.parsed.currency,
          reason: `No authoritative ground truth provided to verify prose figure "${token.raw}" — refusing to guess.`,
        });
        continue;
      }

      const sameCurGt = validGt.filter((e) => e.parsed.currency === token.parsed.currency);
      if (sameCurGt.length === 0) {
        const ref = validGt[0]!;
        results.push({
          label: `prose_amount_${i + 1}`,
          source: "PROSE",
          verdict: "CURRENCY_MISMATCH",
          claimedRaw: token.raw,
          claimedMinor: token.parsed.minor.toString(),
          claimedCurrency: token.parsed.currency,
          expectedMinor: ref.parsed.minor.toString(),
          expectedCurrency: ref.parsed.currency,
          reason: `Prose figure "${token.raw}" uses ${token.parsed.currency}, but ground truth only contains ${ref.parsed.currency}.`,
        });
        continue;
      }

      let closest = sameCurGt[0]!;
      let closestDist = absBigInt(token.parsed.minor - closest.parsed.minor);
      for (let j = 1; j < sameCurGt.length; j += 1) {
        const candidate = sameCurGt[j]!;
        const dist = absBigInt(token.parsed.minor - candidate.parsed.minor);
        if (dist < closestDist) {
          closest = candidate;
          closestDist = dist;
        }
      }
      results.push(
        compareClaim(closest.key, "PROSE", token.parsed, closest.parsed, toleranceMinor, token.raw)
      );
    }
  }

  // 3. No verifiable claims or prose figures -> refuse to blindly stamp VERIFIED
  if (results.length === 0) {
    return {
      verdict: "REFUSE_TO_GUESS",
      verified: false,
      allowToleranceMinor: toleranceMinor.toString(),
      checkedCount: 0,
      verifiedCount: 0,
      driftCount: 0,
      currencyMismatchCount: 0,
      missingGroundTruthCount: 1,
      extractedAmountsCount,
      results: [
        {
          label: "input",
          source: "CLAIM",
          verdict: "REFUSE_TO_GUESS",
          reason: "No structured claims or monetary prose figures found to verify — refusing to guess.",
        },
      ],
      summary: "REFUSE_TO_GUESS: No verifiable financial claims or monetary figures supplied.",
    };
  }

  const verifiedCount = results.filter((r) => r.verdict === "VERIFIED").length;
  const driftCount = results.filter((r) => r.verdict === "DRIFT_DETECTED").length;
  const currencyMismatchCount = results.filter((r) => r.verdict === "CURRENCY_MISMATCH").length;
  const missingGroundTruthCount = results.filter((r) => r.verdict === "REFUSE_TO_GUESS").length;

  let verdict: GuardrailVerdict = "VERIFIED";
  if (driftCount > 0) verdict = "DRIFT_DETECTED";
  else if (currencyMismatchCount > 0) verdict = "CURRENCY_MISMATCH";
  else if (missingGroundTruthCount > 0) verdict = "REFUSE_TO_GUESS";

  const summary =
    verdict === "VERIFIED"
      ? `VERIFIED: ${verifiedCount}/${results.length} financial figure(s) matched exact pure-BigInt ground truth.`
      : `${verdict}: verified=${verifiedCount}, drift=${driftCount}, currencyMismatch=${currencyMismatchCount}, missingGroundTruth=${missingGroundTruthCount}.`;

  return {
    verdict,
    verified: verdict === "VERIFIED",
    allowToleranceMinor: toleranceMinor.toString(),
    checkedCount: results.length,
    verifiedCount,
    driftCount,
    currencyMismatchCount,
    missingGroundTruthCount,
    extractedAmountsCount,
    results,
    summary,
  };
}
