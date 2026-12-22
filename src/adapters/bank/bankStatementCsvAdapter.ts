/**
 * @suranyx/ledger-core — Zero-Dependency Pure-BigInt Bank Statement CSV Adapter
 *
 * Handles Indian & global bank statement CSV exports with zero external libraries:
 *  - Metadata preamble skipping (HDFC "Statement Date: ...", ICICI, SBI, Kotak, Axis)
 *  - Full-month Indian dates ("18-December-2026"), DD/MM/YYYY, DD-MMM-YYYY, YYYY-MM-DD
 *  - Accounting parentheses negatives "₹(45,000.00)", Dr/Cr columns, Withdrawal/Deposit columns
 *  - Trailing "Total" / "Grand Total" / "Closing Balance" footer skipping
 *  - Running-balance cash-walk conservation check (opening + inflows - outflows == closing)
 *  - Prompt-injection narration quarantine flagging
 */

import {
  checkNarrationSafety,
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  parseOptionalMoney,
} from "../../cfir/bundleBuilder.js";
import {
  addMoneyMinor,
  formatMoneyMinorDisplay,
  formatMoneyMinorPlain,
  normalizeCurrencyCode,
  subMoneyMinor,
  zeroMoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  buildBundleFigureEvidence,
  buildConservationCheck,
  makeProvenanceEnvelope,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  DocumentAdapter,
} from "../../cfir/types.js";
import { detectBankFormat, type DetectedBankCode } from "../../internal/bankFormatDetector.js";
import { parseBankCalendarDate } from "../../internal/dates.js";
import {
  detectCsvDelimiter,
  parseCsvRowsLinear,
} from "../../parsers/safeTextParsers.js";

const FOOTER_ROW_RE = /^(?:total|grand\s+total|summary|closing\s+balance|opening\s+balance|statement\s+summary|end\s+of\s+statement)\b/i;

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/^\*/, "").replace(/\s+/g, " ").trim();
}

function findCol(headers: readonly string[], needles: readonly string[], exactOnly: readonly string[] = []): number {
  for (const needle of [...needles, ...exactOnly]) {
    const exact = headers.findIndex((h) => h === needle);
    if (exact >= 0) return exact;
  }
  for (const needle of needles) {
    const partial = headers.findIndex((h) => h.includes(needle));
    if (partial >= 0) return partial;
  }
  return -1;
}

export const bankStatementCsvAdapter: DocumentAdapter = {
  id: "ledger-core-bank-csv",
  supportedFormats: ["SURANYX_BANK_CSV", "GST_TAX_INVOICE", "PDF_TEXT_STATEMENT"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const currency = (ctx.defaultCurrency || "INR").toUpperCase();

    if (ctx.profile.format === "PDF_TEXT_STATEMENT") {
      draft.diagnostics.push({
        code: "PDF_REQUIRES_TEXT_EXTRACTION",
        severity: "INFO",
        message: "Binary PDF detected. Pass extracted plain text or upload CSV/XML/JSON for deterministic row parsing.",
      });
      return finalizeIngestionBundle(ctx, "BANK_EXPORT", draft);
    }

    if (ctx.profile.format === "GST_TAX_INVOICE") {
      const invNo = (/Invoice\s*(?:No\.?|Number)\s*[:\-]?\s*([A-Za-z0-9\/\-_]+)/i.exec(decodedText)?.[1] ?? "INV-UNNUMBERED").trim();
      const invDateRaw = /Invoice\s*Date\s*[:\-]?\s*([^\r\n]+)/i.exec(decodedText)?.[1];
      const invDate = parseBankCalendarDate(invDateRaw) ?? ctx.importedAtIst.slice(0, 10);
      const sellerGstin = /(?:Seller|Supplier)\s*GSTIN\s*[:\-]?\s*([0-9A-Z]{15})/i.exec(decodedText)?.[1]?.toUpperCase();
      const buyerGstin = /Buyer\s*GSTIN\s*[:\-]?\s*([0-9A-Z]{15})/i.exec(decodedText)?.[1]?.toUpperCase();
      const taxableRaw = /Taxable\s*Value\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+(?:\.\d{1,2})?)/i.exec(decodedText)?.[1];
      const cgstRaw = /CGST\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+(?:\.\d{1,2})?)/i.exec(decodedText)?.[1];
      const sgstRaw = /SGST\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+(?:\.\d{1,2})?)/i.exec(decodedText)?.[1];
      const igstRaw = /IGST\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+(?:\.\d{1,2})?)/i.exec(decodedText)?.[1];
      const totalRaw = /Total\s*(?:Invoice\s*)?Value\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+(?:\.\d{1,2})?)/i.exec(decodedText)?.[1];
      const taxable = parseOptionalMoney(taxableRaw, "INR");
      const taxTotal = addMoneyMinor(
        addMoneyMinor(parseOptionalMoney(cgstRaw, "INR"), parseOptionalMoney(sgstRaw, "INR")),
        parseOptionalMoney(igstRaw, "INR")
      );
      const total = totalRaw ? parseOptionalMoney(totalRaw, "INR") : addMoneyMinor(taxable, taxTotal);
      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["gst_inv", invNo, invDate, total.amountMinor],
        sourceSystem: "GENERIC_CSV",
        sourceFormat: "GST_TAX_INVOICE",
        sourceRecordId: invNo,
        lineOrNodeRef: "text:gst_invoice",
        importedAtIst: ctx.importedAtIst,
        needsCaSignoff: true,
      });
      draft.commercialDocuments.push({
        id: `doc_${prov.recordFingerprint.slice(0, 16)}`,
        docKind: /\bcredit\s+note\b/i.test(decodedText) ? "CREDIT_NOTE" : "PURCHASE_BILL",
        docNumber: invNo,
        docDateIst: invDate,
        ...(sellerGstin ? { sellerGstin } : {}),
        ...(buyerGstin ? { buyerGstin } : {}),
        taxableAmount: taxable,
        taxAmount: taxTotal,
        totalAmount: total,
        provenance: prov,
      });
      return finalizeIngestionBundle(ctx, "GENERIC_CSV", draft);
    }

    const delim = detectCsvDelimiter(decodedText);
    const rows = parseCsvRowsLinear(decodedText, delim);
    if (rows.length < 2) {
      draft.diagnostics.push({
        code: "CSV_INSUFFICIENT_ROWS",
        severity: "WARNING",
        message: "CSV statement contained fewer than 2 rows.",
      });
      return finalizeIngestionBundle(ctx, "BANK_EXPORT", draft);
    }

    // Scan up to 35 rows to skip key: value bank preambles cleanly
    let headerIdx = -1;
    let dateCol = -1;
    let descCol = -1;
    let debitCol = -1;
    let creditCol = -1;
    let amountCol = -1;
    let typeCol = -1;
    let balanceCol = -1;
    let refCol = -1;
    let statusCol = -1;
    let currencyCol = -1;
    let bankCode: DetectedBankCode = "OTHER";

    const scanLimit = Math.min(rows.length, 35);
    for (let r = 0; r < scanLimit; r += 1) {
      const raw = rows[r] ?? [];
      if (raw.length < 3) continue;
      // Ignore preamble rows like "Statement Date: 18-December-2026"
      if (raw.length === 2 || /^[\w\s]+:\s*/.test((raw[0] ?? "").trim())) {
        continue;
      }
      const norm = raw.map(normalizeHeader);
      const d = findCol(norm, [
        "date (utc)",
        "date",
        "txn date",
        "tran date",
        "transaction date",
        "posting date",
        "value dt",
        "value date",
      ]);
      const n = findCol(norm, [
        "narration",
        "description",
        "bank description",
        "particulars",
        "remarks",
        "transaction remarks",
        "details",
      ]);
      const dr = findCol(norm, ["withdrawal amt.", "withdrawal amount (inr)", "withdrawal", "debit", "debit amount"], ["dr"]);
      const cr = findCol(norm, ["deposit amt.", "deposit amount (inr)", "deposit", "credit", "credit amount"], ["cr"]);
      const amt = findCol(norm, ["amount", "transaction amount", "txn amount"]);
      if (d >= 0 && n >= 0 && (dr >= 0 || cr >= 0 || amt >= 0)) {
        headerIdx = r;
        dateCol = d;
        descCol = n;
        debitCol = dr;
        creditCol = cr;
        amountCol = amt;
        typeCol = findCol(norm, ["cr/dr", "dr/cr", "type", "txn type"]);
        balanceCol = findCol(norm, ["closing balance", "running balance", "balance"]);
        refCol = findCol(norm, [
          "transferwise id",
          "payment reference",
          "chq./ref.no.",
          "ref no./cheque no.",
          "chq / ref number",
          "check or slip #",
          "reference",
          "ref no",
          "utr",
          "chqno",
        ]);
        statusCol = findCol(norm, ["status"]);
        currencyCol = findCol(norm, ["currency"]);
        bankCode = detectBankFormat(raw);
        break;
      }
    }

    if (headerIdx < 0) {
      draft.diagnostics.push({
        code: "BANK_CSV_HEADER_NOT_FOUND",
        severity: "WARNING",
        message: "Could not locate transaction table header within first 35 rows.",
      });
      return finalizeIngestionBundle(ctx, "BANK_EXPORT", draft);
    }

    const baseCurrency =
      ctx.defaultCurrency
        ? normalizeCurrencyCode(ctx.defaultCurrency)
        : bankCode === "MERCURY" || bankCode === "CHASE"
          ? "USD"
          : currency;
    const dateOrder: "DMY" | "MDY" = bankCode === "CHASE" || bankCode === "MERCURY" ? "MDY" : "DMY";
    const seenRowCurrencies = new Set<string>();
    let skippedNonSettledCount = 0;

    let openingBalance = zeroMoneyMinor(baseCurrency);
    let hasOpeningBalance = false;
    let closingBalance = zeroMoneyMinor(baseCurrency);
    let hasClosingBalance = false;
    let totalInflows = zeroMoneyMinor(baseCurrency);
    let totalOutflows = zeroMoneyMinor(baseCurrency);

    for (let r = headerIdx + 1; r < rows.length; r += 1) {
      const cols = rows[r] ?? [];
      if (cols.length === 0 || cols.every((c) => !c.trim())) continue;

      const rawDate = (cols[dateCol] ?? "").trim();
      const rawDesc = (cols[descCol] ?? "").trim();

      // Skip Summary / Total footer rows cleanly
      if (FOOTER_ROW_RE.test(rawDate) || FOOTER_ROW_RE.test(rawDesc)) {
        if (/^opening\s+balance/i.test(rawDesc) && balanceCol >= 0) {
          const ob = parseOptionalMoney(cols[balanceCol], baseCurrency);
          openingBalance = ob;
          hasOpeningBalance = true;
        }
        continue;
      }

      // Mercury / global exports: exclude Pending, Failed, Cancelled rows cleanly
      if (statusCol >= 0) {
        const st = (cols[statusCol] ?? "").trim().toUpperCase();
        if (st && st !== "SENT" && st !== "COMPLETED" && st !== "SETTLED" && st !== "POSTED" && st !== "CLEARED" && st !== "RECEIVED") {
          if (st === "PENDING" || st === "FAILED" || st === "CANCELLED" || st === "CANCELED" || st === "REVERSED" || st === "VOID") {
            skippedNonSettledCount += 1;
            continue;
          }
        }
      }

      const txnDateIst = parseBankCalendarDate(rawDate, dateOrder);
      if (!txnDateIst) continue;

      let rowCurrency = baseCurrency;
      if (currencyCol >= 0 && (cols[currencyCol] ?? "").trim()) {
        rowCurrency = normalizeCurrencyCode(cols[currencyCol]);
      }

      const refVal = refCol >= 0 ? (cols[refCol] ?? "").trim() : "";
      const drMoney = debitCol >= 0 ? parseOptionalMoney(cols[debitCol], rowCurrency) : zeroMoneyMinor(rowCurrency);
      const crMoney = creditCol >= 0 ? parseOptionalMoney(cols[creditCol], rowCurrency) : zeroMoneyMinor(rowCurrency);
      const rawBal = balanceCol >= 0 ? (cols[balanceCol] ?? "").trim() : "";
      const balMoney = rawBal ? parseOptionalMoney(rawBal, rowCurrency) : undefined;

      let direction: "DEBIT" | "CREDIT" = "DEBIT";
      let amount = zeroMoneyMinor(rowCurrency);

      if (drMoney.amountMinor !== 0n) {
        direction = "DEBIT";
        amount = { ...drMoney, amountMinor: drMoney.amountMinor < 0n ? -drMoney.amountMinor : drMoney.amountMinor };
      } else if (crMoney.amountMinor !== 0n) {
        direction = "CREDIT";
        amount = { ...crMoney, amountMinor: crMoney.amountMinor < 0n ? -crMoney.amountMinor : crMoney.amountMinor };
      } else if (amountCol >= 0) {
        const signed = parseOptionalMoney(cols[amountCol], rowCurrency);
        const typeHint = typeCol >= 0 ? (cols[typeCol] ?? "").trim().toUpperCase() : "";
        if (signed.amountMinor < 0n || typeHint === "DR" || typeHint === "DEBIT") {
          direction = "DEBIT";
          amount = { ...signed, amountMinor: signed.amountMinor < 0n ? -signed.amountMinor : signed.amountMinor };
        } else {
          direction = "CREDIT";
          amount = signed;
        }
      } else {
        continue;
      }

      if (amount.amountMinor === 0n) continue;
      seenRowCurrencies.add(rowCurrency);

      const safety = checkNarrationSafety(rawDesc);
      const flags = safety.suspicious ? ["SUSPICIOUS_NARRATION"] : [];
      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["bank_csv", bankCode, txnDateIst, rowCurrency, direction, amount.amountMinor, safety.cleaned, refVal],
        sourceSystem: "BANK_EXPORT",
        sourceFormat: "SURANYX_BANK_CSV",
        ...(refVal ? { sourceRecordId: refVal } : {}),
        lineOrNodeRef: `row:${r + 1}`,
        importedAtIst: ctx.importedAtIst,
        statutoryFlags: flags,
        needsCaSignoff: safety.suspicious,
      });

      draft.bankTransactions.push({
        id: `tx_${prov.recordFingerprint.slice(0, 16)}`,
        accountId: bankCode === "OTHER" ? "primary_bank" : `${bankCode.toLowerCase()}_${rowCurrency.toLowerCase()}`,
        txnDateIst,
        direction,
        amount,
        ...(balMoney !== undefined ? { runningBalance: balMoney } : {}),
        narration: safety.cleaned,
        ...(refVal ? { referenceNo: refVal } : {}),
        isTransferOrReversalHint: /\b(?:contra|internal\s+transfer|self\s+transfer|reversal|rev\b)/i.test(safety.cleaned),
        provenance: prov,
      });

      if (rowCurrency === baseCurrency && seenRowCurrencies.size === 1) {
        if (direction === "CREDIT") {
          totalInflows = addMoneyMinor(totalInflows, amount);
        } else {
          totalOutflows = addMoneyMinor(totalOutflows, amount);
        }

        if (!hasOpeningBalance && balMoney !== undefined) {
          openingBalance =
            direction === "CREDIT"
              ? subMoneyMinor(balMoney, amount)
              : addMoneyMinor(balMoney, amount);
          hasOpeningBalance = true;
        }
        if (balMoney !== undefined) {
          closingBalance = balMoney;
          hasClosingBalance = true;
        }
      }
    }

    if (skippedNonSettledCount > 0) {
      draft.diagnostics.push({
        code: "SKIPPED_NON_SETTLED_ROWS",
        severity: "INFO",
        message: `Skipped ${skippedNonSettledCount} non-settled (Pending/Failed/Cancelled) bank row(s).`,
      });
    }

    const isSingleBaseCurrency = seenRowCurrencies.size === 1 && seenRowCurrencies.has(baseCurrency);
    if (isSingleBaseCurrency && hasClosingBalance) {
      draft.figureEvidence.push(
        buildBundleFigureEvidence({
          figureKey: "bank_closing_balance",
          displayLabel: "Verified Statement Closing Balance",
          totalMoney: closingBalance,
          fileName: ctx.fileName,
          fileSha256: ctx.fileSha256,
          format: "SURANYX_BANK_CSV",
          importedAtIst: ctx.importedAtIst,
          ruleId: "RULE_BANK_CLOSING_BALANCE",
          ruleName: "Verified Statement Closing Balance Rule",
          statutorySource: "Cash-Basis Bank Statement Closing Balance",
          formula: "Opening Balance + Total Credits - Total Debits = Closing Balance",
          calculationTrace: `plain=${formatMoneyMinorPlain(closingBalance)}; txCount=${draft.bankTransactions.length}`,
        })
      );
    }

    if (isSingleBaseCurrency && hasOpeningBalance && hasClosingBalance) {
      const expectedClosing = subMoneyMinor(addMoneyMinor(openingBalance, totalInflows), totalOutflows);
      const check = buildConservationCheck({
        checkId: "bank_csv_cash_walk",
        label: "Bank CSV Opening + Inflows - Outflows = Closing",
        expected: expectedClosing,
        actual: closingBalance,
        details: `Opening ${formatMoneyMinorDisplay(openingBalance)} + Inflows ${formatMoneyMinorDisplay(totalInflows)} - Outflows ${formatMoneyMinorDisplay(totalOutflows)} vs Closing ${formatMoneyMinorDisplay(closingBalance)}`,
      });
      draft.conservationChecks.push(check);
      if (!check.passed) {
        draft.diagnostics.push({
          code: "CASH_WALK_DRIFT_DETECTED",
          severity: "WARNING",
          message: `Statement cash walk drift detected (${check.driftMinor.toString()} minor units). Verify opening/closing rows or omitted pages.`,
        });
      }
    }

    return finalizeIngestionBundle(ctx, "BANK_EXPORT", draft);
  },
};
