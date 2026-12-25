import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CurrencyMismatchError,
  Money,
  MoneyAllocationError,
  money,
} from "../src/money/index.js";
import {
  GENESIS_HASH,
  HashChainedLedger,
  HashChainedLedgerError,
  LedgerImbalanceError,
  generateBalanceSheet,
  generateIncomeStatement,
  generateTrialBalance,
  pureSha256BytesHex,
  pureSha256Hex,
} from "../src/ledger/index.js";

function nodeSha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

describe("Fluent money() value object (@suranyx/ledger-core/money)", () => {
  it("constructs from BigInt minor units and formatted currency strings", () => {
    expect(money(1999n, "USD").format()).toBe("$19.99");
    expect(money("$19.99").minor).toBe(1999n);
    expect(money("19.99", "USD").minor).toBe(1999n);
    expect(money("S$499.99").currency).toBe("SGD");
    expect(money("S$499.99").minor).toBe(49_999n);
    expect(money("₹(45,000.00)").minor).toBe(-4_500_000n);
    expect(money("AED 1,250.50").currency).toBe("AED");
    expect(money("AED 1,250.50").minor).toBe(125_050n);
    expect(money("€99.99").minor).toBe(9_999n);
    expect(money("£120,000.00").currency).toBe("GBP");
    expect(money("¥15,050").exponent).toBe(0);
    expect(money("¥15,050").minor).toBe(15_050n);
  });

  it("rejects ambiguous, mismatched, or unsupported currencies", () => {
    expect(() => money("19.99")).toThrow();
    expect(() => money("$19.99", "EUR")).toThrow(CurrencyMismatchError);
    expect(() => money(100n, "ZZZ" as "USD")).toThrow();
    expect(() => money("")).toThrow();
    expect(() => money("   ")).toThrow();
  });

  it("is strictly frozen and performs exact immutable arithmetic", () => {
    const a = money("$10.25");
    const b = money("$0.75");
    expect(Object.isFrozen(a)).toBe(true);
    expect(a.add(b).format()).toBe("$11.00");
    expect(a.subtract(b).format()).toBe("$9.50");
    expect(a.format()).toBe("$10.25");
    expect(a.negate().format()).toBe("-$10.25");
    expect(a.negate().abs().equals(a)).toBe(true);
    expect(Money.zero("USD").isZero()).toBe(true);
    expect(a.isPositive()).toBe(true);
    expect(a.negate().isNegative()).toBe(true);
  });

  it("guards comparisons and arithmetic against cross-currency mixing", () => {
    const usd = money("$10.00");
    const eur = money("€10.00");
    expect(usd.equals(eur)).toBe(false);
    expect(() => usd.add(eur)).toThrow(CurrencyMismatchError);
    expect(() => usd.subtract(eur)).toThrow(CurrencyMismatchError);
    expect(() => usd.compare(eur)).toThrow(CurrencyMismatchError);
    expect(() => usd.greaterThan(eur)).toThrow(CurrencyMismatchError);
    expect(() => usd.lessThan(eur)).toThrow(CurrencyMismatchError);
  });

  it("supports exact ordered comparisons", () => {
    expect(money("$5.00").lessThan(money("$5.01"))).toBe(true);
    expect(money("$5.01").greaterThan(money("$5.00"))).toBe(true);
    expect(money("$5.00").greaterThanOrEqual(money("$5.00"))).toBe(true);
    expect(money("$5.00").lessThanOrEqual(money("$5.00"))).toBe(true);
    expect(money("$5.00").compare(money("$5.00"))).toBe(0);
  });

  it("computes multiplyBps and percentage using pure-BigInt half-up rounding", () => {
    expect(money("₹1,000.00").percentage(18).format()).toBe("₹180.00");
    expect(money("$10.00").percentage("12.5").format()).toBe("$1.25");
    expect(money("$0.01").multiplyBps(5_000n).minor).toBe(1n); // half-up
    expect(money("-$0.01").multiplyBps(5_000n).minor).toBe(-1n); // symmetric half-up
    expect(money("$100.00").percentage(18n).minor).toBe(1_800n);
    expect(() => money("$10.00").percentage("1.234")).toThrow();
  });

  it("allocates $10.00 cleanly across [1, 1, 1] with 0n drift", () => {
    const parts = money("$10.00").allocate([1, 1, 1]);
    expect(parts.map((p) => p.format())).toEqual(["$3.34", "$3.33", "$3.33"]);
    expect(Money.sum(parts).equals(money("$10.00"))).toBe(true);
  });

  it("allocates negative -$10.00 symmetrically with exact sign conservation", () => {
    const parts = money("-$10.00").allocate([1, 1, 1]);
    expect(parts.map((p) => p.format())).toEqual(["-$3.34", "-$3.33", "-$3.33"]);
    expect(Money.sum(parts).equals(money("-$10.00"))).toBe(true);
  });

  it("allocates weighted ratios and skips zero-weight shares for remainders", () => {
    const zeroWeight = money("$10.00").allocate([0, 1, 1, 1]);
    expect(zeroWeight.map((p) => p.format())).toEqual(["$0.00", "$3.34", "$3.33", "$3.33"]);
    expect(Money.sum(zeroWeight).equals(money("$10.00"))).toBe(true);

    const weighted = money("₹100.01").allocate([70n, 20n, 10n]);
    expect(Money.sum(weighted).equals(money("₹100.01"))).toBe(true);
  });

  it("splits evenly and rejects invalid allocate/split arguments", () => {
    expect(money("$10.00").split(3).map((p) => p.minor)).toEqual([334n, 333n, 333n]);
    expect(money("$10.00").split(1).map((p) => p.minor)).toEqual([1000n]);
    expect(() => money("$10.00").allocate([])).toThrow(MoneyAllocationError);
    expect(() => money("$10.00").allocate([0, 0])).toThrow(MoneyAllocationError);
    expect(() => money("$10.00").allocate([1, -1])).toThrow(MoneyAllocationError);
    expect(() => money("$10.00").allocate([1.5, 1.5])).toThrow(MoneyAllocationError);
    expect(() => money("$10.00").split(0)).toThrow(MoneyAllocationError);
    expect(() => money("$10.00").split(-2)).toThrow(MoneyAllocationError);
    expect(() => money("$10.00").split(1.5)).toThrow(MoneyAllocationError);
  });

  it("converts FX using 1e6 scaled rates and serializes cleanly to JSON", () => {
    const jpy = money("$100.00").convert("JPY", 150_500_000n);
    expect(jpy.format()).toBe("¥15,050");
    expect(JSON.parse(JSON.stringify(jpy))).toEqual({
      amountMinor: "15050",
      currency: "JPY",
      formatted: "¥15,050",
    });
    expect(jpy.toString()).toBe("¥15,050");
  });

  it("supports Money.sum, Money.min, Money.max with strict currency safety", () => {
    const vals = [money("$12.00"), money("$3.50"), money("$7.25")];
    expect(Money.sum(vals).format()).toBe("$22.75");
    expect(Money.sum([], "INR").format()).toBe("₹0.00");
    expect(Money.min(vals).format()).toBe("$3.50");
    expect(Money.max(vals).format()).toBe("$12.00");
    expect(() => Money.sum([])).toThrow();
    expect(() => Money.sum([money("$1.00"), money("€1.00")])).toThrow(CurrencyMismatchError);
    expect(() => Money.min([])).toThrow();
    expect(() => Money.max([])).toThrow();
  });

  it.each([
    ["USD", 123_456n, "$1,234.56"],
    ["EUR", 9_999n, "€99.99"],
    ["GBP", 120_000_00n, "£120,000.00"],
    ["INR", 45_000_000n, "₹4,50,000.00"],
    ["AED", 125_050n, "AED 1,250.50"],
    ["SGD", 49_999n, "S$499.99"],
    ["JPY", 15_050n, "¥15,050"],
  ] as const)("round-trips %s formatting and string parsing with 0n drift", (cur, minor, expected) => {
    const m = money(minor, cur);
    expect(m.format()).toBe(expected);
    expect(money(m.format()).equals(m)).toBe(true);
    expect(m.toJSON().amountMinor).toBe(minor.toString());
  });

  it("allocates zero-decimal JPY and computes percentage cleanly", () => {
    const split = money("¥100").allocate([1, 1, 1]);
    expect(split.map((p) => p.format())).toEqual(["¥34", "¥33", "¥33"]);
    expect(Money.sum(split).equals(money("¥100"))).toBe(true);
  });

  it.each(["A$1,234.50", "C$88.10", "AU$50.00", "CA$20.00", "HK$50.00", "NZ$20.00", "-A$10.00", "100.00 AUD"])(
    "rejects unsupported dollar currency prefix %s instead of misparsing as USD",
    (raw) => {
      expect(() => money(raw)).toThrow(/Unsupported currency prefix/);
    }
  );

  it("still parses supported US$, $, S$, and SG$ prefixes accurately", () => {
    expect(money("US$12.34").currency).toBe("USD");
    expect(money("US$12.34").minor).toBe(1234n);
    expect(money("$12.34").currency).toBe("USD");
    expect(money("S$499.99").currency).toBe("SGD");
    expect(money("S$499.99").minor).toBe(49_999n);
    expect(money("SG$499.99").currency).toBe("SGD");
    expect(money("SG$499.99").minor).toBe(49_999n);
    expect(money("¥1,000").percentage(10).format()).toBe("¥100");
  });

  it("preserves exact precision beyond Number.MAX_SAFE_INTEGER", () => {
    const huge = money(9_999_999_999_999_999n, "USD");
    const plusOne = huge.add(money(1n, "USD"));
    expect(plusOne.minor).toBe(10_000_000_000_000_000n);
    const parts = huge.split(3);
    expect(Money.sum(parts).equals(huge)).toBe(true);
  });

  it("conserves exact totals across 100-way allocations for positive, negative, and single-cent values", () => {
    for (const raw of ["$0.01", "$99.99", "-$99.99", "¥1"]) {
      const m = money(raw);
      const parts = m.split(100);
      expect(parts.length).toBe(100);
      expect(Money.sum(parts).equals(m)).toBe(true);
    }
  });
});

describe("Pure-TS synchronous FIPS 180-4 SHA-256", () => {
  it("matches node:crypto SHA-256 on raw binary and empty Uint8Array", () => {
    const bin = new Uint8Array([0x00, 0x7f, 0x80, 0xff, 0x01, 0xde, 0xad, 0xbe, 0xef]);
    expect(pureSha256BytesHex(bin)).toBe(createHash("sha256").update(bin).digest("hex"));
    const empty = new Uint8Array(0);
    expect(pureSha256BytesHex(empty)).toBe(createHash("sha256").update(empty).digest("hex"));
  });
  it.each([
    ["empty", ""],
    ["abc", "abc"],
    ["nist_448bit", "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"],
    ["len_55", "a".repeat(55)],
    ["len_56", "a".repeat(56)],
    ["len_64", "b".repeat(64)],
    ["len_1000", "suranyx-0n-drift-".repeat(60).slice(0, 1000)],
    ["utf8_symbols", "₹1,000.00 € £ ¥ S$499.99 AED 1,250.00"],
  ])("matches node:crypto SHA-256 bit-for-bit on %s", (_label, sample) => {
    expect(pureSha256Hex(sample)).toBe(nodeSha256(sample));
  });

  it("matches official NIST FIPS 180-4 'abc' digest constant", () => {
    expect(pureSha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });
});

describe("HashChainedLedger & Live Financial Statements (@suranyx/ledger-core/ledger)", () => {
  function seedSampleLedger(): HashChainedLedger {
    const ledger = new HashChainedLedger();
    ledger.post({
      idempotencyKey: "eq-1",
      postedAtIso: "2026-12-01T00:00:00Z",
      description: "Seed capital",
      lines: [
        { accountCode: "1000", accountName: "Cash", accountType: "ASSET", side: "DEBIT", amountMinor: 1_000_000n, currency: "USD" },
        { accountCode: "3000", accountName: "Common Equity", accountType: "EQUITY", side: "CREDIT", amountMinor: 1_000_000n, currency: "USD" },
      ],
    });
    ledger.post({
      idempotencyKey: "loan-1",
      postedAtIso: "2026-12-02T00:00:00Z",
      description: "Working capital loan",
      lines: [
        { accountCode: "1000", accountName: "Cash", accountType: "ASSET", side: "DEBIT", amountMinor: 200_000n, currency: "USD" },
        { accountCode: "2000", accountName: "Note Payable", accountType: "LIABILITY", side: "CREDIT", amountMinor: 200_000n, currency: "USD" },
      ],
    });
    ledger.post({
      idempotencyKey: "rev-1",
      postedAtIso: "2026-12-05T00:00:00Z",
      description: "SaaS invoice collected",
      lines: [
        { accountCode: "1000", accountName: "Cash", accountType: "ASSET", side: "DEBIT", amountMinor: 450_000n, currency: "USD" },
        { accountCode: "4000", accountName: "SaaS Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: 450_000n, currency: "USD" },
      ],
    });
    ledger.post({
      idempotencyKey: "exp-1",
      postedAtIso: "2026-12-10T00:00:00Z",
      description: "Cloud hosting",
      lines: [
        { accountCode: "5000", accountName: "Hosting Expense", accountType: "EXPENSE", side: "DEBIT", amountMinor: 150_000n, currency: "USD" },
        { accountCode: "1000", accountName: "Cash", accountType: "ASSET", side: "CREDIT", amountMinor: 150_000n, currency: "USD" },
      ],
    });
    return ledger;
  }

  it("chains entries from GENESIS_HASH with deep-frozen immutability", () => {
    const ledger = seedSampleLedger();
    expect(ledger.size).toBe(4);
    const entries = ledger.getEntries();
    expect(Object.isFrozen(entries)).toBe(true);
    expect(Object.isFrozen(entries[0])).toBe(true);
    expect(Object.isFrozen(entries[0]!.lines)).toBe(true);
    expect(Object.isFrozen(entries[0]!.lines[0])).toBe(true);
    expect(entries[0]!.prevHash).toBe(GENESIS_HASH);
    expect(entries[1]!.prevHash).toBe(entries[0]!.entryHash);
    expect(ledger.verifyChain()).toEqual({
      valid: true,
      checkedCount: 4,
      headHash: ledger.headHash,
    });
  });

  it("replays identical idempotencyKey without duplicating and rejects conflicting payloads", () => {
    const ledger = new HashChainedLedger();
    const first = ledger.post({
      idempotencyKey: "k-1",
      postedAtIso: "2026-12-01T00:00:00Z",
      description: "Sale",
      lines: [
        { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 100n, currency: "USD" },
        { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 100n, currency: "USD" },
      ],
    });
    const replay = ledger.post({
      idempotencyKey: "k-1",
      postedAtIso: "2026-12-01T00:00:00Z",
      description: "Sale",
      lines: [
        { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 100n, currency: "USD" },
        { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 100n, currency: "USD" },
      ],
    });
    expect(replay.entryHash).toBe(first.entryHash);
    expect(ledger.size).toBe(1);

    expect(() =>
      ledger.post({
        idempotencyKey: "k-1",
        postedAtIso: "2026-12-01T00:00:00Z",
        description: "Tampered Sale",
        lines: [
          { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 100n, currency: "USD" },
          { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 100n, currency: "USD" },
        ],
      })
    ).toThrow(HashChainedLedgerError);
  });

  it("rejects imbalanced, single-line, and non-positive postings", () => {
    const ledger = new HashChainedLedger();
    expect(() =>
      ledger.post({
        idempotencyKey: "bad-1",
        postedAtIso: "2026-12-01T00:00:00Z",
        description: "Imbalanced",
        lines: [
          { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 101n, currency: "USD" },
          { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 100n, currency: "USD" },
        ],
      })
    ).toThrow(LedgerImbalanceError);
    expect(() =>
      ledger.post({
        idempotencyKey: "bad-2",
        postedAtIso: "2026-12-01T00:00:00Z",
        description: "Single line",
        lines: [{ accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 100n, currency: "USD" }],
      })
    ).toThrow(HashChainedLedgerError);
    expect(() =>
      ledger.post({
        idempotencyKey: "bad-3",
        postedAtIso: "2026-12-01T00:00:00Z",
        description: "Zero line",
        lines: [
          { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 0n, currency: "USD" },
          { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 0n, currency: "USD" },
        ],
      })
    ).toThrow(HashChainedLedgerError);
  });

  it("reverses via append-only contra entry and prevents double reversal", () => {
    const ledger = seedSampleLedger();
    const rev = ledger.reverse("exp-1", "rev-exp-1", "2026-12-11T00:00:00Z", "Duplicate charge");
    expect(rev.reversesSeq).toBe(4);
    expect(ledger.size).toBe(5);
    expect(ledger.verifyChain().valid).toBe(true);
    expect(generateIncomeStatement(ledger.getEntries(), "USD").totalExpensesMinor).toBe(0n);

    // Replaying same reversal key is idempotent
    expect(ledger.reverse("exp-1", "rev-exp-1", "2026-12-11T00:00:00Z", "Duplicate charge").seq).toBe(5);
    // Different key reversing same entry throws
    expect(() => ledger.reverse("exp-1", "rev-exp-2", "2026-12-12T00:00:00Z")).toThrow(HashChainedLedgerError);
    expect(() => ledger.reverse("missing", "rev-x", "2026-12-12T00:00:00Z")).toThrow(HashChainedLedgerError);
  });

  it("detects 1-minor-unit tamper, description tamper, reorder, and deletion", () => {
    const ledger = seedSampleLedger();
    const orig = ledger.getEntries();

    const amtTampered = orig.map((e, idx) =>
      idx === 2
        ? {
            ...e,
            lines: e.lines.map((l, li) => (li === 0 ? { ...l, amountMinor: l.amountMinor + 1n } : l)),
          }
        : e
    );
    expect(ledger.verifyChain(amtTampered).valid).toBe(false);
    expect(ledger.verifyChain(amtTampered).brokenAtSeq).toBe(3);

    const descTampered = orig.map((e, idx) => (idx === 1 ? { ...e, description: "Altered" } : e));
    expect(ledger.verifyChain(descTampered).valid).toBe(false);
    expect(ledger.verifyChain(descTampered).brokenAtSeq).toBe(2);

    const deleted = [orig[0]!, orig[2]!, orig[3]!];
    expect(ledger.verifyChain(deleted).valid).toBe(false);

    const reordered = [orig[1]!, orig[0]!, orig[2]!, orig[3]!];
    expect(ledger.verifyChain(reordered).valid).toBe(false);
  });

  it("generates Trial Balance, Income Statement, and balanced Balance Sheet with 0n drift", () => {
    const ledger = seedSampleLedger();
    const tb = generateTrialBalance(ledger.getEntries(), "USD");
    expect(tb.balanced).toBe(true);
    expect(tb.totalDebitsMinor).toBe(1_800_000n);
    expect(tb.totalCreditsMinor).toBe(1_800_000n);
    expect(tb.driftMinor).toBe(0n);

    const pnl = generateIncomeStatement(ledger.getEntries(), "USD");
    expect(pnl.totalRevenueMinor).toBe(450_000n);
    expect(pnl.totalExpensesMinor).toBe(150_000n);
    expect(pnl.netIncomeMinor).toBe(300_000n);

    const bs = generateBalanceSheet(ledger.getEntries(), "USD");
    expect(bs.balanced).toBe(true);
    expect(bs.totalAssetsMinor).toBe(1_500_000n);
    expect(bs.totalLiabilitiesMinor).toBe(200_000n);
    expect(bs.baseEquityMinor).toBe(1_000_000n);
    expect(bs.retainedEarningsMinor).toBe(300_000n);
    expect(bs.totalEquityMinor).toBe(1_300_000n);
    expect(bs.totalLiabilitiesAndEquityMinor).toBe(1_500_000n);
    expect(bs.driftMinor).toBe(0n);
  });

  it("keeps Balance Sheet balanced at 0n in a net-loss period and empty ledger", () => {
    const emptyBs = generateBalanceSheet([], "INR");
    expect(emptyBs.balanced).toBe(true);
    expect(emptyBs.driftMinor).toBe(0n);

    const lossLedger = new HashChainedLedger();
    lossLedger.post({
      idempotencyKey: "seed",
      postedAtIso: "2026-12-01T00:00:00Z",
      description: "Capital",
      lines: [
        { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 50_000n, currency: "EUR" },
        { accountCode: "3000", accountType: "EQUITY", side: "CREDIT", amountMinor: 50_000n, currency: "EUR" },
      ],
    });
    lossLedger.post({
      idempotencyKey: "loss",
      postedAtIso: "2026-12-02T00:00:00Z",
      description: "Legal fee",
      lines: [
        { accountCode: "5000", accountType: "EXPENSE", side: "DEBIT", amountMinor: 12_000n, currency: "EUR" },
        { accountCode: "1000", accountType: "ASSET", side: "CREDIT", amountMinor: 12_000n, currency: "EUR" },
      ],
    });
    const bs = generateBalanceSheet(lossLedger.getEntries(), "EUR");
    expect(bs.retainedEarningsMinor).toBe(-12_000n);
    expect(bs.totalAssetsMinor).toBe(38_000n);
    expect(bs.totalLiabilitiesAndEquityMinor).toBe(38_000n);
    expect(bs.balanced).toBe(true);
  });

  it("throws CurrencyMismatchError when statements encounter mixed currencies", () => {
    const multi = new HashChainedLedger();
    multi.post({
      idempotencyKey: "m-1",
      postedAtIso: "2026-12-01T00:00:00Z",
      description: "Multi",
      lines: [
        { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 100n, currency: "USD" },
        { accountCode: "3000", accountType: "EQUITY", side: "CREDIT", amountMinor: 100n, currency: "USD" },
        { accountCode: "1010", accountType: "ASSET", side: "DEBIT", amountMinor: 200n, currency: "INR" },
        { accountCode: "3010", accountType: "EQUITY", side: "CREDIT", amountMinor: 200n, currency: "INR" },
      ],
    });
    expect(() => generateTrialBalance(multi.getEntries(), "USD")).toThrow(CurrencyMismatchError);
    expect(() => generateIncomeStatement(multi.getEntries(), "USD")).toThrow(CurrencyMismatchError);
    expect(() => generateBalanceSheet(multi.getEntries(), "USD")).toThrow(CurrencyMismatchError);
  });

  it("supports reversing by integer seq and rejects broken prevHash, wrong seq, and imbalanced chain tamper", () => {
    const ledger = seedSampleLedger();
    const revBySeq = ledger.reverse(3, "rev-seq-3", "2026-12-12T00:00:00Z");
    expect(revBySeq.reversesSeq).toBe(3);
    expect(generateIncomeStatement(ledger.getEntries(), "USD").totalRevenueMinor).toBe(0n);
    expect(generateBalanceSheet(ledger.getEntries(), "USD").balanced).toBe(true);

    const entries = ledger.getEntries();
    const badPrev = entries.map((e, i) => (i === 1 ? { ...e, prevHash: "f".repeat(64) } : e));
    expect(ledger.verifyChain(badPrev).valid).toBe(false);
    expect(ledger.verifyChain(badPrev).brokenAtSeq).toBe(2);

    const badSeq = entries.map((e, i) => (i === 0 ? { ...e, seq: 99 } : e));
    expect(ledger.verifyChain(badSeq).valid).toBe(false);

    const badBal = [
      {
        ...entries[0]!,
        lines: [entries[0]!.lines[0]!, { ...entries[0]!.lines[1]!, amountMinor: 999n }],
      },
    ];
    expect(ledger.verifyChain(badBal).valid).toBe(false);
  });

  it("enforces HashChainedLedgerError codes for invalid currency, side, and idempotency conflict", () => {
    const ledger = new HashChainedLedger();
    expect(() =>
      ledger.post({
        idempotencyKey: "x",
        postedAtIso: "2026-12-01T00:00:00Z",
        description: "Bad currency",
        lines: [
          { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: 10n, currency: "US" },
          { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 10n, currency: "US" },
        ],
      })
    ).toThrow(HashChainedLedgerError);
    expect(() =>
      ledger.post({
        idempotencyKey: "y",
        postedAtIso: "2026-12-01T00:00:00Z",
        description: "Bad side",
        lines: [
          { accountCode: "1000", accountType: "ASSET", side: "INVALID" as "DEBIT", amountMinor: 10n, currency: "USD" },
          { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: 10n, currency: "USD" },
        ],
      })
    ).toThrow(HashChainedLedgerError);
  });

  it("handles compound tax-liability entries and sorts Trial Balance rows by accountCode", () => {
    const ledger = new HashChainedLedger();
    ledger.post({
      idempotencyKey: "sale-tax",
      postedAtIso: "2026-12-05T00:00:00Z",
      description: "Invoice with VAT",
      lines: [
        { accountCode: "4000", accountName: "Revenue", accountType: "REVENUE", side: "CREDIT", amountMinor: 10_000n, currency: "GBP" },
        { accountCode: "2100", accountName: "VAT Payable", accountType: "LIABILITY", side: "CREDIT", amountMinor: 2_000n, currency: "GBP" },
        { accountCode: "1000", accountName: "Bank", accountType: "ASSET", side: "DEBIT", amountMinor: 12_000n, currency: "GBP" },
      ],
    });
    const tb = generateTrialBalance(ledger.getEntries(), "GBP");
    expect(tb.rows.map((r) => r.accountCode)).toEqual(["1000", "2100", "4000"]);
    expect(tb.balanced).toBe(true);
    const bs = generateBalanceSheet(ledger.getEntries(), "GBP");
    expect(bs.totalAssetsMinor).toBe(12_000n);
    expect(bs.totalLiabilitiesMinor).toBe(2_000n);
    expect(bs.retainedEarningsMinor).toBe(10_000n);
    expect(bs.driftMinor).toBe(0n);
    expect(bs.balanced).toBe(true);
    const pnl = generateIncomeStatement(ledger.getEntries(), "GBP");
    expect(pnl.totalExpensesMinor).toBe(0n);
    expect(pnl.netIncomeMinor).toBe(10_000n);
  });
});
