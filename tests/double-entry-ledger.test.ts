import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  computeSha256Hex,
  verifyLedgerChainSha256,
} from "../src/internal/auditManifest.js";
import {
  LEDGER_GENESIS_PREV_HASH,
  LedgerImbalanceError,
  LedgerValidationError,
  createLedger,
  fromJsonSnapshot,
  sealLedgerEntries,
  verifyEntryHashChain,
} from "../src/ledger/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function buildSampleLedger(hashFn?: (input: string) => string) {
  const ledger = createLedger({ hashFn });
  ledger.defineAccount({ code: "1000", name: "Cash INR", type: "ASSET", currency: "INR" });
  ledger.defineAccount({ code: "1010", name: "Cash USD", type: "ASSET", currency: "USD" });
  ledger.defineAccount({ code: "2000", name: "GST Output Payable", type: "LIABILITY", currency: "INR" });
  ledger.defineAccount({ code: "3000", name: "Owner Equity", type: "EQUITY", currency: "INR" });
  ledger.defineAccount({ code: "3010", name: "Owner Equity USD", type: "EQUITY", currency: "USD" });
  ledger.defineAccount({ code: "4000", name: "SaaS Revenue INR", type: "REVENUE", currency: "INR" });
  ledger.defineAccount({ code: "4010", name: "SaaS Revenue USD", type: "REVENUE", currency: "USD" });
  ledger.defineAccount({ code: "5000", name: "Cloud Expense INR", type: "EXPENSE", currency: "INR" });
  return ledger;
}

describe("Browser-safe pure-BigInt double-entry ledger kernel", () => {
  it("tracks normal-balance accounts accurately across asset, liability, revenue, and expense", () => {
    const ledger = buildSampleLedger();
    ledger.postEntry({
      idempotencyKey: "inv-1",
      postedAtIso: "2026-10-01T10:00:00+05:30",
      description: "Client invoice settled with 18% GST",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 118_000_00n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 100_000_00n, currency: "INR" },
        { accountCode: "2000", side: "CREDIT", amountMinor: 18_000_00n, currency: "INR" },
      ],
    });
    ledger.postEntry({
      idempotencyKey: "exp-1",
      postedAtIso: "2026-10-02T10:00:00+05:30",
      description: "Cloud hosting bill",
      lines: [
        { accountCode: "5000", side: "DEBIT", amountMinor: 25_000_00n, currency: "INR" },
        { accountCode: "1000", side: "CREDIT", amountMinor: 25_000_00n, currency: "INR" },
      ],
    });

    expect(ledger.getAccountBalance("1000")).toBe(93_000_00n);
    expect(ledger.getAccountBalance("4000")).toBe(100_000_00n);
    expect(ledger.getAccountBalance("2000")).toBe(18_000_00n);
    expect(ledger.getAccountBalance("5000")).toBe(25_000_00n);
  });

  it("rejects imbalanced journal entries with typed LedgerImbalanceError and zero partial mutation", () => {
    const ledger = buildSampleLedger();
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "bad-1",
        postedAtIso: "2026-10-01T10:00:00Z",
        description: "Off by 1 paisa",
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: 10_001n, currency: "INR" },
          { accountCode: "4000", side: "CREDIT", amountMinor: 10_000n, currency: "INR" },
        ],
      })
    ).toThrow(LedgerImbalanceError);

    expect(ledger.listEntries().length).toBe(0);
    expect(ledger.getAccountBalance("1000")).toBe(0n);
  });

  it("enforces strict per-currency isolation within the same journal entry", () => {
    const ledger = buildSampleLedger();
    // Balanced in both INR and USD independently
    ledger.postEntry({
      idempotencyKey: "multi-1",
      postedAtIso: "2026-10-03T10:00:00Z",
      description: "Capital injection INR + USD",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 500_000_00n, currency: "INR" },
        { accountCode: "3000", side: "CREDIT", amountMinor: 500_000_00n, currency: "INR" },
        { accountCode: "1010", side: "DEBIT", amountMinor: 10_000_00n, currency: "USD" },
        { accountCode: "3010", side: "CREDIT", amountMinor: 10_000_00n, currency: "USD" },
      ],
    });
    const tb = ledger.getTrialBalance();
    expect(tb.isBalanced).toBe(true);
    expect(tb.bucketsByCurrency.INR?.totalDebitsMinor).toBe(500_000_00n);
    expect(tb.bucketsByCurrency.USD?.totalDebitsMinor).toBe(10_000_00n);
    expect(tb.bucketsByCurrency.INR?.driftMinor).toBe(0n);
    expect(tb.bucketsByCurrency.USD?.driftMinor).toBe(0n);

    // Fails if total numbers look equal but currencies differ
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "cross-fail",
        postedAtIso: "2026-10-03T11:00:00Z",
        description: "Illegal INR/USD mix",
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: 100_00n, currency: "INR" },
          { accountCode: "4010", side: "CREDIT", amountMinor: 100_00n, currency: "USD" },
        ],
      })
    ).toThrow(LedgerImbalanceError);
  });

  it("prevents double-counting on idempotent replay", () => {
    const ledger = buildSampleLedger();
    const first = ledger.postEntry({
      idempotencyKey: "idem-42",
      postedAtIso: "2026-10-04T09:00:00Z",
      description: "Idempotent posting",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 50_000n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 50_000n, currency: "INR" },
      ],
    });
    const second = ledger.postEntry({
      idempotencyKey: "idem-42",
      postedAtIso: "2026-10-04T09:00:00Z",
      description: "Idempotent posting",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 50_000n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 50_000n, currency: "INR" },
      ],
    });
    expect(second.seq).toBe(first.seq);
    expect(ledger.listEntries().length).toBe(1);
    expect(ledger.getAccountBalance("1000")).toBe(50_000n);
  });

  it("rejects zero or negative amountMinor values", () => {
    const ledger = buildSampleLedger();
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "neg-1",
        postedAtIso: "2026-10-04T09:00:00Z",
        description: "Negative line",
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: -100n, currency: "INR" },
          { accountCode: "4000", side: "CREDIT", amountMinor: -100n, currency: "INR" },
        ],
      })
    ).toThrow(LedgerValidationError);
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "zero-1",
        postedAtIso: "2026-10-04T09:00:00Z",
        description: "Zero line",
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: 0n, currency: "INR" },
          { accountCode: "4000", side: "CREDIT", amountMinor: 0n, currency: "INR" },
        ],
      })
    ).toThrow(LedgerValidationError);
  });

  it("rejects unknown accounts, currency mismatches, and single-line entries", () => {
    const ledger = buildSampleLedger();
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "unk-1",
        postedAtIso: "2026-10-04T09:00:00Z",
        description: "Missing account",
        lines: [
          { accountCode: "9999", side: "DEBIT", amountMinor: 100n, currency: "INR" },
          { accountCode: "4000", side: "CREDIT", amountMinor: 100n, currency: "INR" },
        ],
      })
    ).toThrow(LedgerValidationError);
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "cur-mismatch",
        postedAtIso: "2026-10-04T09:00:00Z",
        description: "Wrong currency on account",
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: 100n, currency: "USD" },
          { accountCode: "4010", side: "CREDIT", amountMinor: 100n, currency: "USD" },
        ],
      })
    ).toThrow(LedgerValidationError);
    expect(() =>
      ledger.postEntry({
        idempotencyKey: "one-line",
        postedAtIso: "2026-10-04T09:00:00Z",
        description: "Single line",
        lines: [{ accountCode: "1000", side: "DEBIT", amountMinor: 100n, currency: "INR" }],
      })
    ).toThrow(LedgerValidationError);
  });

  it("rejects conflicting account re-definitions and invalid ISO currencies", () => {
    const ledger = buildSampleLedger();
    expect(() =>
      ledger.defineAccount({ code: "1000", name: "Cash INR", type: "LIABILITY", currency: "INR" })
    ).toThrow(LedgerValidationError);
    expect(() =>
      ledger.defineAccount({ code: "1099", name: "Bad", type: "ASSET", currency: "US$" })
    ).toThrow(LedgerValidationError);
  });

  it("returns defensive clones so external mutation cannot corrupt ledger state", () => {
    const ledger = buildSampleLedger();
    const posted = ledger.postEntry({
      idempotencyKey: "clone-1",
      postedAtIso: "2026-10-04T09:00:00Z",
      description: "Clone check",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 2500n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 2500n, currency: "INR" },
      ],
    });
    (posted.lines[0] as { amountMinor: bigint }).amountMinor = 999999n;
    expect(ledger.listEntries()[0]?.lines[0]?.amountMinor).toBe(2500n);
  });

  it("verifies SHA-256 hash chain and catches a 1-paisa tamper immediately", () => {
    const ledger = buildSampleLedger(computeSha256Hex);
    ledger.postEntry({
      idempotencyKey: "hc-1",
      postedAtIso: "2026-10-01T00:00:00Z",
      description: "Entry 1",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 10_000n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 10_000n, currency: "INR" },
      ],
    });
    ledger.postEntry({
      idempotencyKey: "hc-2",
      postedAtIso: "2026-10-02T00:00:00Z",
      description: "Entry 2",
      lines: [
        { accountCode: "5000", side: "DEBIT", amountMinor: 2_500n, currency: "INR" },
        { accountCode: "1000", side: "CREDIT", amountMinor: 2_500n, currency: "INR" },
      ],
    });

    const entries = [...ledger.listEntries()];
    expect(entries[0]?.prevHash).toBe(LEDGER_GENESIS_PREV_HASH);
    expect(entries[1]?.prevHash).toBe(entries[0]?.entryHash);
    expect(verifyLedgerChainSha256(entries)).toEqual({ valid: true, checkedCount: 2 });

    // Tamper entry 1 by 1 paisa
    const tampered = entries.map((e, i) =>
      i === 0
        ? {
            ...e,
            lines: e.lines.map((l) => ({ ...l, amountMinor: l.amountMinor + 1n })),
          }
        : e
    );
    const verdict = verifyLedgerChainSha256(tampered);
    expect(verdict.valid).toBe(false);
    expect(verdict.brokenAtSeq).toBe(1);
  });

  it("seals unhashed entries retroactively via sealLedgerEntries", () => {
    const ledger = buildSampleLedger();
    ledger.postEntry({
      idempotencyKey: "seal-1",
      postedAtIso: "2026-10-01T00:00:00Z",
      description: "Unsealed 1",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 500n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 500n, currency: "INR" },
      ],
    });
    expect(verifyEntryHashChain(ledger.listEntries(), computeSha256Hex).valid).toBe(false);
    const sealed = sealLedgerEntries(ledger.listEntries(), computeSha256Hex);
    expect(verifyEntryHashChain(sealed, computeSha256Hex)).toEqual({ valid: true, checkedCount: 1 });
  });

  it("detects deleted/reordered entries inside hash chain verification", () => {
    const ledger = buildSampleLedger(computeSha256Hex);
    for (let i = 1; i <= 3; i += 1) {
      ledger.postEntry({
        idempotencyKey: `ord-${i}`,
        postedAtIso: `2026-10-0${i}T00:00:00Z`,
        description: `Entry ${i}`,
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: BigInt(i * 100), currency: "INR" },
          { accountCode: "4000", side: "CREDIT", amountMinor: BigInt(i * 100), currency: "INR" },
        ],
      });
    }
    const entries = [...ledger.listEntries()];
    const dropped = [entries[0]!, entries[2]!];
    expect(verifyLedgerChainSha256(dropped).valid).toBe(false);
  });

  it("round-trips BigInt snapshots through JSON.stringify / fromJsonSnapshot with hash verification", () => {
    const original = buildSampleLedger(computeSha256Hex);
    original.postEntry({
      idempotencyKey: "snap-1",
      postedAtIso: "2026-10-05T10:00:00Z",
      description: "Snapshot entry INR",
      reference: "INV-2026-01",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 999_999_999_999n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 999_999_999_999n, currency: "INR" },
      ],
    });
    const json = original.toJsonString();
    const restored = fromJsonSnapshot(json, { hashFn: computeSha256Hex });
    expect(restored.getAccountBalance("1000")).toBe(999_999_999_999n);
    expect(restored.getTrialBalance().isBalanced).toBe(true);
    expect(verifyLedgerChainSha256(restored.listEntries()).valid).toBe(true);
  });

  it("rejects tampered snapshot JSON cleanly", () => {
    const original = buildSampleLedger(computeSha256Hex);
    original.postEntry({
      idempotencyKey: "snap-bad",
      postedAtIso: "2026-10-05T10:00:00Z",
      description: "Tampered snapshot",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 1000n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 1000n, currency: "INR" },
      ],
    });
    const snap = original.toJsonSnapshot();
    const tampered = {
      ...snap,
      entries: snap.entries.map((e) => ({
        ...e,
        lines: e.lines.map((l) => ({ ...l, amountMinor: "1001" })),
      })),
    };
    expect(() => fromJsonSnapshot(tampered, { hashFn: computeSha256Hex })).toThrow(LedgerValidationError);
  });

  it("reconciles 10,000 journal entries with strictly 0n drift in the trial balance", () => {
    const ledger = buildSampleLedger();
    let expectedTotal = 0n;
    for (let i = 1; i <= 10_000; i += 1) {
      const amount = BigInt(100 + (i % 97) * 13);
      expectedTotal += amount;
      ledger.postEntry({
        idempotencyKey: `bulk-${i}`,
        postedAtIso: "2026-10-15T12:00:00Z",
        description: `Bulk journal #${i}`,
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: amount, currency: "INR" },
          { accountCode: "4000", side: "CREDIT", amountMinor: amount, currency: "INR" },
        ],
      });
    }
    const tb = ledger.getTrialBalance();
    expect(tb.entryCount).toBe(10_000);
    expect(tb.isBalanced).toBe(true);
    expect(tb.bucketsByCurrency.INR?.totalDebitsMinor).toBe(expectedTotal);
    expect(tb.bucketsByCurrency.INR?.totalCreditsMinor).toBe(expectedTotal);
    expect(tb.bucketsByCurrency.INR?.driftMinor).toBe(0n);
  });

  it("handles raw debit/credit totals inspection accurately", () => {
    const ledger = buildSampleLedger();
    ledger.postEntry({
      idempotencyKey: "raw-1",
      postedAtIso: "2026-10-01T00:00:00Z",
      description: "Inflow",
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: 500n, currency: "INR" },
        { accountCode: "4000", side: "CREDIT", amountMinor: 500n, currency: "INR" },
      ],
    });
    ledger.postEntry({
      idempotencyKey: "raw-2",
      postedAtIso: "2026-10-02T00:00:00Z",
      description: "Outflow",
      lines: [
        { accountCode: "5000", side: "DEBIT", amountMinor: 200n, currency: "INR" },
        { accountCode: "1000", side: "CREDIT", amountMinor: 200n, currency: "INR" },
      ],
    });
    expect(ledger.getAccountRawTotals("1000")).toEqual({
      debitsMinor: 500n,
      creditsMinor: 200n,
      currency: "INR",
    });
    expect(ledger.getAccountBalance("1000")).toBe(300n);
  });

  it("rejects malformed snapshot schemaVersion and non-integer amountMinor strings", () => {
    expect(() => fromJsonSnapshot('{"schemaVersion":"9.9.9","accounts":[],"entries":[]}')).toThrow(
      LedgerValidationError
    );
    expect(() =>
      fromJsonSnapshot({
        schemaVersion: "1.0.0",
        accounts: [{ code: "1000", name: "Cash", type: "ASSET", currency: "INR" }],
        entries: [
          {
            seq: 1,
            idempotencyKey: "bad-amt",
            postedAtIso: "2026-10-01T00:00:00Z",
            description: "Decimal string",
            prevHash: LEDGER_GENESIS_PREV_HASH,
            lines: [
              { accountCode: "1000", side: "DEBIT", amountMinor: "12.50", currency: "INR" },
              { accountCode: "1000", side: "CREDIT", amountMinor: "12.50", currency: "INR" },
            ],
          },
        ],
      })
    ).toThrow(LedgerValidationError);
  });

  it("returns defensive clones from getAccount and listAccounts", () => {
    const ledger = buildSampleLedger();
    const acct = ledger.getAccount("1000");
    expect(acct?.currency).toBe("INR");
    (acct as { name: string }).name = "MUTATED";
    expect(ledger.getAccount("1000")?.name).toBe("Cash INR");
    expect(ledger.listAccounts().length).toBeGreaterThanOrEqual(8);
  });

  it("keeps src/ledger/** 100% browser-safe (zero node:* imports and zero Math.* calls)", () => {
    const ledgerDir = path.join(ROOT, "src", "ledger");
    for (const file of fs.readdirSync(ledgerDir)) {
      const content = fs.readFileSync(path.join(ledgerDir, file), "utf8");
      const stripped = content.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(stripped).not.toMatch(/node:/i);
      expect(stripped).not.toMatch(/\bMath\./);
    }
  });
});
