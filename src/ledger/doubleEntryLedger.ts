/**
 * @suranyx/ledger-core/ledger — Browser-Safe Pure-BigInt Double-Entry Ledger Kernel
 *
 * Strictly zero `node:*` imports, zero `Math.*` calls, and zero external dependencies.
 * Runs identically in Node.js, browsers, Cloudflare Workers, Vercel Edge, Deno, and Bun.
 *
 * Invariants:
 *   1. Every journal entry balances per ISO-4217 currency: sum(DEBIT) === sum(CREDIT) (drift === 0n).
 *   2. Every posting line uses strictly positive BigInt integer minor units (`amountMinor > 0n`).
 *   3. Re-posting the same `idempotencyKey` returns the existing entry (zero double-counting).
 *   4. Cross-currency contamination is impossible — accounts & trial-balance buckets stay isolated.
 *   5. All snapshots serialize cleanly to JSON (BigInt encoded as decimal string).
 */

export type LedgerAccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
export type LedgerSide = "DEBIT" | "CREDIT";
export type LedgerHashFn = (canonicalInput: string) => string;

export const LEDGER_GENESIS_PREV_HASH = "0".repeat(64);

export class LedgerValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "LedgerValidationError";
    this.code = code;
  }
}

export class LedgerImbalanceError extends Error {
  readonly code = "LEDGER_IMBALANCE";
  readonly currency: string;
  readonly debitsMinor: bigint;
  readonly creditsMinor: bigint;
  readonly driftMinor: bigint;

  constructor(currency: string, debitsMinor: bigint, creditsMinor: bigint) {
    const driftMinor = debitsMinor - creditsMinor;
    super(
      `Journal entry imbalanced for ${currency}: debits=${debitsMinor.toString()}n credits=${creditsMinor.toString()}n drift=${driftMinor.toString()}n`
    );
    this.name = "LedgerImbalanceError";
    this.currency = currency;
    this.debitsMinor = debitsMinor;
    this.creditsMinor = creditsMinor;
    this.driftMinor = driftMinor;
  }
}

export interface LedgerAccountInput {
  readonly code: string;
  readonly name: string;
  readonly type: LedgerAccountType;
  readonly currency: string;
}

export interface LedgerAccount {
  readonly code: string;
  readonly name: string;
  readonly type: LedgerAccountType;
  readonly currency: string;
}

export interface LedgerEntryLineInput {
  readonly accountCode: string;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency: string;
}

export interface LedgerEntryLine {
  readonly accountCode: string;
  readonly side: LedgerSide;
  readonly amountMinor: bigint;
  readonly currency: string;
}

export interface PostLedgerEntryInput {
  readonly idempotencyKey: string;
  readonly postedAtIso: string;
  readonly description: string;
  readonly lines: readonly LedgerEntryLineInput[];
  readonly reference?: string;
}

export interface LedgerJournalEntry {
  readonly seq: number;
  readonly idempotencyKey: string;
  readonly postedAtIso: string;
  readonly description: string;
  readonly reference?: string;
  readonly lines: readonly LedgerEntryLine[];
  readonly prevHash: string;
  readonly entryHash?: string;
}

export interface LedgerTrialBalanceBucket {
  readonly currency: string;
  readonly totalDebitsMinor: bigint;
  readonly totalCreditsMinor: bigint;
  readonly driftMinor: bigint;
  readonly isBalanced: boolean;
}

export interface LedgerTrialBalance {
  readonly entryCount: number;
  readonly accountCount: number;
  readonly isBalanced: boolean;
  readonly bucketsByCurrency: Readonly<Record<string, LedgerTrialBalanceBucket>>;
}

export interface SerializedLedgerLine {
  readonly accountCode: string;
  readonly side: LedgerSide;
  readonly amountMinor: string;
  readonly currency: string;
}

export interface SerializedLedgerEntry {
  readonly seq: number;
  readonly idempotencyKey: string;
  readonly postedAtIso: string;
  readonly description: string;
  readonly reference?: string;
  readonly lines: readonly SerializedLedgerLine[];
  readonly prevHash: string;
  readonly entryHash?: string;
}

export interface LedgerSnapshot {
  readonly schemaVersion: "1.0.0";
  readonly accounts: readonly LedgerAccount[];
  readonly entries: readonly SerializedLedgerEntry[];
}

export interface CreateLedgerOptions {
  /** Optional hash function (e.g. SHA-256 hex) to attach tamper-evident `entryHash` on each entry. */
  readonly hashFn?: LedgerHashFn;
}

export interface DoubleEntryLedger {
  defineAccount(account: LedgerAccountInput): LedgerAccount;
  postEntry(input: PostLedgerEntryInput): LedgerJournalEntry;
  getAccount(code: string): LedgerAccount | undefined;
  listAccounts(): readonly LedgerAccount[];
  listEntries(): readonly LedgerJournalEntry[];
  getAccountBalance(accountCode: string): bigint;
  getAccountRawTotals(accountCode: string): {
    readonly debitsMinor: bigint;
    readonly creditsMinor: bigint;
    readonly currency: string;
  };
  getTrialBalance(): LedgerTrialBalance;
  toJsonSnapshot(): LedgerSnapshot;
  toJsonString(space?: number): string;
}

export interface LedgerChainVerificationResult {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly brokenAtSeq?: number;
  readonly reason?: string;
}

const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

function normalizeIsoCurrency(raw: string): string {
  const iso = raw.trim().toUpperCase();
  if (!ISO_CURRENCY_RE.test(iso)) {
    throw new LedgerValidationError("INVALID_CURRENCY", `Invalid ISO-4217 currency code: "${raw}"`);
  }
  return iso;
}

function isDebitNormal(type: LedgerAccountType): boolean {
  return type === "ASSET" || type === "EXPENSE";
}

function cloneEntry(entry: LedgerJournalEntry): LedgerJournalEntry {
  return {
    seq: entry.seq,
    idempotencyKey: entry.idempotencyKey,
    postedAtIso: entry.postedAtIso,
    description: entry.description,
    ...(entry.reference !== undefined ? { reference: entry.reference } : {}),
    lines: entry.lines.map((l) => ({ ...l })),
    prevHash: entry.prevHash,
    ...(entry.entryHash !== undefined ? { entryHash: entry.entryHash } : {}),
  };
}

/**
 * Produces a strictly deterministic canonical JSON payload for a ledger entry
 * (BigInt amounts serialized as decimal strings, fixed field ordering).
 */
export function canonicalizeLedgerEntryPayload(
  entry: Omit<LedgerJournalEntry, "entryHash">
): string {
  const canonical = {
    seq: entry.seq,
    idempotencyKey: entry.idempotencyKey,
    postedAtIso: entry.postedAtIso,
    description: entry.description,
    reference: entry.reference ?? null,
    prevHash: entry.prevHash,
    lines: entry.lines.map((l) => ({
      accountCode: l.accountCode,
      side: l.side,
      amountMinor: l.amountMinor.toString(),
      currency: l.currency,
    })),
  };
  return JSON.stringify(canonical);
}

/**
 * Attaches a deterministic hash chain across a sequence of ledger entries using
 * the caller-supplied hash function (e.g. Node `computeSha256Hex` or WebCrypto digest).
 */
export function sealLedgerEntries(
  entries: readonly LedgerJournalEntry[],
  hashFn: LedgerHashFn
): LedgerJournalEntry[] {
  const sealed: LedgerJournalEntry[] = [];
  let prevHash = LEDGER_GENESIS_PREV_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const src = entries[i]!;
    const base: Omit<LedgerJournalEntry, "entryHash"> = {
      seq: i + 1,
      idempotencyKey: src.idempotencyKey,
      postedAtIso: src.postedAtIso,
      description: src.description,
      ...(src.reference !== undefined ? { reference: src.reference } : {}),
      lines: src.lines.map((l) => ({ ...l })),
      prevHash,
    };
    const entryHash = hashFn(canonicalizeLedgerEntryPayload(base));
    sealed.push({ ...base, entryHash });
    prevHash = entryHash;
  }
  return sealed;
}

/**
 * Verifies sequential ordering, `prevHash` links, and entry digests for a hash-chained ledger.
 * Detects even a 1-minor-unit modification, deletion, insertion, or reorder immediately.
 */
export function verifyEntryHashChain(
  entries: readonly LedgerJournalEntry[],
  hashFn: LedgerHashFn
): LedgerChainVerificationResult {
  let expectedPrev = LEDGER_GENESIS_PREV_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const expectedSeq = i + 1;
    if (entry.seq !== expectedSeq) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSeq: entry.seq,
        reason: `Sequence mismatch: expected seq=${expectedSeq}, got seq=${entry.seq}`,
      };
    }
    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSeq: entry.seq,
        reason: `prevHash link broken at seq=${entry.seq}`,
      };
    }
    if (!entry.entryHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSeq: entry.seq,
        reason: `Missing entryHash at seq=${entry.seq}`,
      };
    }
    const { entryHash, ...withoutHash } = entry;
    const recomputed = hashFn(canonicalizeLedgerEntryPayload(withoutHash));
    if (recomputed !== entryHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSeq: entry.seq,
        reason: `Digest mismatch (tamper detected) at seq=${entry.seq}`,
      };
    }
    expectedPrev = entryHash;
  }
  return { valid: true, checkedCount: entries.length };
}

/**
 * Creates a fresh, pure-BigInt, multi-currency isolated double-entry ledger instance.
 */
export function createLedger(options: CreateLedgerOptions = {}): DoubleEntryLedger {
  const hashFn = options.hashFn;
  const accounts = new Map<string, LedgerAccount>();
  const accountTotals = new Map<string, { debits: bigint; credits: bigint }>();
  const entries: LedgerJournalEntry[] = [];
  const entriesByKey = new Map<string, LedgerJournalEntry>();
  const currencyTotals = new Map<string, { debits: bigint; credits: bigint }>();

  function defineAccount(input: LedgerAccountInput): LedgerAccount {
    const code = input.code.trim();
    const name = input.name.trim();
    if (!code) {
      throw new LedgerValidationError("INVALID_ACCOUNT_CODE", "Account code must be non-empty.");
    }
    if (!name) {
      throw new LedgerValidationError("INVALID_ACCOUNT_NAME", "Account name must be non-empty.");
    }
    const currency = normalizeIsoCurrency(input.currency);
    const existing = accounts.get(code);
    if (existing) {
      if (existing.type !== input.type || existing.currency !== currency) {
        throw new LedgerValidationError(
          "ACCOUNT_CONFLICT",
          `Account "${code}" already exists with different type/currency.`
        );
      }
      return { ...existing };
    }
    const account: LedgerAccount = { code, name, type: input.type, currency };
    accounts.set(code, account);
    accountTotals.set(code, { debits: 0n, credits: 0n });
    return { ...account };
  }

  function postEntry(input: PostLedgerEntryInput): LedgerJournalEntry {
    const idempotencyKey = input.idempotencyKey.trim();
    if (!idempotencyKey) {
      throw new LedgerValidationError("MISSING_IDEMPOTENCY_KEY", "idempotencyKey must be non-empty.");
    }
    const replay = entriesByKey.get(idempotencyKey);
    if (replay) {
      return cloneEntry(replay);
    }
    if (!input.postedAtIso.trim()) {
      throw new LedgerValidationError("MISSING_TIMESTAMP", "postedAtIso must be non-empty.");
    }
    if (!input.description.trim()) {
      throw new LedgerValidationError("MISSING_DESCRIPTION", "description must be non-empty.");
    }
    if (input.lines.length < 2) {
      throw new LedgerValidationError(
        "INSUFFICIENT_LINES",
        "Double-entry journal requires at least 2 posting lines."
      );
    }

    const normalizedLines: LedgerEntryLine[] = [];
    const perCurrency = new Map<string, { debits: bigint; credits: bigint }>();

    for (const rawLine of input.lines) {
      const accountCode = rawLine.accountCode.trim();
      const acct = accounts.get(accountCode);
      if (!acct) {
        throw new LedgerValidationError(
          "UNKNOWN_ACCOUNT",
          `Unknown account code: "${accountCode}". Define accounts before posting.`
        );
      }
      if (typeof rawLine.amountMinor !== "bigint" || rawLine.amountMinor <= 0n) {
        throw new LedgerValidationError(
          "INVALID_AMOUNT_MINOR",
          `Line amountMinor must be a strictly positive BigInt (> 0n) on account "${accountCode}".`
        );
      }
      const currency = normalizeIsoCurrency(rawLine.currency);
      if (acct.currency !== currency) {
        throw new LedgerValidationError(
          "ACCOUNT_CURRENCY_MISMATCH",
          `Account "${accountCode}" is denominated in ${acct.currency}, received ${currency}.`
        );
      }
      if (rawLine.side !== "DEBIT" && rawLine.side !== "CREDIT") {
        throw new LedgerValidationError("INVALID_SIDE", `Line side must be DEBIT or CREDIT.`);
      }

      const bucket = perCurrency.get(currency) ?? { debits: 0n, credits: 0n };
      if (rawLine.side === "DEBIT") {
        bucket.debits += rawLine.amountMinor;
      } else {
        bucket.credits += rawLine.amountMinor;
      }
      perCurrency.set(currency, bucket);
      normalizedLines.push({
        accountCode,
        side: rawLine.side,
        amountMinor: rawLine.amountMinor,
        currency,
      });
    }

    // Enforce strict per-currency double-entry conservation before mutating any state.
    for (const [currency, totals] of perCurrency.entries()) {
      if (totals.debits !== totals.credits) {
        throw new LedgerImbalanceError(currency, totals.debits, totals.credits);
      }
    }

    const prevHash =
      entries.length === 0
        ? LEDGER_GENESIS_PREV_HASH
        : (entries[entries.length - 1]!.entryHash ?? LEDGER_GENESIS_PREV_HASH);

    const baseEntry: Omit<LedgerJournalEntry, "entryHash"> = {
      seq: entries.length + 1,
      idempotencyKey,
      postedAtIso: input.postedAtIso.trim(),
      description: input.description.trim(),
      ...(input.reference !== undefined ? { reference: input.reference.trim() } : {}),
      lines: normalizedLines,
      prevHash,
    };

    const finalEntry: LedgerJournalEntry = hashFn
      ? { ...baseEntry, entryHash: hashFn(canonicalizeLedgerEntryPayload(baseEntry)) }
      : baseEntry;

    // Commit balances & entry atomically after all invariants succeed.
    for (const line of normalizedLines) {
      const aTot = accountTotals.get(line.accountCode)!;
      const cTot = currencyTotals.get(line.currency) ?? { debits: 0n, credits: 0n };
      if (line.side === "DEBIT") {
        aTot.debits += line.amountMinor;
        cTot.debits += line.amountMinor;
      } else {
        aTot.credits += line.amountMinor;
        cTot.credits += line.amountMinor;
      }
      currencyTotals.set(line.currency, cTot);
    }

    entries.push(finalEntry);
    entriesByKey.set(idempotencyKey, finalEntry);
    return cloneEntry(finalEntry);
  }

  function getAccount(code: string): LedgerAccount | undefined {
    const found = accounts.get(code.trim());
    return found ? { ...found } : undefined;
  }

  function listAccounts(): readonly LedgerAccount[] {
    return Array.from(accounts.values()).map((a) => ({ ...a }));
  }

  function listEntries(): readonly LedgerJournalEntry[] {
    return entries.map(cloneEntry);
  }

  function getAccountRawTotals(accountCode: string) {
    const acct = accounts.get(accountCode.trim());
    if (!acct) {
      throw new LedgerValidationError("UNKNOWN_ACCOUNT", `Unknown account code: "${accountCode}"`);
    }
    const tot = accountTotals.get(acct.code)!;
    return {
      debitsMinor: tot.debits,
      creditsMinor: tot.credits,
      currency: acct.currency,
    };
  }

  function getAccountBalance(accountCode: string): bigint {
    const acct = accounts.get(accountCode.trim());
    if (!acct) {
      throw new LedgerValidationError("UNKNOWN_ACCOUNT", `Unknown account code: "${accountCode}"`);
    }
    const tot = accountTotals.get(acct.code)!;
    return isDebitNormal(acct.type) ? tot.debits - tot.credits : tot.credits - tot.debits;
  }

  function getTrialBalance(): LedgerTrialBalance {
    const bucketsByCurrency: Record<string, LedgerTrialBalanceBucket> = {};
    let allBalanced = true;
    const sortedCodes = Array.from(currencyTotals.keys()).sort();
    for (const currency of sortedCodes) {
      const tot = currencyTotals.get(currency)!;
      const driftMinor = tot.debits - tot.credits;
      const isBalanced = driftMinor === 0n;
      if (!isBalanced) allBalanced = false;
      bucketsByCurrency[currency] = {
        currency,
        totalDebitsMinor: tot.debits,
        totalCreditsMinor: tot.credits,
        driftMinor,
        isBalanced,
      };
    }
    return {
      entryCount: entries.length,
      accountCount: accounts.size,
      isBalanced: allBalanced,
      bucketsByCurrency,
    };
  }

  function toJsonSnapshot(): LedgerSnapshot {
    return {
      schemaVersion: "1.0.0",
      accounts: listAccounts(),
      entries: entries.map((e) => ({
        seq: e.seq,
        idempotencyKey: e.idempotencyKey,
        postedAtIso: e.postedAtIso,
        description: e.description,
        ...(e.reference !== undefined ? { reference: e.reference } : {}),
        lines: e.lines.map((l) => ({
          accountCode: l.accountCode,
          side: l.side,
          amountMinor: l.amountMinor.toString(),
          currency: l.currency,
        })),
        prevHash: e.prevHash,
        ...(e.entryHash !== undefined ? { entryHash: e.entryHash } : {}),
      })),
    };
  }

  function toJsonString(space?: number): string {
    return JSON.stringify(toJsonSnapshot(), null, space);
  }

  return {
    defineAccount,
    postEntry,
    getAccount,
    listAccounts,
    listEntries,
    getAccountBalance,
    getAccountRawTotals,
    getTrialBalance,
    toJsonSnapshot,
    toJsonString,
  };
}

/**
 * Rehydrates a `DoubleEntryLedger` strictly from a JSON snapshot object or JSON string,
 * re-validating every single double-entry conservation invariant (and hash chain when `hashFn` is passed).
 */
export function fromJsonSnapshot(
  snapshotOrJson: LedgerSnapshot | string,
  options: CreateLedgerOptions = {}
): DoubleEntryLedger {
  const parsed: unknown =
    typeof snapshotOrJson === "string" ? JSON.parse(snapshotOrJson) : snapshotOrJson;
  if (!parsed || typeof parsed !== "object") {
    throw new LedgerValidationError("INVALID_SNAPSHOT", "Ledger snapshot must be an object.");
  }
  const snap = parsed as Partial<LedgerSnapshot>;
  if (snap.schemaVersion !== "1.0.0" || !Array.isArray(snap.accounts) || !Array.isArray(snap.entries)) {
    throw new LedgerValidationError("INVALID_SNAPSHOT", "Unsupported or malformed ledger snapshot.");
  }

  const ledger = createLedger(options);
  for (const acct of snap.accounts) {
    ledger.defineAccount(acct);
  }
  for (const rawEntry of snap.entries) {
    if (!rawEntry || !Array.isArray(rawEntry.lines)) {
      throw new LedgerValidationError("INVALID_SNAPSHOT", "Malformed journal entry inside snapshot.");
    }
    const posted = ledger.postEntry({
      idempotencyKey: rawEntry.idempotencyKey,
      postedAtIso: rawEntry.postedAtIso,
      description: rawEntry.description,
      ...(rawEntry.reference !== undefined ? { reference: rawEntry.reference } : {}),
      lines: rawEntry.lines.map((l: SerializedLedgerLine) => {
        if (typeof l.amountMinor !== "string" || !/^\d+$/.test(l.amountMinor)) {
          throw new LedgerValidationError(
            "INVALID_SNAPSHOT",
            `Invalid amountMinor string in snapshot: "${String(l.amountMinor)}"`
          );
        }
        return {
          accountCode: l.accountCode,
          side: l.side,
          amountMinor: BigInt(l.amountMinor),
          currency: l.currency,
        };
      }),
    });
    if (options.hashFn && rawEntry.entryHash && posted.entryHash !== rawEntry.entryHash) {
      throw new LedgerValidationError(
        "SNAPSHOT_HASH_MISMATCH",
        `Hash mismatch restoring entry seq=${rawEntry.seq}`
      );
    }
  }
  return ledger;
}
