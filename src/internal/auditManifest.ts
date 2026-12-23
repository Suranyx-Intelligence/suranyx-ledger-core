/**
 * Tamper-evident canonical JSON SHA-256 audit manifest builder & verifier.
 * Uses Node.js built-in `node:crypto` (zero external dependencies).
 */

import { createHash } from "node:crypto";
import {
  verifyEntryHashChain,
  type LedgerChainVerificationResult,
  type LedgerJournalEntry,
} from "../ledger/doubleEntryLedger.js";

export interface AuditManifestPayload {
  readonly schemaVersion: "1.0.0";
  readonly engine: "@suranyx/ledger-core";
  readonly generatedAtIst: string;
  readonly csvByteLength: number;
  readonly csvSha256: string;
  readonly rowCount: number;
  readonly conservationPassed: boolean;
  readonly currencyBuckets: readonly string[];
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface SignedAuditManifest extends AuditManifestPayload {
  readonly manifestDigest: string;
}

function canonicalizeValue(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(canonicalizeValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = canonicalizeValue(v);
      }
    }
    return out;
  }
  return value;
}

export function canonicalizeJson(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

export function computeSha256Hex(content: string | Uint8Array): string {
  const hash = createHash("sha256");
  if (typeof content === "string") {
    hash.update(content, "utf8");
  } else {
    hash.update(content);
  }
  return hash.digest("hex");
}

export function buildAuditManifest(params: {
  readonly csvText: string;
  readonly rowCount: number;
  readonly conservationPassed: boolean;
  readonly currencyBuckets: readonly string[];
  readonly generatedAtIst: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}): SignedAuditManifest {
  const payload: AuditManifestPayload = {
    schemaVersion: "1.0.0",
    engine: "@suranyx/ledger-core",
    generatedAtIst: params.generatedAtIst,
    csvByteLength: Buffer.byteLength(params.csvText, "utf8"),
    csvSha256: computeSha256Hex(params.csvText),
    rowCount: params.rowCount,
    conservationPassed: params.conservationPassed,
    currencyBuckets: [...params.currencyBuckets].sort(),
    ...(params.metadata ? { metadata: params.metadata } : {}),
  };
  return {
    ...payload,
    manifestDigest: computeSha256Hex(canonicalizeJson(payload)),
  };
}

export function verifyAuditManifestDigest(manifest: SignedAuditManifest): boolean {
  const { manifestDigest, ...payload } = manifest;
  if (!/^[a-f0-9]{64}$/.test(manifestDigest)) return false;
  return computeSha256Hex(canonicalizeJson(payload)) === manifestDigest;
}

/**
 * Node.js convenience wrapper verifying a double-entry ledger hash chain using SHA-256.
 */
export function verifyLedgerChainSha256(
  entries: readonly LedgerJournalEntry[]
): LedgerChainVerificationResult {
  return verifyEntryHashChain(entries, computeSha256Hex);
}
