/**
 * @suranyx/ledger-core — OFX / QFX Adapter (v1 SGML & v2 XML)
 *
 * Parses both Open Financial Exchange v1 SGML (unclosed leaf tags) and v2 XML (<STMTTRN>).
 * Multi-currency aware via <CURDEF>, supports BANKACCTFROM / CCACCTFROM, masks ACCTID,
 * and checks opening+movement===closing whenever opening balance is present.
 */

import {
  checkNarrationSafety,
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  registerCounterparty,
} from "../../cfir/bundleBuilder.js";
import {
  absMoneyMinor,
  addMoneyMinor,
  formatMoneyMinorDisplay,
  normalizeCurrencyCode,
  parseDecimalToMinorUnits,
  subMoneyMinor,
  zeroMoneyMinor,
  type MoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  buildConservationCheck,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  DocumentAdapter,
} from "../../cfir/types.js";
import {
  IngestionValidationError,
  assertSafeXmlDocument,
  decodeXmlEntitiesSafe,
  extractFirstXmlText,
  extractXmlBlocksLinear,
} from "../../parsers/safeTextParsers.js";

function maskAcct(raw: string): string {
  const s = raw.replace(/\s+/g, "");
  return s.length <= 4 ? s : `****${s.slice(-4)}`;
}

function extractOfxLeafTag(block: string, tag: string): string | null {
  // Works for BOTH XML <TAG>val</TAG> and SGML v1 <TAG>val\n (before next <)
  const xmlVal = extractFirstXmlText(block, tag);
  if (xmlVal !== null) return xmlVal;
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sgmlMatch = block.match(new RegExp(`<${escaped}>\\s*([^<\\r\\n]+)`, "i"));
  return sgmlMatch && sgmlMatch[1] !== undefined
    ? decodeXmlEntitiesSafe(sgmlMatch[1]).trim()
    : null;
}

export const ofxQfxAdapter: DocumentAdapter = {
  id: "ofx-qfx-adapter",
  supportedFormats: ["OFX_SGML", "OFX_V2_XML"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    // Block XXE / DOCTYPE / ENTITY payloads across BOTH OFX v1 SGML and v2 XML.
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(decodedText)) {
      throw new IngestionValidationError(
        "OFX_XXE_BLOCKED",
        "OFX/QFX document rejected: DOCTYPE and ENTITY declarations are forbidden."
      );
    }
    if (ctx.profile.format === "OFX_V2_XML") {
      assertSafeXmlDocument(decodedText);
    }

    const draft = createEmptyBundleDraft();
    const ccy = normalizeCurrencyCode(
      extractOfxLeafTag(decodedText, "CURDEF") ?? ctx.defaultCurrency ?? "USD"
    );
    const rawAcctId = extractOfxLeafTag(decodedText, "ACCTID") ?? "OFX-ACCOUNT";
    const maskedAcct = maskAcct(rawAcctId);
    const isCreditCard = /<CCSTMTRS>|<CCACCTFROM>/i.test(decodedText);

    const ledgerBalBlock = extractXmlBlocksLinear(decodedText, "LEDGERBAL")[0] ?? decodedText;
    const rawClosing = extractOfxLeafTag(ledgerBalBlock, "BALAMT");
    const closingBalance: MoneyMinor | undefined = rawClosing
      ? parseDecimalToMinorUnits(rawClosing, ccy)
      : undefined;

    const openBalBlock = extractXmlBlocksLinear(decodedText, "OPENINGBAL")[0] ?? "";
    const rawOpening = openBalBlock ? extractOfxLeafTag(openBalBlock, "BALAMT") : null;
    const openingBalance: MoneyMinor | undefined = rawOpening
      ? parseDecimalToMinorUnits(rawOpening, ccy)
      : undefined;

    const acctProv = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["ofx_acct", maskedAcct, ccy, isCreditCard ? "CC" : "BANK"],
      sourceSystem: "OFX_QFX",
      sourceFormat: ctx.profile.format,
      lineOrNodeRef: "ACCTFROM",
      importedAtIst: ctx.importedAtIst,
    });

    const accountId = `acct_${acctProv.recordFingerprint.slice(0, 16)}`;
    draft.accounts.push({
      id: accountId,
      accountName: isCreditCard ? `OFX Credit Card (${maskedAcct})` : `OFX Account (${maskedAcct})`,
      accountType: isCreditCard ? "CREDIT_CARD" : "BANK",
      currency: ccy,
      maskedAccountNumber: maskedAcct,
      ...(openingBalance ? { openingBalance } : {}),
      ...(closingBalance ? { closingBalance } : {}),
      provenance: acctProv,
    });

    const trnBlocks = extractXmlBlocksLinear(decodedText, "STMTTRN");
    if (trnBlocks.length === 0) {
      throw new IngestionValidationError(
        "OFX_NO_TRANSACTIONS",
        "No <STMTTRN> transaction blocks found in OFX/QFX file."
      );
    }

    let sumCredits = zeroMoneyMinor(ccy);
    let sumDebits = zeroMoneyMinor(ccy);

    trnBlocks.forEach((trnBlock, idx) => {
      const nodeRef = `STMTTRN[${idx + 1}]`;
      const rawAmt = extractOfxLeafTag(trnBlock, "TRNAMT");
      if (!rawAmt) return;

      const signed = parseDecimalToMinorUnits(rawAmt, ccy);
      const direction: "DEBIT" | "CREDIT" = signed.amountMinor < 0n ? "DEBIT" : "CREDIT";
      const amount = absMoneyMinor(signed);

      const rawDate = extractOfxLeafTag(trnBlock, "DTPOSTED") ?? "";
      const txnDateIst = normalizeDateToIstIso(rawDate) ?? ctx.importedAtIst.slice(0, 10);
      const fitid = extractOfxLeafTag(trnBlock, "FITID") ?? undefined;
      const namePart = extractOfxLeafTag(trnBlock, "NAME") ?? "";
      const memoPart = extractOfxLeafTag(trnBlock, "MEMO") ?? "";
      const rawNarration = [namePart, memoPart].filter(Boolean).join(" — ") || "OFX Transaction";
      const { cleaned: narration, suspicious } = checkNarrationSafety(rawNarration);

      if (suspicious) {
        draft.diagnostics.push({
          code: "SUSPICIOUS_NARRATION_TAGGED",
          severity: "WARNING",
          message: `${nodeRef} contains prompt-like directives; quarantined as data.`,
          lineOrNodeRef: nodeRef,
        });
      }

      if (namePart) {
        registerCounterparty(draft, ctx, "OFX_QFX", {
          name: namePart,
          role: direction === "CREDIT" ? "CUSTOMER" : "VENDOR",
          lineOrNodeRef: nodeRef,
        });
      }

      if (direction === "CREDIT") sumCredits = addMoneyMinor(sumCredits, amount);
      else sumDebits = addMoneyMinor(sumDebits, amount);

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["ofx_txn", maskedAcct, fitid ?? idx, txnDateIst, signed.amountMinor],
        sourceSystem: "OFX_QFX",
        sourceFormat: ctx.profile.format,
        ...(fitid ? { sourceRecordId: fitid } : {}),
        lineOrNodeRef: nodeRef,
        importedAtIst: ctx.importedAtIst,
        statutoryFlags: suspicious ? ["SUSPICIOUS_NARRATION"] : [],
      });

      draft.bankTransactions.push({
        id: `btx_${prov.recordFingerprint.slice(0, 16)}`,
        accountId,
        txnDateIst,
        direction,
        amount,
        ...(fitid ? { referenceNo: fitid } : {}),
        narration,
        ...(namePart ? { counterpartyName: namePart } : {}),
        ...(suspicious ? { suspiciousPromptInjection: true } : {}),
        provenance: prov,
      });
    });

    if (openingBalance && closingBalance) {
      const expectedClosing = subMoneyMinor(addMoneyMinor(openingBalance, sumCredits), sumDebits);
      draft.conservationChecks.push(
        buildConservationCheck({
          checkId: `OFX_BALANCE_CONSERVATION_${maskedAcct}`,
          label: `OFX/QFX Statement Conservation (${ccy})`,
          expected: expectedClosing,
          actual: closingBalance,
          details: `Opening (${formatMoneyMinorDisplay(openingBalance)}) + Credits (${formatMoneyMinorDisplay(sumCredits)}) - Debits (${formatMoneyMinorDisplay(sumDebits)}) === Closing (${formatMoneyMinorDisplay(closingBalance)})`,
        })
      );
    }

    return finalizeIngestionBundle(ctx, "OFX_QFX", draft);
  },
};
