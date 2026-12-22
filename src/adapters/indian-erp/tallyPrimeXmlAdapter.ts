/**
 * @suranyx/ledger-core — TallyPrime XML & JSON Adapter
 *
 * Handles Daybook/Voucher XML, Tally Trial Balance XML, and TallyPrime JSON exports.
 * Preserves Tally sign conventions:
 *   - Standard Tally XML: negative <AMOUNT> + ISDEEMEDPOSITIVE=Yes -> DEBIT; positive + No -> CREDIT.
 *   - Enforces per-voucher and aggregate sum(debits) === sum(credits) conservation checks.
 */

import { verifyGstinChecksum } from "../../internal/gstinChecksum.js";
import {
  checkNarrationSafety,
  createEmptyBundleDraft,
  extractValidatedGstin,
  finalizeIngestionBundle,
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
  CA_SIGNOFF_NOTICE,
  buildBundleFigureEvidence,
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
  assertSafeXmlDocument,
  extractFirstXmlText,
  extractXmlAttr,
  extractXmlBlocksLinear,
  isJsonRecord,
  parseSafeJsonValue,
} from "../../parsers/safeTextParsers.js";

const STATUTORY_LEDGER_HINTS: readonly { pattern: RegExp; hint: string }[] = [
  { pattern: /\b(?:cgst|sgst|igst|utgst|gst)\b/i, hint: "GST_LEDGER" },
  { pattern: /\b(?:tds|sec\s*194|sec\s*393|withholding)\b/i, hint: "TDS_LEDGER" },
  { pattern: /\b(?:rcm|reverse\s*charge|import\s*of\s*service)\b/i, hint: "RCM_LEDGER" },
];

function inferLedgerTaxHint(ledgerName: string): string | undefined {
  for (const rule of STATUTORY_LEDGER_HINTS) {
    if (rule.pattern.test(ledgerName)) return rule.hint;
  }
  return undefined;
}

function classifyTallyVoucherToDocKind(
  voucherType: string
): "SALES_INVOICE" | "PURCHASE_BILL" | "CREDIT_NOTE" | "DEBIT_NOTE" | null {
  const lower = voucherType.trim().toLowerCase();
  if (lower.includes("credit note")) return "CREDIT_NOTE";
  if (lower.includes("debit note")) return "DEBIT_NOTE";
  if (lower.includes("sales")) return "SALES_INVOICE";
  if (lower.includes("purchase")) return "PURCHASE_BILL";
  return null;
}

interface RawTallyLedgerLine {
  ledgerName: string;
  rawAmount: string;
  isDeemedPositive: string | null;
  costCenter?: string;
}

function resolveTallyLinesWithSignConvention(
  rawLines: readonly RawTallyLedgerLine[],
  currency: string
): CanonicalJournalLine[] {
  const parsedMagnitudes = rawLines.map((line) => ({
    line,
    parsed: parseDecimalToMinorUnits(line.rawAmount, currency),
  }));

  const allNonNegative = parsedMagnitudes.every((item) => item.parsed.amountMinor >= 0n);
  const hasExplicitDeemedMix =
    parsedMagnitudes.some((item) => item.line.isDeemedPositive?.toLowerCase() === "yes") &&
    parsedMagnitudes.some((item) => item.line.isDeemedPositive?.toLowerCase() === "no");

  return parsedMagnitudes.map((item, idx) => {
    const absAmt = absMoneyMinor(item.parsed);
    const deemedLower = item.line.isDeemedPositive?.trim().toLowerCase() ?? "";

    let side: "DEBIT" | "CREDIT";
    if (item.parsed.amountMinor < 0n) {
      side = "DEBIT";
    } else if (allNonNegative && hasExplicitDeemedMix && deemedLower === "yes") {
      side = "DEBIT";
    } else if (deemedLower === "yes" && allNonNegative) {
      side = "DEBIT";
    } else {
      side = "CREDIT";
    }

    const taxSectionHint = inferLedgerTaxHint(item.line.ledgerName);
    return {
      lineIndex: idx + 1,
      ledgerName: item.line.ledgerName || "Unclassified Ledger",
      side,
      amount: absAmt,
      ...(item.line.costCenter ? { costCenter: item.line.costCenter } : {}),
      ...(taxSectionHint ? { taxSectionHint } : {}),
    };
  });
}

export const tallyPrimeXmlAdapter: DocumentAdapter = {
  id: "tally-prime-xml-json-adapter",
  supportedFormats: ["TALLY_PRIME_XML", "TALLY_PRIME_JSON"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const defaultCcy = normalizeCurrencyCode(ctx.defaultCurrency ?? "INR");

    if (ctx.profile.format === "TALLY_PRIME_JSON") {
      parseTallyJsonPayload(decodedText, ctx, defaultCcy, draft);
      return finalizeIngestionBundle(ctx, "TALLY_PRIME", draft);
    }

    assertSafeXmlDocument(decodedText);

    const voucherBlocks = extractXmlBlocksLinear(decodedText, "VOUCHER");
    if (voucherBlocks.length > 0) {
      parseTallyVoucherXml(voucherBlocks, ctx, defaultCcy, draft);
      return finalizeIngestionBundle(ctx, "TALLY_PRIME", draft);
    }

    // Tally Trial Balance XML fallback (<DSPACCNAME> + <DSPCLDRAMT>/<DSPCLCRAMT>)
    const accNameBlocks = extractXmlBlocksLinear(decodedText, "DSPACCNAME");
    if (accNameBlocks.length > 0) {
      parseTallyTrialBalanceXml(decodedText, accNameBlocks, ctx, defaultCcy, draft);
      return finalizeIngestionBundle(ctx, "TALLY_PRIME", draft);
    }

    throw new IngestionValidationError(
      "TALLY_NO_VOUCHERS_OR_BALANCES",
      "No <VOUCHER> or Trial Balance <DSPACCNAME> nodes found in TallyPrime XML export."
    );
  },
};

function parseTallyVoucherXml(
  voucherBlocks: readonly string[],
  ctx: AdapterParseContext,
  currency: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  let aggregateDebits = zeroMoneyMinor(currency);
  let aggregateCredits = zeroMoneyMinor(currency);
  let activeVouchers = 0;

  voucherBlocks.forEach((vBlock, idx) => {
    const lineRef = `VOUCHER[${idx + 1}]`;
    const isCancelled =
      (extractFirstXmlText(vBlock, "ISCANCELLED") ??
        extractXmlAttr(vBlock, "ISCANCELLED") ??
        "").toLowerCase() === "yes" ||
      (extractFirstXmlText(vBlock, "ISDELETED") ??
        extractXmlAttr(vBlock, "ISDELETED") ??
        "").toLowerCase() === "yes";

    const isOptional =
      (extractFirstXmlText(vBlock, "ISOPTIONAL") ?? "").toLowerCase() === "yes";

    const rawDate =
      extractFirstXmlText(vBlock, "DATE") ??
      extractFirstXmlText(vBlock, "EFFECTIVEDATE") ??
      extractXmlAttr(vBlock, "DATE") ??
      "";
    const postingDateIst = normalizeDateToIstIso(rawDate);
    if (!postingDateIst) {
      draft.diagnostics.push({
        code: "TALLY_INVALID_VOUCHER_DATE",
        severity: "WARNING",
        message: `Skipped ${lineRef} due to invalid or missing Tally date "${rawDate}".`,
        lineOrNodeRef: lineRef,
      });
      return;
    }

    const voucherType =
      extractXmlAttr(vBlock, "VCHTYPE") ??
      extractFirstXmlText(vBlock, "VOUCHERTYPENAME") ??
      extractFirstXmlText(vBlock, "VCHTYPE") ??
      "Journal";
    const voucherNumber = extractFirstXmlText(vBlock, "VOUCHERNUMBER") ?? undefined;
    const rawNarration = extractFirstXmlText(vBlock, "NARRATION") ?? "";
    const { cleaned: narration, suspicious } = checkNarrationSafety(rawNarration);
    if (suspicious) {
      draft.diagnostics.push({
        code: "SUSPICIOUS_NARRATION_TAGGED",
        severity: "WARNING",
        message: `${lineRef} narration contains prompt-like directives; quarantined as untrusted data.`,
        lineOrNodeRef: lineRef,
      });
    }

    const partyName = extractFirstXmlText(vBlock, "PARTYLEDGERNAME") ?? undefined;
    const partyGstinRaw = extractFirstXmlText(vBlock, "PARTYGSTIN") ?? "";
    const gstinInfo = partyGstinRaw
      ? {
          gstin: partyGstinRaw.trim().toUpperCase(),
          gstinValid: verifyGstinChecksum(partyGstinRaw),
        }
      : extractValidatedGstin(rawNarration);

    if (partyName) {
      registerCounterparty(draft, ctx, "TALLY_PRIME", {
        name: partyName,
        role: voucherType.toLowerCase().includes("sales") ? "CUSTOMER" : "VENDOR",
        ...(gstinInfo.gstin ? { gstin: gstinInfo.gstin } : {}),
        lineOrNodeRef: lineRef,
      });
    }

    let ledgerBlocks = extractXmlBlocksLinear(vBlock, "ALLLEDGERENTRIES.LIST");
    if (ledgerBlocks.length === 0) {
      ledgerBlocks = extractXmlBlocksLinear(vBlock, "LEDGERENTRIES.LIST");
    }

    const rawLines: RawTallyLedgerLine[] = ledgerBlocks.map((lb) => ({
      ledgerName: extractFirstXmlText(lb, "LEDGERNAME") ?? "Unclassified Ledger",
      rawAmount: extractFirstXmlText(lb, "AMOUNT") ?? "0",
      isDeemedPositive: extractFirstXmlText(lb, "ISDEEMEDPOSITIVE"),
      costCenter:
        extractFirstXmlText(lb, "COSTCENTRENAME") ??
        extractFirstXmlText(lb, "NAME") ??
        undefined,
    }));

    const lines = resolveTallyLinesWithSignConvention(rawLines, currency);
    let voucherDebits = zeroMoneyMinor(currency);
    let voucherCredits = zeroMoneyMinor(currency);
    for (const line of lines) {
      if (line.side === "DEBIT") {
        voucherDebits = addMoneyMinor(voucherDebits, line.amount);
      } else {
        voucherCredits = addMoneyMinor(voucherCredits, line.amount);
      }
    }

    const balanced = voucherDebits.amountMinor === voucherCredits.amountMinor;
    const hasStatutoryLine = lines.some((l) => l.taxSectionHint !== undefined);

    if (!isCancelled && !isOptional) {
      activeVouchers += 1;
      aggregateDebits = addMoneyMinor(aggregateDebits, voucherDebits);
      aggregateCredits = addMoneyMinor(aggregateCredits, voucherCredits);

      if (!balanced) {
        draft.diagnostics.push({
          code: "UNBALANCED_TALLY_VOUCHER",
          severity: "ERROR",
          message: `${lineRef} (${voucherType} #${voucherNumber ?? idx + 1}) is unbalanced: Debits ${formatMoneyMinorDisplay(voucherDebits)} vs Credits ${formatMoneyMinorDisplay(voucherCredits)}.`,
          lineOrNodeRef: lineRef,
          needsCaSignoff: true,
        });
      }
    } else if (isCancelled) {
      draft.diagnostics.push({
        code: "TALLY_VOUCHER_CANCELLED",
        severity: "INFO",
        message: `${lineRef} marked cancelled/deleted in Tally and excluded from active ledger totals.`,
        lineOrNodeRef: lineRef,
      });
    }

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["tally_voucher", voucherType, voucherNumber ?? idx + 1, postingDateIst, voucherDebits.amountMinor],
      sourceSystem: "TALLY_PRIME",
      sourceFormat: "TALLY_PRIME_XML",
      ...(voucherNumber ? { sourceRecordId: voucherNumber } : {}),
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: [
        ...(hasStatutoryLine ? ["STATUTORY_LEDGER_REFERENCED", CA_SIGNOFF_NOTICE] : []),
        ...(suspicious ? ["SUSPICIOUS_NARRATION"] : []),
      ],
      needsCaSignoff: hasStatutoryLine,
    });

    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType,
      ...(voucherNumber ? { voucherNumber } : {}),
      postingDateIst,
      ...(partyName ? { partyName } : {}),
      ...(narration ? { narration } : {}),
      lines,
      totalDebits: voucherDebits,
      totalCredits: voucherCredits,
      balanced,
      isCancelled,
      isOptional,
      provenance: prov,
    });

    const docKind = classifyTallyVoucherToDocKind(voucherType);
    if (docKind && !isCancelled && !isOptional && balanced) {
      let taxSum = zeroMoneyMinor(currency);
      for (const l of lines) {
        if (l.taxSectionHint === "GST_LEDGER") {
          taxSum = addMoneyMinor(taxSum, l.amount);
        }
      }
      const totalVal = voucherDebits;
      const taxableVal = {
        amountMinor: totalVal.amountMinor >= taxSum.amountMinor ? totalVal.amountMinor - taxSum.amountMinor : 0n,
        currency,
        exponent: totalVal.exponent,
      };
      draft.commercialDocuments.push({
        id: `doc_${prov.recordFingerprint.slice(0, 16)}`,
        docKind,
        docNumber: voucherNumber ?? `TALLY-${idx + 1}`,
        docDateIst: postingDateIst,
        ...(partyName ? { counterpartyName: partyName } : {}),
        ...(gstinInfo.gstin && docKind === "SALES_INVOICE" ? { buyerGstin: gstinInfo.gstin } : {}),
        ...(gstinInfo.gstin && docKind === "PURCHASE_BILL" ? { sellerGstin: gstinInfo.gstin } : {}),
        taxableAmount: taxableVal,
        taxAmount: taxSum,
        totalAmount: totalVal,
        provenance: prov,
      });
    }
  });

  draft.conservationChecks.push(
    buildConservationCheck({
      checkId: "TALLY_DOUBLE_ENTRY_BALANCE",
      label: `TallyPrime Daybook Double-Entry Balance (${activeVouchers} active vouchers)`,
      expected: aggregateDebits,
      actual: aggregateCredits,
      details: "Verifies sum(active voucher debits) === sum(active voucher credits) to exact minor units.",
    })
  );

  draft.figureEvidence.push(
    buildBundleFigureEvidence({
      figureKey: "tally_total_debits",
      displayLabel: "TallyPrime Active Journal Volume (Debits)",
      totalMoney: aggregateDebits,
      fileName: ctx.fileName,
      fileSha256: ctx.fileSha256,
      format: "TALLY_PRIME_XML",
      importedAtIst: ctx.importedAtIst,
      ruleId: "RULE_TALLY_DOUBLE_ENTRY",
      ruleName: "Double-Entry Voucher Debit/Credit Conservation",
      statutorySource: "ICAI Accounting Standard / Double-Entry Bookkeeping",
      formula: "sum(voucher_debits) == sum(voucher_credits)",
      calculationTrace: `${activeVouchers} active vouchers: Debits=${formatMoneyMinorDisplay(aggregateDebits)}, Credits=${formatMoneyMinorDisplay(aggregateCredits)}`,
    })
  );
}

function parseTallyTrialBalanceXml(
  xml: string,
  accNameBlocks: readonly string[],
  ctx: AdapterParseContext,
  currency: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const infoBlocks = extractXmlBlocksLinear(xml, "DSPACCINFO");
  let totalDebits = zeroMoneyMinor(currency);
  let totalCredits = zeroMoneyMinor(currency);

  const count = Math.min(accNameBlocks.length, infoBlocks.length);
  for (let i = 0; i < count; i++) {
    const nameBlock = accNameBlocks[i] ?? "";
    const infoBlock = infoBlocks[i] ?? "";
    const accName = extractFirstXmlText(nameBlock, "DSPDISPNAME") ?? `Ledger-${i + 1}`;
    const rawDr = extractFirstXmlText(infoBlock, "DSPCLDRAMT") ?? extractFirstXmlText(infoBlock, "DSPCLDRAMTA") ?? "0";
    const rawCr = extractFirstXmlText(infoBlock, "DSPCLCRAMT") ?? extractFirstXmlText(infoBlock, "DSPCLCRAMTA") ?? "0";

    const drAmt = absMoneyMinor(parseDecimalToMinorUnits(rawDr, currency, { allowEmptyAsZero: true }));
    const crAmt = absMoneyMinor(parseDecimalToMinorUnits(rawCr, currency, { allowEmptyAsZero: true }));
    totalDebits = addMoneyMinor(totalDebits, drAmt);
    totalCredits = addMoneyMinor(totalCredits, crAmt);

    const netBal = drAmt.amountMinor > 0n
      ? drAmt
      : { amountMinor: -crAmt.amountMinor, currency, exponent: crAmt.exponent };

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["tally_tb", accName, netBal.amountMinor],
      sourceSystem: "TALLY_PRIME",
      sourceFormat: "TALLY_PRIME_XML",
      lineOrNodeRef: `DSPACCNAME[${i + 1}]`,
      importedAtIst: ctx.importedAtIst,
      needsCaSignoff: inferLedgerTaxHint(accName) !== undefined,
    });

    draft.accounts.push({
      id: `acct_${prov.recordFingerprint.slice(0, 16)}`,
      accountName: accName,
      accountType: /\b(?:bank|hdfc|icici|sbi|axis|kotak|idfc|indusind|yes\s*bank|current\s*a\/?c|savings\s*a\/?c|od\s*a\/?c)\b/i.test(accName)
        ? "BANK"
        : /\bcash\b/i.test(accName)
          ? "CASH"
          : "OTHER",
      currency,
      closingBalance: netBal,
      provenance: prov,
    });
  }

  draft.conservationChecks.push(
    buildConservationCheck({
      checkId: "TALLY_TRIAL_BALANCE",
      label: `TallyPrime Trial Balance (${count} ledgers)`,
      expected: totalDebits,
      actual: totalCredits,
      details: "Verifies sum(closing debit balances) === sum(closing credit balances).",
    })
  );
}

function parseTallyJsonPayload(
  text: string,
  ctx: AdapterParseContext,
  currency: string,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const parsed = parseSafeJsonValue(text);
  if (!isJsonRecord(parsed) || !Array.isArray(parsed.vouchers)) {
    throw new IngestionValidationError(
      "TALLY_JSON_INVALID",
      "TallyPrime JSON export must include a vouchers array."
    );
  }

  let aggregateDebits = zeroMoneyMinor(currency);
  let aggregateCredits = zeroMoneyMinor(currency);

  parsed.vouchers.forEach((entry, idx) => {
    if (!isJsonRecord(entry)) return;
    const lineRef = `vouchers[${idx}]`;
    const isCancelled = entry.isCancelled === true || entry.isDeleted === true;
    const isOptional = entry.isOptional === true;
    const dateRaw = typeof entry.date === "string" ? entry.date : "";
    const postingDateIst = normalizeDateToIstIso(dateRaw);
    if (!postingDateIst) {
      draft.diagnostics.push({
        code: "TALLY_INVALID_VOUCHER_DATE",
        severity: "WARNING",
        message: `Skipped ${lineRef} due to invalid date "${dateRaw}".`,
        lineOrNodeRef: lineRef,
      });
      return;
    }

    const voucherType = typeof entry.voucherType === "string" ? entry.voucherType : "Journal";
    const voucherNumber = typeof entry.voucherNumber === "string" ? entry.voucherNumber : undefined;
    const narrationRaw = typeof entry.narration === "string" ? entry.narration : "";
    const { cleaned: narration, suspicious } = checkNarrationSafety(narrationRaw);
    const ledgerEntriesRaw = Array.isArray(entry.ledgerEntries) ? entry.ledgerEntries : [];

    const rawLines: RawTallyLedgerLine[] = ledgerEntriesRaw
      .filter(isJsonRecord)
      .map((l) => ({
        ledgerName: typeof l.ledgerName === "string" ? l.ledgerName : "Unclassified",
        rawAmount: typeof l.amount === "string" ? l.amount : "0",
        isDeemedPositive: typeof l.isDeemedPositive === "string" ? l.isDeemedPositive : null,
      }));

    const lines = resolveTallyLinesWithSignConvention(rawLines, currency);
    let vDr = zeroMoneyMinor(currency);
    let vCr = zeroMoneyMinor(currency);
    for (const l of lines) {
      if (l.side === "DEBIT") vDr = addMoneyMinor(vDr, l.amount);
      else vCr = addMoneyMinor(vCr, l.amount);
    }

    const balanced = vDr.amountMinor === vCr.amountMinor;
    if (!isCancelled && !isOptional) {
      aggregateDebits = addMoneyMinor(aggregateDebits, vDr);
      aggregateCredits = addMoneyMinor(aggregateCredits, vCr);
    }

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["tally_json", voucherType, voucherNumber ?? idx + 1, postingDateIst, vDr.amountMinor],
      sourceSystem: "TALLY_PRIME",
      sourceFormat: "TALLY_PRIME_JSON",
      ...(voucherNumber ? { sourceRecordId: voucherNumber } : {}),
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: suspicious ? ["SUSPICIOUS_NARRATION"] : [],
      needsCaSignoff: lines.some((l) => l.taxSectionHint !== undefined),
    });

    draft.journalEntries.push({
      id: `je_${prov.recordFingerprint.slice(0, 16)}`,
      voucherType,
      ...(voucherNumber ? { voucherNumber } : {}),
      postingDateIst,
      ...(narration ? { narration } : {}),
      lines,
      totalDebits: vDr,
      totalCredits: vCr,
      balanced,
      isCancelled,
      isOptional,
      provenance: prov,
    });
  });

  draft.conservationChecks.push(
    buildConservationCheck({
      checkId: "TALLY_JSON_DOUBLE_ENTRY_BALANCE",
      label: "TallyPrime JSON Double-Entry Balance",
      expected: aggregateDebits,
      actual: aggregateCredits,
      details: "Verifies sum(debits) === sum(credits) across active Tally JSON vouchers.",
    })
  );
}
