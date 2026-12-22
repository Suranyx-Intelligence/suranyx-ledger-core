/**
 * @suranyx/ledger-core — Indian SME ERP CSV Adapter (Busy, Marg ERP, Vyapar)
 *
 * Normalizes Busy Accounting daybooks, Marg ERP ledger/voucher exports, and Vyapar invoice/payment sheets
 * into canonical double-entry journals and commercial documents with exact BigInt conservation.
 */

import {
  checkNarrationSafety,
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  parseOptionalMoney,
  registerCounterparty,
} from "../../cfir/bundleBuilder.js";
import {
  addMoneyMinor,
  formatMoneyMinorDisplay,
  normalizeCurrencyCode,
  subMoneyMinor,
  zeroMoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  buildConservationCheck,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  CanonicalSourceSystem,
  DocumentAdapter,
} from "../../cfir/types.js";
import {
  buildHeaderIndex,
  locateCsvHeaderAndRows,
  pickRowCell,
} from "../../parsers/safeTextParsers.js";

export const indianSmeErpCsvAdapter: DocumentAdapter = {
  id: "indian-sme-erp-csv-adapter",
  supportedFormats: ["BUSY_CSV", "MARG_CSV", "VYAPAR_CSV"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const currency = normalizeCurrencyCode(ctx.defaultCurrency ?? "INR");
    const sourceSystem: CanonicalSourceSystem =
      ctx.profile.format === "BUSY_CSV"
        ? "BUSY"
        : ctx.profile.format === "MARG_CSV"
          ? "MARG"
          : "VYAPAR";

    const grid = locateCsvHeaderAndRows(decodedText, [
      "date",
      "vch type",
      "vch no",
      "particulars",
      "party name",
      "party code",
      "bill no",
      "txn type",
      "invoice no",
      "debit",
      "credit",
      "total amount",
      "paid",
      "balance",
    ]);
    const hMap = buildHeaderIndex(grid.headers);

    if (ctx.profile.format === "VYAPAR_CSV") {
      parseVyaparRows(grid.rows, hMap, ctx, sourceSystem, currency, draft);
    } else {
      parseBusyOrMargRows(grid.rows, hMap, ctx, sourceSystem, currency, draft);
    }

    return finalizeIngestionBundle(ctx, sourceSystem, draft);
  },
};

function parseVyaparRows(
  rows: readonly (readonly string[])[],
  hMap: ReadonlyMap<string, number>,
  ctx: AdapterParseContext,
  sourceSystem: CanonicalSourceSystem,
  currency: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  let sumTotalMinusPaid = zeroMoneyMinor(currency);
  let sumStatedBalance = zeroMoneyMinor(currency);

  rows.forEach((row, idx) => {
    const lineRef = `row:${idx + 2}`;
    const rawDate = pickRowCell(row, hMap, ["date", "txn date"]);
    const docDateIst = normalizeDateToIstIso(rawDate);
    if (!docDateIst) return;

    const partyName = pickRowCell(row, hMap, ["party name", "party"]) || "Vyapar Party";
    const txnType = pickRowCell(row, hMap, ["txn type", "transaction type", "type"]).toLowerCase();
    const docNumber = pickRowCell(row, hMap, ["invoice no", "bill no", "ref no"]) || `VYP-${idx + 1}`;
    const totalAmount = parseOptionalMoney(pickRowCell(row, hMap, ["total amount", "total"]), currency);
    const paidAmount = parseOptionalMoney(pickRowCell(row, hMap, ["paid/received", "paid", "received", "received/paid"]), currency);
    const balanceDue = parseOptionalMoney(pickRowCell(row, hMap, ["balance due", "balance"]), currency);

    const expectedBal = subMoneyMinor(totalAmount, paidAmount);
    sumTotalMinusPaid = addMoneyMinor(sumTotalMinusPaid, expectedBal);
    sumStatedBalance = addMoneyMinor(sumStatedBalance, balanceDue);

    const isPurchase = txnType.includes("purchase") || txnType.includes("expense");
    registerCounterparty(draft, ctx, sourceSystem, {
      name: partyName,
      role: isPurchase ? "VENDOR" : "CUSTOMER",
      lineOrNodeRef: lineRef,
    });

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["vyapar", docNumber, docDateIst, partyName, totalAmount.amountMinor],
      sourceSystem,
      sourceFormat: "VYAPAR_CSV",
      sourceRecordId: docNumber,
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
    });

    const paidStatus =
      balanceDue.amountMinor === 0n
        ? "PAID"
        : paidAmount.amountMinor > 0n
          ? "PARTIAL"
          : "UNPAID";

    draft.commercialDocuments.push({
      id: `doc_${prov.recordFingerprint.slice(0, 16)}`,
      docKind: isPurchase ? "PURCHASE_BILL" : "SALES_INVOICE",
      docNumber,
      docDateIst,
      counterpartyName: partyName,
      taxableAmount: totalAmount,
      taxAmount: zeroMoneyMinor(currency),
      totalAmount,
      paidStatus,
      provenance: prov,
    });
  });

  if (draft.commercialDocuments.length > 0) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "VYAPAR_BALANCE_CONSERVATION",
        label: "Vyapar Total - Paid === Balance Due",
        expected: sumTotalMinusPaid,
        actual: sumStatedBalance,
        details: `Checks aggregate Total - Paid (${formatMoneyMinorDisplay(sumTotalMinusPaid)}) === stated Balance Due (${formatMoneyMinorDisplay(sumStatedBalance)}).`,
      })
    );
  }
}

function parseBusyOrMargRows(
  rows: readonly (readonly string[])[],
  hMap: ReadonlyMap<string, number>,
  ctx: AdapterParseContext,
  sourceSystem: CanonicalSourceSystem,
  currency: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  interface VoucherBucket {
    voucherType: string;
    voucherNo: string;
    postingDateIst: string;
    partyName: string;
    narration: string;
    suspicious: boolean;
    hasGstin: boolean;
    lineRef: string;
    lines: { lineIndex: number; ledgerName: string; side: "DEBIT" | "CREDIT"; amount: ReturnType<typeof zeroMoneyMinor> }[];
  }

  const vouchers = new Map<string, VoucherBucket>();
  let aggregateDr = zeroMoneyMinor(currency);
  let aggregateCr = zeroMoneyMinor(currency);

  rows.forEach((row, idx) => {
    const lineRef = `row:${idx + 2}`;
    const rawDate = pickRowCell(row, hMap, ["date", "vch date", "bill date"]);
    const postingDateIst = normalizeDateToIstIso(rawDate);
    if (!postingDateIst) return;

    const voucherType = pickRowCell(row, hMap, ["vch type", "voucher type"]) || "Voucher";
    const voucherNo = pickRowCell(row, hMap, ["vch no", "voucher no", "bill no"]) || `${sourceSystem}-${idx + 1}`;
    const partyName = pickRowCell(row, hMap, ["particulars", "party name", "account"]) || "Ledger";
    const gstin = pickRowCell(row, hMap, ["gstin/uin", "gstin", "party gstin"]) || undefined;
    const narrationRaw = pickRowCell(row, hMap, ["narration", "remarks"]);
    const { cleaned: narration, suspicious } = checkNarrationSafety(narrationRaw);

    const drAmt = parseOptionalMoney(pickRowCell(row, hMap, ["debit", "dr", "debit amt"]), currency);
    const crAmt = parseOptionalMoney(pickRowCell(row, hMap, ["credit", "cr", "credit amt"]), currency);

    aggregateDr = addMoneyMinor(aggregateDr, drAmt);
    aggregateCr = addMoneyMinor(aggregateCr, crAmt);

    registerCounterparty(draft, ctx, sourceSystem, {
      name: partyName,
      role: voucherType.toLowerCase().includes("sale") ? "CUSTOMER" : "VENDOR",
      ...(gstin ? { gstin } : {}),
      lineOrNodeRef: lineRef,
    });

    const key = `${voucherType}|${voucherNo}|${postingDateIst}`;
    let bucket = vouchers.get(key);
    if (!bucket) {
      bucket = {
        voucherType,
        voucherNo,
        postingDateIst,
        partyName,
        narration,
        suspicious,
        hasGstin: gstin !== undefined,
        lineRef,
        lines: [],
      };
      vouchers.set(key, bucket);
    }

    if (drAmt.amountMinor > 0n) {
      bucket.lines.push({ lineIndex: bucket.lines.length + 1, ledgerName: partyName, side: "DEBIT", amount: drAmt });
    }
    if (crAmt.amountMinor > 0n) {
      bucket.lines.push({ lineIndex: bucket.lines.length + 1, ledgerName: partyName, side: "CREDIT", amount: crAmt });
    }
  });

  for (const [, bucket] of vouchers.entries()) {
    let vDr = zeroMoneyMinor(currency);
    let vCr = zeroMoneyMinor(currency);
    for (const l of bucket.lines) {
      if (l.side === "DEBIT") vDr = addMoneyMinor(vDr, l.amount);
      else vCr = addMoneyMinor(vCr, l.amount);
    }
    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: [sourceSystem, bucket.voucherNo, bucket.postingDateIst, vDr.amountMinor, vCr.amountMinor],
      sourceSystem,
      sourceFormat: ctx.profile.format,
      sourceRecordId: bucket.voucherNo,
      lineOrNodeRef: bucket.lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: bucket.suspicious ? ["SUSPICIOUS_NARRATION"] : [],
      needsCaSignoff: bucket.hasGstin,
    });

    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType: bucket.voucherType,
      voucherNumber: bucket.voucherNo,
      postingDateIst: bucket.postingDateIst,
      partyName: bucket.partyName,
      ...(bucket.narration ? { narration: bucket.narration } : {}),
      lines: bucket.lines,
      totalDebits: vDr,
      totalCredits: vCr,
      balanced: vDr.amountMinor === vCr.amountMinor,
      isCancelled: false,
      isOptional: false,
      provenance: prov,
    });
  }

  if (draft.journalEntries.length > 0 && aggregateDr.amountMinor > 0n && aggregateCr.amountMinor > 0n) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: `${sourceSystem}_LEDGER_BALANCE`,
        label: `${sourceSystem} Export Debit/Credit Conservation`,
        expected: aggregateDr,
        actual: aggregateCr,
        details: `Checks sum(Debits) === sum(Credits) across imported ${sourceSystem} rows.`,
      })
    );
  }
}
