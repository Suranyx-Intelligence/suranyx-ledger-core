/**
 * @suranyx/ledger-core/ledger — Browser-Safe SHA-256 Hash-Chained Immutable Ledger
 *
 * Strictly browser-safe: zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads.
 * Every posted entry is deep-frozen, SHA-256 hash-chained from `GENESIS_HASH`, protected by
 * idempotency keys (replays return identical entry; conflicting payloads throw), and
 * reversible strictly via append-only contra entries (`DEBIT <-> CREDIT`).
 */

import {
  LEDGER_GENESIS_PREV_HASH,
  LedgerImbalanceError,
  type LedgerAccountType,
  type LedgerSide,
} from "./doubleEntryLedger.js";
import { pureSha256Hex } from "./pureSha256.js";

export const GENESIS_HASH = LEDGER_GENESIS_PREV_HASH;

export class HashChainedLedgerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "HashChainedLedgerError";
    this.code = code;
  }
}

export interface HashChainedLineInput {
  readonly accountCode: string;
  readonly accountName?: string;
  readonly accountType: LedgerAccountType;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency: string;
}

export interface HashChainedLine {
  readonly accountCode: string;
  readonly accountName: string;
  readonly accountType: LedgerAccountType;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency: string;
}

export interface HashChainedPostInput {
  readonly idempotencyKey: string;
  readonly postedAtIso: string;
  readonly description: string;
  readonly reference?: string;
  readonly lines: readonly HashChainedLineInput[];
}

export interface HashChainedEntry {
  readonly seq: number;
  readonly idempotencyKey: string;
  readonly postedAtIso: string;
  readonly description: string;
  readonly reference?: string;
  readonly reversesSeq?: number;
  readonly lines: readonly HashChainedLine[];
  readonly prevHash: string;
  readonly entryHash: string;
}

export interface HashChainVerifyResult {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly headHash: string;
  readonly brokenAtSeq?: number;
  readonly reason?: string;
}

const VALID_ACCOUNT_TYPES = new Set<LedgerAccountType>([
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "REVENUE",
  "EXPENSE",
]);
const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

function canonicalizeEntryBody(entry: Omit<HashChainedEntry, "entryHash">): string {
  return JSON.stringify({
    seq: entry.seq,
    idempotencyKey: entry.idempotencyKey,
    postedAtIso: entry.postedAtIso,
    description: entry.description,
    reference: entry.reference ?? null,
    reversesSeq: entry.reversesSeq ?? null,
    prevHash: entry.prevHash,
    lines: entry.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      accountType: l.accountType,
      side: l.side,
      amountMinor: l.amountMinor.toString(),
      currency: l.currency,
    })),
  });
}

function canonicalizeRequestFingerprint(params: {
  readonly postedAtIso: string;
  readonly description: string;
  readonly reference?: string;
  readonly reversesSeq?: number;
  readonly lines: readonly HashChainedLine[];
}): string {
  return JSON.stringify({
    postedAtIso: params.postedAtIso,
    description: params.description,
    reference: params.reference ?? null,
    reversesSeq: params.reversesSeq ?? null,
    lines: params.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      accountType: l.accountType,
      side: l.side,
      amountMinor: l.amountMinor.toString(),
      currency: l.currency,
    })),
  });
}

function freezeEntry(entry: HashChainedEntry): HashChainedEntry {
  const frozenLines = Object.freeze(entry.lines.map((l) => Object.freeze({ ...l })));
  return Object.freeze({
    seq: entry.seq,
    idempotencyKey: entry.idempotencyKey,
    postedAtIso: entry.postedAtIso,
    description: entry.description,
    ...(entry.reference !== undefined ? { reference: entry.reference } : {}),
    ...(entry.reversesSeq !== undefined ? { reversesSeq: entry.reversesSeq } : {}),
    lines: frozenLines,
    prevHash: entry.prevHash,
    entryHash: entry.entryHash,
  });
}

function normalizeAndValidateLines(rawLines: readonly HashChainedLineInput[]): HashChainedLine[] {
  if (!Array.isArray(rawLines) || rawLines.length < 2) {
    throw new HashChainedLedgerError(
      "INSUFFICIENT_LINES",
      "A double-entry journal requires at least 2 lines."
    );
  }
  const perCurrency = new Map<string, { debits: bigint; credits: bigint }>();
  const lines: HashChainedLine[] = [];

  for (const raw of rawLines) {
    const accountCode = raw.accountCode.trim();
    if (!accountCode) {
      throw new HashChainedLedgerError("INVALID_ACCOUNT_CODE", "accountCode must be non-empty.");
    }
    if (!VALID_ACCOUNT_TYPES.has(raw.accountType)) {
      throw new HashChainedLedgerError("INVALID_ACCOUNT_TYPE", `Invalid accountType: ${String(raw.accountType)}`);
    }
    if (raw.side !== "DEBIT" && raw.side !== "CREDIT") {
      throw new HashChainedLedgerError("INVALID_SIDE", `Invalid side: ${String(raw.side)}`);
    }
    if (typeof raw.amountMinor !== "bigint" || raw.amountMinor <= 0n) {
      throw new HashChainedLedgerError(
        "INVALID_AMOUNT",
        `Line amountMinor must be a strictly positive BigInt on account "${accountCode}".`
      );
    }
    const currency = raw.currency.trim().toUpperCase();
    if (!ISO_CURRENCY_RE.test(currency)) {
      throw new HashChainedLedgerError("INVALID_CURRENCY", `Invalid ISO-4217 currency code: "${raw.currency}".`);
    }
    const accountName = raw.accountName?.trim() || accountCode;
    const bucket = perCurrency.get(currency) ?? { debits: 0n, credits: 0n };
    if (raw.side === "DEBIT") bucket.debits += raw.amountMinor;
    else bucket.credits += raw.amountMinor;
    perCurrency.set(currency, bucket);

    lines.push({
      accountCode,
      accountName,
      accountType: raw.accountType,
      side: raw.side,
      amountMinor: raw.amountMinor,
      currency,
    });
  }

  for (const [currency, totals] of perCurrency.entries()) {
    if (totals.debits !== totals.credits) {
      throw new LedgerImbalanceError(currency, totals.debits, totals.credits);
    }
  }
  return lines;
}

/**
 * Append-only, pure-BigInt, synchronous SHA-256 hash-chained immutable ledger.
 */
export class HashChainedLedger {
  private readonly entries: HashChainedEntry[] = [];
  private readonly byKey = new Map<string, { entry: HashChainedEntry; payloadHash: string }>();
  private readonly reversedSeqs = new Set<number>();

  get size(): number {
    return this.entries.length;
  }

  get headHash(): string {
    return this.entries.length === 0 ? GENESIS_HASH : this.entries[this.entries.length - 1]!.entryHash;
  }

  private commit(params: {
    readonly idempotencyKey: string;
    readonly postedAtIso: string;
    readonly description: string;
    readonly reference?: string;
    readonly reversesSeq?: number;
    readonly lines: readonly HashChainedLine[];
  }): HashChainedEntry {
    const idempotencyKey = params.idempotencyKey.trim();
    if (!idempotencyKey) {
      throw new HashChainedLedgerError("MISSING_IDEMPOTENCY_KEY", "idempotencyKey must be non-empty.");
    }
    const postedAtIso = params.postedAtIso.trim();
    if (!postedAtIso) {
      throw new HashChainedLedgerError("MISSING_TIMESTAMP", "postedAtIso must be non-empty.");
    }
    const description = params.description.trim();
    if (!description) {
      throw new HashChainedLedgerError("MISSING_DESCRIPTION", "description must be non-empty.");
    }
    const reference = params.reference !== undefined ? params.reference.trim() : undefined;

    const payloadHash = pureSha256Hex(
      canonicalizeRequestFingerprint({
        postedAtIso,
        description,
        ...(reference !== undefined ? { reference } : {}),
        ...(params.reversesSeq !== undefined ? { reversesSeq: params.reversesSeq } : {}),
        lines: params.lines,
      })
    );

    const existing = this.byKey.get(idempotencyKey);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new HashChainedLedgerError(
          "IDEMPOTENCY_CONFLICT",
          `Idempotency key "${idempotencyKey}" already committed with a different payload.`
        );
      }
      return existing.entry;
    }

    const base: Omit<HashChainedEntry, "entryHash"> = {
      seq: this.entries.length + 1,
      idempotencyKey,
      postedAtIso,
      description,
      ...(reference !== undefined ? { reference } : {}),
      ...(params.reversesSeq !== undefined ? { reversesSeq: params.reversesSeq } : {}),
      lines: params.lines,
      prevHash: this.headHash,
    };
    const entryHash = pureSha256Hex(canonicalizeEntryBody(base));
    const frozen = freezeEntry({ ...base, entryHash });
    this.entries.push(frozen);
    this.byKey.set(idempotencyKey, { entry: frozen, payloadHash });
    return frozen;
  }

  post(input: HashChainedPostInput): HashChainedEntry {
    const lines = normalizeAndValidateLines(input.lines);
    return this.commit({
      idempotencyKey: input.idempotencyKey,
      postedAtIso: input.postedAtIso,
      description: input.description,
      ...(input.reference !== undefined ? { reference: input.reference } : {}),
      lines,
    });
  }

  /**
   * Appends an immutable contra-entry reversing `targetSeqOrKey` (`DEBIT <-> CREDIT`).
   * Original entries are never deleted or mutated.
   */
  reverse(
    targetSeqOrKey: number | string,
    reversalIdempotencyKey: string,
    postedAtIso: string,
    reason?: string
  ): HashChainedEntry {
    const target =
      typeof targetSeqOrKey === "number"
        ? this.entries.find((e) => e.seq === targetSeqOrKey)
        : this.byKey.get(targetSeqOrKey.trim())?.entry;

    if (!target) {
      throw new HashChainedLedgerError(
        "TARGET_NOT_FOUND",
        `Cannot reverse unknown entry: ${String(targetSeqOrKey)}.`
      );
    }

    const revKey = reversalIdempotencyKey.trim();
    const existingReversal = this.byKey.get(revKey);
    const contraLines: HashChainedLine[] = target.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      accountType: l.accountType,
      side: l.side === "DEBIT" ? "CREDIT" : "DEBIT",
      amountMinor: l.amountMinor,
      currency: l.currency,
    }));
    const description = reason?.trim()
      ? `Reversal of #${target.seq}: ${reason.trim()}`
      : `Reversal of #${target.seq} (${target.idempotencyKey})`;

    if (this.reversedSeqs.has(target.seq) && !existingReversal) {
      throw new HashChainedLedgerError(
        "ALREADY_REVERSED",
        `Entry seq=${target.seq} has already been reversed.`
      );
    }

    const committed = this.commit({
      idempotencyKey: revKey,
      postedAtIso,
      description,
      reference: `REV-${target.seq}`,
      reversesSeq: target.seq,
      lines: contraLines,
    });
    this.reversedSeqs.add(target.seq);
    return committed;
  }

  /**
   * Returns a frozen snapshot of all deep-frozen entries in append order.
   */
  getEntries(): readonly HashChainedEntry[] {
    return Object.freeze([...this.entries]);
  }

  /**
   * Verifies every sequence number, `prevHash` link, SHA-256 digest, and per-currency
   * double-entry balance invariant across `entriesToVerify` (defaults to internal entries).
   */
  verifyChain(entriesToVerify: readonly HashChainedEntry[] = this.entries): HashChainVerifyResult {
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < entriesToVerify.length; i += 1) {
      const entry = entriesToVerify[i]!;
      const expectedSeq = i + 1;
      if (entry.seq !== expectedSeq) {
        return {
          valid: false,
          checkedCount: i,
          headHash: expectedPrev,
          brokenAtSeq: entry.seq,
          reason: `Sequence mismatch: expected ${expectedSeq}, got ${entry.seq}`,
        };
      }
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          checkedCount: i,
          headHash: expectedPrev,
          brokenAtSeq: entry.seq,
          reason: `prevHash link broken at seq=${entry.seq}`,
        };
      }
      const perCurrency = new Map<string, { debits: bigint; credits: bigint }>();
      for (const line of entry.lines) {
        const b = perCurrency.get(line.currency) ?? { debits: 0n, credits: 0n };
        if (line.side === "DEBIT") b.debits += line.amountMinor;
        else b.credits += line.amountMinor;
        perCurrency.set(line.currency, b);
      }
      for (const [currency, totals] of perCurrency.entries()) {
        if (totals.debits !== totals.credits) {
          return {
            valid: false,
            checkedCount: i,
            headHash: expectedPrev,
            brokenAtSeq: entry.seq,
            reason: `Double-entry imbalance for ${currency} at seq=${entry.seq}`,
          };
        }
      }
      const { entryHash, ...withoutHash } = entry;
      const recomputed = pureSha256Hex(canonicalizeEntryBody(withoutHash));
      if (recomputed !== entryHash) {
        return {
          valid: false,
          checkedCount: i,
          headHash: expectedPrev,
          brokenAtSeq: entry.seq,
          reason: `SHA-256 digest mismatch (tamper detected) at seq=${entry.seq}`,
        };
      }
      expectedPrev = entryHash;
    }
    return {
      valid: true,
      checkedCount: entriesToVerify.length,
      headHash: expectedPrev,
    };
  }
}
