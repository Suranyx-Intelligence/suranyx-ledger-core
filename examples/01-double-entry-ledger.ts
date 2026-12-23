import {
  computeSha256Hex,
  createLedger,
  fromJsonSnapshot,
  verifyLedgerChainSha256,
} from "../src/index.js";

const ledger = createLedger({ hashFn: computeSha256Hex });
ledger.defineAccount({ code: "1000", name: "Cash INR", type: "ASSET", currency: "INR" });
ledger.defineAccount({ code: "2000", name: "GST Output Payable", type: "LIABILITY", currency: "INR" });
ledger.defineAccount({ code: "4000", name: "SaaS Revenue", type: "REVENUE", currency: "INR" });
ledger.defineAccount({ code: "5000", name: "Cloud Expense", type: "EXPENSE", currency: "INR" });

ledger.postEntry({
  idempotencyKey: "inv-2026-01",
  postedAtIso: "2026-10-01T10:00:00+05:30",
  description: "Client invoice settled with 18% GST",
  lines: [
    { accountCode: "1000", side: "DEBIT", amountMinor: 118_000_00n, currency: "INR" },
    { accountCode: "4000", side: "CREDIT", amountMinor: 100_000_00n, currency: "INR" },
    { accountCode: "2000", side: "CREDIT", amountMinor: 18_000_00n, currency: "INR" },
  ],
});

ledger.postEntry({
  idempotencyKey: "exp-2026-01",
  postedAtIso: "2026-10-05T12:00:00+05:30",
  description: "Hosting bill",
  lines: [
    { accountCode: "5000", side: "DEBIT", amountMinor: 25_000_00n, currency: "INR" },
    { accountCode: "1000", side: "CREDIT", amountMinor: 25_000_00n, currency: "INR" },
  ],
});

const restored = fromJsonSnapshot(ledger.toJsonString(), { hashFn: computeSha256Hex });
console.log("Cash INR balance (paise):", restored.getAccountBalance("1000").toString());
console.log("Trial balance balanced  :", restored.getTrialBalance().isBalanced);
console.log("SHA-256 hash chain valid:", verifyLedgerChainSha256(restored.listEntries()).valid);
