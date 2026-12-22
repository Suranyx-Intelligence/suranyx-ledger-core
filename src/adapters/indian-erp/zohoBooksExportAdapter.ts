/**
 * @suranyx/ledger-core — Zoho Books CSV & JSON Export Adapter
 *
 * Supports multi-currency Zoho Books Journal Exports, Sales/Purchase Invoice CSVs, and Zoho JSON dumps.
 * Enforces exact BigInt double-entry debit === credit and subTotal + tax === total conservation.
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
  zeroMoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  STATUTORY_CITATIONS,
  buildConservationCheck,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  CanonicalJournalLine,
  DocumentAdapter,
} from "../../cfir/types.js";
import {
  IngestionValidationError,
  buildHeaderIndex,
  isJsonRecord,
  locateCsvHeaderAndRows,
  parseSafeJsonValue,
  pickRowCell,
} from "../../parsers/safeTextParsers.js";

export const zohoBooksExportAdapter: DocumentAdapter = {
  id: "zoho-books-export-adapter",
  supportedFormats: ["ZOHO_BOOKS_CSV", "ZOHO_BOOKS_JSON"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const defaultCcy = normalizeCurrencyCode(ctx.defaultCurrency ?? "INR");

    if (ctx.profile.format === "ZOHO_BOOKS_JSON") {
      parseZohoJson(decodedText, ctx, defaultCcy, draft);
      return finalizeIngestionBundle(ctx, "ZOHO_BOOKS", draft);
    }

    const grid = locateCsvHeaderAndRows(decodedText, [
      "journal number",
      "account name",
      "debit",
      "credit",
      "invoice number",
      "customer name",
      "vendor name",
      "gst treatment",
      "subtotal",
      "total",
    ]);
    const hMap = buildHeaderIndex(grid.headers);
    const hasJournalCols = hMap.has("journal number") || (hMap.has("debit") && hMap.has("credit"));

    if (hasJournalCols) {
      parseZohoJournalCsv(grid.rows, hMap, ctx, defaultCcy, draft);
    } else {
      parseZohoCommercialCsv(grid.rows, hMap, ctx, defaultCcy, draft);
    }

    return finalizeIngestionBundle(ctx, "ZOHO_BOOKS", draft);
  },
};

function parseZohoJournalCsv(
  rows: readonly (readonly string[])[],
  hMap: ReadonlyMap<string, number>,
  ctx: AdapterParseContext,
  defaultCcy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  interface GroupedJournal {
    journalNumber: string;
    dateIst: string;
    currency: string;
    narration: string;
    lines: CanonicalJournalLine[];
  }

  const groups = new Map<string, GroupedJournal>();
  const totalsByCcy = new Map<string, { debits: ReturnType<typeof zeroMoneyMinor>; credits: ReturnType<typeof zeroMoneyMinor> }>();

  rows.forEach((row, idx) => {
    const lineRef = `row:${idx + 2}`;
    const jNo = pickRowCell(row, hMap, ["journal number", "journal id", "reference number"]) || `ZHO-JE-${idx + 1}`;
    const rawDate = pickRowCell(row, hMap, ["journal date", "date"]);
    const dateIst = normalizeDateToIstIso(rawDate);
    if (!dateIst) {
      draft.diagnostics.push({
        code: "ZOHO_INVALID_DATE",
        severity: "WARNING",
        message: `Skipped ${lineRef} due to invalid Zoho date "${rawDate}".`,
        lineOrNodeRef: lineRef,
      });
      return;
    }

    const ccy = normalizeCurrencyCode(pickRowCell(row, hMap, ["currency", "currency code"]) || defaultCcy);
    const accountName = pickRowCell(row, hMap, ["account name", "account"]) || "Unclassified Account";
    const notesRaw = pickRowCell(row, hMap, ["notes", "description", "narration"]);
    const { cleaned: notes, suspicious } = checkNarrationSafety(notesRaw);
    if (suspicious) {
      draft.diagnostics.push({
        code: "SUSPICIOUS_NARRATION_TAGGED",
        severity: "WARNING",
        message: `${lineRef} contains prompt-like directives; quarantined as data.`,
        lineOrNodeRef: lineRef,
      });
    }

    const drAmt = parseOptionalMoney(pickRowCell(row, hMap, ["debit", "debit amount", "bcy debit"]), ccy);
    const crAmt = parseOptionalMoney(pickRowCell(row, hMap, ["credit", "credit amount", "bcy credit"]), ccy);

    let bucket = groups.get(jNo);
    if (!bucket) {
      bucket = { journalNumber: jNo, dateIst, currency: ccy, narration: notes, lines: [] };
      groups.set(jNo, bucket);
    }

    if (drAmt.amountMinor > 0n) {
      bucket.lines.push({
        lineIndex: bucket.lines.length + 1,
        ledgerName: accountName,
        side: "DEBIT",
        amount: drAmt,
      });
    }
    if (crAmt.amountMinor > 0n) {
      bucket.lines.push({
        lineIndex: bucket.lines.length + 1,
        ledgerName: accountName,
        side: "CREDIT",
        amount: crAmt,
      });
    }

    let ccyTotals = totalsByCcy.get(ccy);
    if (!ccyTotals) {
      ccyTotals = { debits: zeroMoneyMinor(ccy), credits: zeroMoneyMinor(ccy) };
      totalsByCcy.set(ccy, ccyTotals);
    }
    ccyTotals.debits = addMoneyMinor(ccyTotals.debits, drAmt);
    ccyTotals.credits = addMoneyMinor(ccyTotals.credits, crAmt);
  });

  for (const [, group] of groups.entries()) {
    let drSum = zeroMoneyMinor(group.currency);
    let crSum = zeroMoneyMinor(group.currency);
    for (const line of group.lines) {
      if (line.side === "DEBIT") drSum = addMoneyMinor(drSum, line.amount);
      else crSum = addMoneyMinor(crSum, line.amount);
    }
    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["zoho_journal", group.journalNumber, group.dateIst, group.currency, drSum.amountMinor],
      sourceSystem: "ZOHO_BOOKS",
      sourceFormat: "ZOHO_BOOKS_CSV",
      sourceRecordId: group.journalNumber,
      lineOrNodeRef: `journal:${group.journalNumber}`,
      importedAtIst: ctx.importedAtIst,
    });
    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType: "Journal",
      voucherNumber: group.journalNumber,
      postingDateIst: group.dateIst,
      ...(group.narration ? { narration: group.narration } : {}),
      lines: group.lines,
      totalDebits: drSum,
      totalCredits: crSum,
      balanced: drSum.amountMinor === crSum.amountMinor,
      isCancelled: false,
      isOptional: false,
      provenance: prov,
    });
  }

  for (const [ccy, totals] of totalsByCcy.entries()) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: `ZOHO_JOURNAL_BALANCE_${ccy}`,
        label: `Zoho Books Journal Conservation (${ccy})`,
        expected: totals.debits,
        actual: totals.credits,
        details: `Verifies Debits (${formatMoneyMinorDisplay(totals.debits)}) === Credits (${formatMoneyMinorDisplay(totals.credits)}) in ${ccy}.`,
      })
    );
  }
}

function parseZohoCommercialCsv(
  rows: readonly (readonly string[])[],
  hMap: ReadonlyMap<string, number>,
  ctx: AdapterParseContext,
  defaultCcy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  let sumComputed = zeroMoneyMinor(defaultCcy);
  let sumStated = zeroMoneyMinor(defaultCcy);

  rows.forEach((row, idx) => {
    const lineRef = `row:${idx + 2}`;
    const docNum = pickRowCell(row, hMap, ["invoice number", "bill number", "credit note number"]) || `ZHO-DOC-${idx + 1}`;
    const rawDate = pickRowCell(row, hMap, ["invoice date", "bill date", "date"]);
    const docDateIst = normalizeDateToIstIso(rawDate);
    if (!docDateIst) return;

    const ccy = normalizeCurrencyCode(pickRowCell(row, hMap, ["currency code", "currency"]) || defaultCcy);
    const partyName = pickRowCell(row, hMap, ["customer name", "vendor name", "contact name"]) || "Unknown Contact";
    const gstin = pickRowCell(row, hMap, ["gst identification number", "gstin"]) || undefined;
    const gstTreatment = pickRowCell(row, hMap, ["gst treatment", "tax treatment"]).toLowerCase();

    const isBill = hMap.has("vendor name") || hMap.has("bill number") || gstTreatment.includes("overseas");
    const isForeignImport =
      gstTreatment.includes("overseas") ||
      gstTreatment.includes("import") ||
      (gstTreatment.includes("reverse charge") && ccy !== "INR");

    const subTotal = parseOptionalMoney(pickRowCell(row, hMap, ["subtotal", "sub total", "taxable amount"]), ccy);
    const taxTotal = parseOptionalMoney(pickRowCell(row, hMap, ["tax total", "gst amount", "tax"]), ccy);
    const total = parseOptionalMoney(pickRowCell(row, hMap, ["total", "invoice total", "bill total"]), ccy);

    const expectedTotal = addMoneyMinor(subTotal, taxTotal);
    if (expectedTotal.amountMinor !== total.amountMinor) {
      draft.diagnostics.push({
        code: "ZOHO_DOC_ARITHMETIC_MISMATCH",
        severity: "WARNING",
        message: `${docNum}: SubTotal + Tax (${formatMoneyMinorDisplay(expectedTotal)}) !== Total (${formatMoneyMinorDisplay(total)}).`,
        lineOrNodeRef: lineRef,
        needsCaSignoff: true,
      });
    }

    if (ccy === defaultCcy) {
      sumComputed = addMoneyMinor(sumComputed, expectedTotal);
      sumStated = addMoneyMinor(sumStated, total);
    }

    registerCounterparty(draft, ctx, "ZOHO_BOOKS", {
      name: partyName,
      role: isBill ? "VENDOR" : "CUSTOMER",
      ...(gstin ? { gstin } : {}),
      isForeignSupplier: isForeignImport,
      lineOrNodeRef: lineRef,
    });

    if (isForeignImport) {
      draft.diagnostics.push({
        code: "ZOHO_IMPORT_OF_SERVICES_RCM",
        severity: "INFO",
        message: `${docNum} (${partyName}) flagged as ${STATUTORY_CITATIONS.IGST_IMPORT_RCM}. Indicative — Needs CA Review.`,
        lineOrNodeRef: lineRef,
        needsCaSignoff: true,
      });
    }

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["zoho_doc", docNum, docDateIst, total.amountMinor, ccy],
      sourceSystem: "ZOHO_BOOKS",
      sourceFormat: "ZOHO_BOOKS_CSV",
      sourceRecordId: docNum,
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: isForeignImport ? ["IMPORT_OF_SERVICES_RCM"] : [],
      needsCaSignoff: isForeignImport || taxTotal.amountMinor > 0n,
    });

    draft.commercialDocuments.push({
      id: `doc_${prov.recordFingerprint.slice(0, 16)}`,
      docKind: isBill ? "PURCHASE_BILL" : "SALES_INVOICE",
      docNumber: docNum,
      docDateIst,
      counterpartyName: partyName,
      ...(gstin && isBill ? { sellerGstin: gstin } : {}),
      ...(gstin && !isBill ? { buyerGstin: gstin } : {}),
      taxableAmount: subTotal,
      taxAmount: taxTotal,
      totalAmount: total,
      provenance: prov,
    });
  });

  if (draft.commercialDocuments.length > 0 && sumStated.amountMinor > 0n) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "ZOHO_COMMERCIAL_DOC_CONSERVATION",
        label: "Zoho Books Invoice/Bill SubTotal + Tax === Total",
        expected: sumComputed,
        actual: sumStated,
        details: `Checks aggregate taxable + tax equals aggregate invoice total (${defaultCcy}).`,
      })
    );
  }
}

function parseZohoJson(
  text: string,
  ctx: AdapterParseContext,
  defaultCcy: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const root = parseSafeJsonValue(text);
  if (!isJsonRecord(root)) {
    throw new IngestionValidationError("ZOHO_JSON_INVALID", "Zoho Books JSON must be an object.");
  }

  let totalDr = zeroMoneyMinor(defaultCcy);
  let totalCr = zeroMoneyMinor(defaultCcy);

  if (Array.isArray(root.journals)) {
    root.journals.forEach((item, idx) => {
      if (!isJsonRecord(item)) return;
      const lineRef = `journals[${idx}]`;
      const jNo = typeof item.journal_number === "string" ? item.journal_number : `ZHO-J-${idx + 1}`;
      const ccy = normalizeCurrencyCode(typeof item.currency_code === "string" ? item.currency_code : defaultCcy);
      const dateIst = normalizeDateToIstIso(typeof item.journal_date === "string" ? item.journal_date : "") ?? ctx.importedAtIst.slice(0, 10);
      const rawLines = Array.isArray(item.line_items) ? item.line_items : [];
      const lines: CanonicalJournalLine[] = [];
      let jDr = zeroMoneyMinor(ccy);
      let jCr = zeroMoneyMinor(ccy);

      rawLines.forEach((rl, lIdx) => {
        if (!isJsonRecord(rl)) return;
        const sideRaw = typeof rl.debit_or_credit === "string" ? rl.debit_or_credit.toUpperCase() : "DEBIT";
        const side: "DEBIT" | "CREDIT" = sideRaw === "CREDIT" ? "CREDIT" : "DEBIT";
        const amtRaw = typeof rl.amount === "string" ? rl.amount : "0";
        const money = parseOptionalMoney(amtRaw, ccy);
        lines.push({
          lineIndex: lIdx + 1,
          ledgerName: typeof rl.account_name === "string" ? rl.account_name : "Account",
          side,
          amount: money,
        });
        if (side === "DEBIT") jDr = addMoneyMinor(jDr, money);
        else jCr = addMoneyMinor(jCr, money);
      });

      if (ccy === defaultCcy) {
        totalDr = addMoneyMinor(totalDr, jDr);
        totalCr = addMoneyMinor(totalCr, jCr);
      }

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["zoho_json_je", jNo, dateIst, jDr.amountMinor],
        sourceSystem: "ZOHO_BOOKS",
        sourceFormat: "ZOHO_BOOKS_JSON",
        sourceRecordId: jNo,
        lineOrNodeRef: lineRef,
        importedAtIst: ctx.importedAtIst,
      });

      draft.journalEntries.push({
        id: `je_${prov.recordFingerprint.slice(0, 16)}`,
        voucherType: "Journal",
        voucherNumber: jNo,
        postingDateIst: dateIst,
        lines,
        totalDebits: jDr,
        totalCredits: jCr,
        balanced: jDr.amountMinor === jCr.amountMinor,
        isCancelled: false,
        isOptional: false,
        provenance: prov,
      });
    });

    if (draft.journalEntries.length > 0) {
      draft.conservationChecks.push(
        buildConservationCheck({
          checkId: "ZOHO_JSON_JOURNAL_BALANCE",
          label: "Zoho Books JSON Journal Conservation",
          expected: totalDr,
          actual: totalCr,
          details: `Checks sum(journal debits) === sum(journal credits) in ${defaultCcy}.`,
        })
      );
    }
  }
}
