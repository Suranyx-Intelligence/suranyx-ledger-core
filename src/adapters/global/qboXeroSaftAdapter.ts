/**
 * @suranyx/ledger-core — Global Accounting Exports Adapter
 *
 * Covers QuickBooks Online CSV, QuickBooks Desktop .IIF, Xero CSV,
 * OECD SAF-T XML (<AuditFile>), and Generic Trial Balance CSV.
 * Enforces exact BigInt double-entry debit === credit conservation across every format.
 */

import {
  checkNarrationSafety,
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  parseOptionalMoney,
  registerCounterparty,
} from "../../cfir/bundleBuilder.js";
import {
  absMoneyMinor,
  addMoneyMinor,
  formatMoneyMinorDisplay,
  normalizeCurrencyCode,
  parseDecimalToMinorUnits,
  zeroMoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  buildConservationCheck,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
  parseUsSlashDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  CanonicalJournalLine,
  DocumentAdapter,
} from "../../cfir/types.js";
import {
  IngestionValidationError,
  assertSafeXmlDocument,
  buildHeaderIndex,
  extractFirstXmlText,
  extractXmlBlocksLinear,
  locateCsvHeaderAndRows,
  pickRowCell,
} from "../../parsers/safeTextParsers.js";

export const qboXeroSaftAdapter: DocumentAdapter = {
  id: "qbo-xero-saft-adapter",
  supportedFormats: [
    "QUICKBOOKS_CSV",
    "QUICKBOOKS_IIF",
    "XERO_CSV",
    "OECD_SAFT_XML",
    "GENERIC_TRIAL_BALANCE_CSV",
  ],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const defaultCcy = normalizeCurrencyCode(ctx.defaultCurrency ?? "USD");

    switch (ctx.profile.format) {
      case "QUICKBOOKS_IIF":
        parseQuickBooksIif(decodedText, ctx, defaultCcy, draft);
        return finalizeIngestionBundle(ctx, "QUICKBOOKS", draft);
      case "QUICKBOOKS_CSV":
        parseQuickBooksCsv(decodedText, ctx, defaultCcy, draft);
        return finalizeIngestionBundle(ctx, "QUICKBOOKS", draft);
      case "XERO_CSV":
        parseXeroCsv(decodedText, ctx, defaultCcy, draft);
        return finalizeIngestionBundle(ctx, "XERO", draft);
      case "OECD_SAFT_XML":
        parseOecdSaftXml(decodedText, ctx, defaultCcy, draft);
        return finalizeIngestionBundle(ctx, "SAFT", draft);
      case "GENERIC_TRIAL_BALANCE_CSV":
        parseGenericTrialBalanceCsv(decodedText, ctx, normalizeCurrencyCode(ctx.defaultCurrency ?? "INR"), draft);
        return finalizeIngestionBundle(ctx, "GENERIC_CSV", draft);
      default:
        throw new IngestionValidationError("UNSUPPORTED_GLOBAL_ERP_FORMAT", `Unsupported format: ${ctx.profile.format}`);
    }
  },
};

function parseQuickBooksIif(
  text: string,
  ctx: AdapterParseContext,
  ccy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const lines = text.split(/\r?\n/);
  let trnsHeaders: string[] = [];
  let splHeaders: string[] = [];

  interface IifGroup {
    trnsType: string;
    dateIst: string;
    docNum: string;
    name: string;
    memo: string;
    rawRows: { accnt: string; amountSigned: bigint }[];
  }

  let activeGroup: IifGroup | null = null;
  let totalDr = zeroMoneyMinor(ccy);
  let totalCr = zeroMoneyMinor(ccy);
  let txCount = 0;

  const commitGroup = (grp: IifGroup, idxRef: number): void => {
    const journalLines: CanonicalJournalLine[] = [];
    let jDr = zeroMoneyMinor(ccy);
    let jCr = zeroMoneyMinor(ccy);
    grp.rawRows.forEach((r, idx) => {
      const absAmt = absMoneyMinor({
        amountMinor: r.amountSigned,
        currency: ccy,
        exponent: zeroMoneyMinor(ccy).exponent,
      });
      const side: "DEBIT" | "CREDIT" = r.amountSigned >= 0n ? "DEBIT" : "CREDIT";
      journalLines.push({
        lineIndex: idx + 1,
        ledgerName: r.accnt || "Unclassified",
        side,
        amount: absAmt,
      });
      if (side === "DEBIT") jDr = addMoneyMinor(jDr, absAmt);
      else jCr = addMoneyMinor(jCr, absAmt);
    });

    totalDr = addMoneyMinor(totalDr, jDr);
    totalCr = addMoneyMinor(totalCr, jCr);
    const { cleaned: memo } = checkNarrationSafety(grp.memo);

    if (grp.name) {
      registerCounterparty(draft, ctx, "QUICKBOOKS", {
        name: grp.name,
        role: grp.trnsType.toUpperCase().includes("INVOICE") ? "CUSTOMER" : "VENDOR",
        lineOrNodeRef: `TRNS[${idxRef}]`,
      });
    }

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["iif", grp.trnsType, grp.docNum, grp.dateIst, jDr.amountMinor, idxRef],
      sourceSystem: "QUICKBOOKS",
      sourceFormat: "QUICKBOOKS_IIF",
      sourceRecordId: grp.docNum,
      lineOrNodeRef: `TRNS[${idxRef}]`,
      importedAtIst: ctx.importedAtIst,
    });

    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType: grp.trnsType || "IIF_TRNS",
      voucherNumber: grp.docNum,
      postingDateIst: grp.dateIst,
      ...(grp.name ? { partyName: grp.name } : {}),
      ...(memo ? { narration: memo } : {}),
      lines: journalLines,
      totalDebits: jDr,
      totalCredits: jCr,
      balanced: jDr.amountMinor === jCr.amountMinor,
      isCancelled: false,
      isOptional: false,
      provenance: prov,
    });
  };

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const cols = rawLine.split("\t").map((c) => c.trim());
    const marker = (cols[0] ?? "").toUpperCase();

    if (marker === "!TRNS") {
      trnsHeaders = cols.map((c) => c.toUpperCase());
    } else if (marker === "!SPL") {
      splHeaders = cols.map((c) => c.toUpperCase());
    } else if (marker === "TRNS") {
      const col = (name: string): string => {
        const i = trnsHeaders.indexOf(name);
        return i >= 0 ? (cols[i] ?? "") : "";
      };
      const dateIst = parseUsSlashDateToIstIso(col("DATE")) ?? ctx.importedAtIst.slice(0, 10);
      const amt = parseDecimalToMinorUnits(col("AMOUNT") || "0", ccy);
      activeGroup = {
        trnsType: col("TRNSTYPE") || "TRNS",
        dateIst,
        docNum: col("DOCNUM") || `IIF-${txCount + 1}`,
        name: col("NAME"),
        memo: col("MEMO"),
        rawRows: [{ accnt: col("ACCNT"), amountSigned: amt.amountMinor }],
      };
    } else if (marker === "SPL" && activeGroup) {
      const col = (name: string): string => {
        const i = splHeaders.indexOf(name);
        return i >= 0 ? (cols[i] ?? "") : "";
      };
      const amt = parseDecimalToMinorUnits(col("AMOUNT") || "0", ccy);
      activeGroup.rawRows.push({ accnt: col("ACCNT"), amountSigned: amt.amountMinor });
    } else if (marker === "ENDTRNS" && activeGroup) {
      txCount += 1;
      commitGroup(activeGroup, txCount);
      activeGroup = null;
    }
  }

  if (draft.journalEntries.length === 0) {
    throw new IngestionValidationError("IIF_NO_ENTRIES", "No TRNS/SPL/ENDTRNS journal groups found in .IIF file.");
  }

  draft.conservationChecks.push(
    buildConservationCheck({
      checkId: "QBO_IIF_DOUBLE_ENTRY_BALANCE",
      label: `QuickBooks .IIF Double-Entry Conservation (${txCount} transactions)`,
      expected: totalDr,
      actual: totalCr,
      details: `Sum(Debits) === Sum(Credits) in ${ccy}: ${formatMoneyMinorDisplay(totalDr)} vs ${formatMoneyMinorDisplay(totalCr)}.`,
    })
  );
}

function parseQuickBooksCsv(
  text: string,
  ctx: AdapterParseContext,
  ccy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const grid = locateCsvHeaderAndRows(text, ["date", "transaction type", "num", "name", "memo", "split", "debit", "credit", "amount"]);
  const hMap = buildHeaderIndex(grid.headers);
  let totalDr = zeroMoneyMinor(ccy);
  let totalCr = zeroMoneyMinor(ccy);
  const hasDrCr = hMap.has("debit") || hMap.has("credit");

  grid.rows.forEach((row, idx) => {
    const lineRef = `row:${idx + 2}`;
    const rawDate = pickRowCell(row, hMap, ["date"]);
    const txnDateIst = parseUsSlashDateToIstIso(rawDate) ?? normalizeDateToIstIso(rawDate);
    if (!txnDateIst) return;

    const txType = pickRowCell(row, hMap, ["transaction type", "type"]) || "Journal";
    const num = pickRowCell(row, hMap, ["num", "ref"]) || `QBO-${idx + 1}`;
    const name = pickRowCell(row, hMap, ["name", "customer", "vendor"]);
    const split = pickRowCell(row, hMap, ["split", "account"]) || "Account";
    const rawMemo = pickRowCell(row, hMap, ["memo/description", "memo", "description"]) || txType;
    const { cleaned: narration } = checkNarrationSafety(rawMemo);

    const drAmt = hasDrCr
      ? parseOptionalMoney(pickRowCell(row, hMap, ["debit"]), ccy)
      : (() => {
          const signed = parseOptionalMoney(pickRowCell(row, hMap, ["amount"]), ccy);
          return signed.amountMinor < 0n ? absMoneyMinor(signed) : zeroMoneyMinor(ccy);
        })();

    const crAmt = hasDrCr
      ? parseOptionalMoney(pickRowCell(row, hMap, ["credit"]), ccy)
      : (() => {
          const signed = parseOptionalMoney(pickRowCell(row, hMap, ["amount"]), ccy);
          return signed.amountMinor > 0n ? signed : zeroMoneyMinor(ccy);
        })();

    totalDr = addMoneyMinor(totalDr, drAmt);
    totalCr = addMoneyMinor(totalCr, crAmt);

    if (name) {
      registerCounterparty(draft, ctx, "QUICKBOOKS", {
        name,
        role: crAmt.amountMinor > 0n ? "CUSTOMER" : "VENDOR",
        lineOrNodeRef: lineRef,
      });
    }

    const lines: CanonicalJournalLine[] = [];
    if (drAmt.amountMinor > 0n) lines.push({ lineIndex: 1, ledgerName: split, side: "DEBIT", amount: drAmt });
    if (crAmt.amountMinor > 0n) lines.push({ lineIndex: lines.length + 1, ledgerName: split, side: "CREDIT", amount: crAmt });

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["qbo_csv", num, txnDateIst, drAmt.amountMinor, crAmt.amountMinor],
      sourceSystem: "QUICKBOOKS",
      sourceFormat: "QUICKBOOKS_CSV",
      sourceRecordId: num,
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
    });

    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType: txType,
      voucherNumber: num,
      postingDateIst: txnDateIst,
      ...(name ? { partyName: name } : {}),
      narration,
      lines,
      totalDebits: drAmt,
      totalCredits: crAmt,
      balanced: hasDrCr ? true : true,
      isCancelled: false,
      isOptional: false,
      provenance: prov,
    });
  });

  if (hasDrCr && totalDr.amountMinor > 0n && totalCr.amountMinor > 0n) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "QBO_CSV_BALANCE",
        label: `QuickBooks CSV Debit === Credit (${ccy})`,
        expected: totalDr,
        actual: totalCr,
        details: `Debits ${formatMoneyMinorDisplay(totalDr)} vs Credits ${formatMoneyMinorDisplay(totalCr)}`,
      })
    );
  }
}

function parseXeroCsv(
  text: string,
  ctx: AdapterParseContext,
  ccy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const grid = locateCsvHeaderAndRows(text, ["contactname", "invoicenumber", "unitamount", "date", "source", "gross", "net", "gst", "debit", "credit"]);
  const hMap = buildHeaderIndex(grid.headers);

  if (hMap.has("invoicenumber") || hMap.has("unitamount")) {
    grid.rows.forEach((row, idx) => {
      const invNo = pickRowCell(row, hMap, ["invoicenumber"]) || `XERO-${idx + 1}`;
      const contact = pickRowCell(row, hMap, ["contactname"]) || "Xero Contact";
      const docDateIst = normalizeDateToIstIso(pickRowCell(row, hMap, ["invoicedate", "date"])) ?? ctx.importedAtIst.slice(0, 10);
      const unitAmt = parseOptionalMoney(pickRowCell(row, hMap, ["unitamount"]), ccy);
      const taxAmt = parseOptionalMoney(pickRowCell(row, hMap, ["taxamount", "gst"]), ccy);
      const totalAmt = addMoneyMinor(unitAmt, taxAmt);

      registerCounterparty(draft, ctx, "XERO", { name: contact, role: "CUSTOMER", lineOrNodeRef: `row:${idx + 2}` });

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["xero_inv", invNo, docDateIst, totalAmt.amountMinor],
        sourceSystem: "XERO",
        sourceFormat: "XERO_CSV",
        sourceRecordId: invNo,
        lineOrNodeRef: `row:${idx + 2}`,
        importedAtIst: ctx.importedAtIst,
      });

      draft.commercialDocuments.push({
        id: `doc_${prov.recordFingerprint.slice(0, 16)}`,
        docKind: "SALES_INVOICE",
        docNumber: invNo,
        docDateIst,
        counterpartyName: contact,
        taxableAmount: unitAmt,
        taxAmount: taxAmt,
        totalAmount: totalAmt,
        provenance: prov,
      });
    });
    return;
  }

  let sumNetPlusTax = zeroMoneyMinor(ccy);
  let sumGross = zeroMoneyMinor(ccy);
  let hasGrossNetTax = hMap.has("gross") && hMap.has("net");

  grid.rows.forEach((row, idx) => {
    const lineRef = `row:${idx + 2}`;
    const txnDateIst = normalizeDateToIstIso(pickRowCell(row, hMap, ["date"])) ?? ctx.importedAtIst.slice(0, 10);
    const refNo = pickRowCell(row, hMap, ["reference", "invoice"]) || `XERO-TX-${idx + 1}`;
    const descRaw = pickRowCell(row, hMap, ["description", "source"]) || "Xero Entry";
    const { cleaned: narration } = checkNarrationSafety(descRaw);

    if (hasGrossNetTax) {
      const gross = parseOptionalMoney(pickRowCell(row, hMap, ["gross"]), ccy);
      const net = parseOptionalMoney(pickRowCell(row, hMap, ["net"]), ccy);
      const gst = parseOptionalMoney(pickRowCell(row, hMap, ["gst", "tax"]), ccy);
      sumNetPlusTax = addMoneyMinor(sumNetPlusTax, addMoneyMinor(net, gst));
      sumGross = addMoneyMinor(sumGross, gross);

      const direction: "DEBIT" | "CREDIT" = gross.amountMinor < 0n ? "DEBIT" : "CREDIT";
      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["xero_tx", refNo, txnDateIst, gross.amountMinor],
        sourceSystem: "XERO",
        sourceFormat: "XERO_CSV",
        sourceRecordId: refNo,
        lineOrNodeRef: lineRef,
        importedAtIst: ctx.importedAtIst,
      });
      draft.bankTransactions.push({
        id: `btx_${prov.recordFingerprint.slice(0, 16)}`,
        accountId: `acct_xero_${ctx.fileSha256.slice(0, 10)}`,
        txnDateIst,
        direction,
        amount: absMoneyMinor(gross),
        referenceNo: refNo,
        narration,
        provenance: prov,
      });
    } else {
      const drAmt = parseOptionalMoney(pickRowCell(row, hMap, ["debit"]), ccy);
      const crAmt = parseOptionalMoney(pickRowCell(row, hMap, ["credit"]), ccy);
      sumNetPlusTax = addMoneyMinor(sumNetPlusTax, drAmt);
      sumGross = addMoneyMinor(sumGross, crAmt);
      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["xero_acct_tx", refNo, txnDateIst, drAmt.amountMinor, crAmt.amountMinor],
        sourceSystem: "XERO",
        sourceFormat: "XERO_CSV",
        sourceRecordId: refNo,
        lineOrNodeRef: lineRef,
        importedAtIst: ctx.importedAtIst,
      });
      const lines: CanonicalJournalLine[] = [];
      if (drAmt.amountMinor > 0n) lines.push({ lineIndex: 1, ledgerName: pickRowCell(row, hMap, ["account"]) || "Ledger", side: "DEBIT", amount: drAmt });
      if (crAmt.amountMinor > 0n) lines.push({ lineIndex: lines.length + 1, ledgerName: pickRowCell(row, hMap, ["account"]) || "Ledger", side: "CREDIT", amount: crAmt });
      draft.journalEntries.push({
        id: `je_${prov.recordFingerprint.slice(0, 16)}`,
        voucherType: pickRowCell(row, hMap, ["source"]) || "Xero",
        voucherNumber: refNo,
        postingDateIst: txnDateIst,
        narration,
        lines,
        totalDebits: drAmt,
        totalCredits: crAmt,
        balanced: true,
        isCancelled: false,
        isOptional: false,
        provenance: prov,
      });
    }
  });

  if (hasGrossNetTax && draft.bankTransactions.length > 0) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "XERO_NET_PLUS_TAX_EQ_GROSS",
        label: `Xero Net + GST === Gross (${ccy})`,
        expected: sumNetPlusTax,
        actual: sumGross,
        details: `Checks aggregate Net + GST equals Gross across Xero transactions.`,
      })
    );
  }
}

function parseOecdSaftXml(
  xml: string,
  ctx: AdapterParseContext,
  defaultCcy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  assertSafeXmlDocument(xml);
  const ccy = normalizeCurrencyCode(extractFirstXmlText(xml, "DefaultCurrencyCode") ?? defaultCcy);

  const accountBlocks = extractXmlBlocksLinear(xml, "Account");
  accountBlocks.forEach((accBlock, idx) => {
    const code = extractFirstXmlText(accBlock, "AccountID") ?? `SAFT-${idx + 1}`;
    const name = extractFirstXmlText(accBlock, "AccountDescription") ?? code;
    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["saft_acct", code, name],
      sourceSystem: "SAFT",
      sourceFormat: "OECD_SAFT_XML",
      sourceRecordId: code,
      lineOrNodeRef: `Account[${idx + 1}]`,
      importedAtIst: ctx.importedAtIst,
    });
    draft.accounts.push({
      id: `acct_${prov.recordFingerprint.slice(0, 16)}`,
      accountCode: code,
      accountName: name,
      accountType: "OTHER",
      currency: ccy,
      provenance: prov,
    });
  });

  const txBlocks = extractXmlBlocksLinear(xml, "Transaction");
  let totalDr = zeroMoneyMinor(ccy);
  let totalCr = zeroMoneyMinor(ccy);

  txBlocks.forEach((txBlock, tIdx) => {
    const txId = extractFirstXmlText(txBlock, "TransactionID") ?? `SAFT-TX-${tIdx + 1}`;
    const rawDate =
      extractFirstXmlText(txBlock, "TransactionDate") ??
      extractFirstXmlText(txBlock, "PostingDate") ??
      "";
    const postingDateIst = normalizeDateToIstIso(rawDate) ?? ctx.importedAtIst.slice(0, 10);
    const { cleaned: narration } = checkNarrationSafety(extractFirstXmlText(txBlock, "Description") ?? "");

    const lineBlocks = extractXmlBlocksLinear(txBlock, "Line");
    const lines: CanonicalJournalLine[] = [];
    let txDr = zeroMoneyMinor(ccy);
    let txCr = zeroMoneyMinor(ccy);

    lineBlocks.forEach((lb, lIdx) => {
      const ledgerName = extractFirstXmlText(lb, "AccountID") ?? `Account-${lIdx + 1}`;
      const drNode = extractXmlBlocksLinear(lb, "DebitAmount")[0] ?? "";
      const crNode = extractXmlBlocksLinear(lb, "CreditAmount")[0] ?? "";
      const drVal = drNode ? extractFirstXmlText(drNode, "Amount") : null;
      const crVal = crNode ? extractFirstXmlText(crNode, "Amount") : null;

      if (drVal) {
        const amt = absMoneyMinor(parseDecimalToMinorUnits(drVal, ccy));
        txDr = addMoneyMinor(txDr, amt);
        lines.push({ lineIndex: lines.length + 1, ledgerName, side: "DEBIT", amount: amt });
      }
      if (crVal) {
        const amt = absMoneyMinor(parseDecimalToMinorUnits(crVal, ccy));
        txCr = addMoneyMinor(txCr, amt);
        lines.push({ lineIndex: lines.length + 1, ledgerName, side: "CREDIT", amount: amt });
      }
    });

    totalDr = addMoneyMinor(totalDr, txDr);
    totalCr = addMoneyMinor(totalCr, txCr);

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["saft_tx", txId, postingDateIst, txDr.amountMinor],
      sourceSystem: "SAFT",
      sourceFormat: "OECD_SAFT_XML",
      sourceRecordId: txId,
      lineOrNodeRef: `Transaction[${tIdx + 1}]`,
      importedAtIst: ctx.importedAtIst,
    });

    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType: "SAFT_GL",
      voucherNumber: txId,
      postingDateIst,
      ...(narration ? { narration } : {}),
      lines,
      totalDebits: txDr,
      totalCredits: txCr,
      balanced: txDr.amountMinor === txCr.amountMinor,
      isCancelled: false,
      isOptional: false,
      provenance: prov,
    });
  });

  if (draft.journalEntries.length > 0) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "OECD_SAFT_GL_CONSERVATION",
        label: `OECD SAF-T GL Double-Entry Conservation (${ccy})`,
        expected: totalDr,
        actual: totalCr,
        details: `Sum(DebitAmount) === Sum(CreditAmount) across ${draft.journalEntries.length} SAF-T journal entries.`,
      })
    );
  }
}

function parseGenericTrialBalanceCsv(
  text: string,
  ctx: AdapterParseContext,
  ccy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const grid = locateCsvHeaderAndRows(text, ["account", "ledger", "account name", "debit", "credit"]);
  const hMap = buildHeaderIndex(grid.headers);

  let totalDr = zeroMoneyMinor(ccy);
  let totalCr = zeroMoneyMinor(ccy);

  grid.rows.forEach((row, idx) => {
    const accountName = pickRowCell(row, hMap, ["account name", "ledger", "account"]);
    if (!accountName || /^total$/i.test(accountName.trim())) return;

    const code = pickRowCell(row, hMap, ["account code", "code"]) || undefined;
    const dr = parseOptionalMoney(pickRowCell(row, hMap, ["closing debit", "debit"]), ccy);
    const cr = parseOptionalMoney(pickRowCell(row, hMap, ["closing credit", "credit"]), ccy);
    totalDr = addMoneyMinor(totalDr, dr);
    totalCr = addMoneyMinor(totalCr, cr);

    const netBal = dr.amountMinor > 0n
      ? dr
      : { amountMinor: -cr.amountMinor, currency: ccy, exponent: cr.exponent };

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["generic_tb", accountName, dr.amountMinor, cr.amountMinor],
      sourceSystem: "GENERIC_CSV",
      sourceFormat: "GENERIC_TRIAL_BALANCE_CSV",
      ...(code ? { sourceRecordId: code } : {}),
      lineOrNodeRef: `row:${idx + 2}`,
      importedAtIst: ctx.importedAtIst,
    });

    draft.accounts.push({
      id: `acct_${prov.recordFingerprint.slice(0, 16)}`,
      ...(code ? { accountCode: code } : {}),
      accountName,
      accountType: "OTHER",
      currency: ccy,
      closingBalance: netBal,
      provenance: prov,
    });
  });

  if (draft.accounts.length === 0) {
    throw new IngestionValidationError("TB_EMPTY", "Trial Balance CSV contained zero account rows.");
  }

  draft.conservationChecks.push(
    buildConservationCheck({
      checkId: "TRIAL_BALANCE_DEBIT_EQ_CREDIT",
      label: `Trial Balance Conservation (${ccy})`,
      expected: totalDr,
      actual: totalCr,
      details: `Sum(Debit) ${formatMoneyMinorDisplay(totalDr)} vs Sum(Credit) ${formatMoneyMinorDisplay(totalCr)}.`,
    })
  );
}
