/**
 * @suranyx/ledger-core — ISO 20022 camt.053 XML Bank Statement Adapter
 *
 * Parses standard ISO 20022 <BkToCstmrStmt><Stmt> files across multi-currency accounts.
 * Enforces:
 *   - openingBalance (OPBD/PRCD) + credits - debits === closingBalance (CLBD) to exact minor unit
 *   - IBAN masking (last 4 only)
 *   - Foreign-currency transaction preservation (<AmtDtls><TxAmt> + <CcyXchg>)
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
  negateMoneyMinor,
  normalizeCurrencyCode,
  parseDecimalToMinorUnits,
  parseFxRateScaled,
  subMoneyMinor,
  zeroMoneyMinor,
  type MoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  buildBundleFigureEvidence,
  buildConservationCheck,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalFxConversion,
  CanonicalIngestionBundle,
  DocumentAdapter,
} from "../../cfir/types.js";
import {
  IngestionValidationError,
  assertSafeXmlDocument,
  extractFirstXmlText,
  extractXmlAttr,
  extractXmlBlocksLinear,
} from "../../parsers/safeTextParsers.js";

function maskAccountNumber(raw: string): string {
  const cleaned = raw.replace(/\s+/g, "");
  if (cleaned.length <= 4) return cleaned;
  return `****${cleaned.slice(-4)}`;
}

export const iso20022Camt053Adapter: DocumentAdapter = {
  id: "iso20022-camt053-adapter",
  supportedFormats: ["ISO20022_CAMT053_XML"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    assertSafeXmlDocument(decodedText);
    const draft = createEmptyBundleDraft();

    const stmtBlocks = extractXmlBlocksLinear(decodedText, "Stmt");
    if (stmtBlocks.length === 0) {
      throw new IngestionValidationError(
        "CAMT053_MISSING_STMT",
        "No <Stmt> element found in ISO 20022 camt.053 XML document."
      );
    }

    stmtBlocks.forEach((stmtBlock, sIdx) => {
      const stmtId = extractFirstXmlText(stmtBlock, "Id") ?? `STMT-${sIdx + 1}`;
      const acctBlocks = extractXmlBlocksLinear(stmtBlock, "Acct");
      const acctBlock = acctBlocks[0] ?? "";
      const acctCcy = normalizeCurrencyCode(
        extractFirstXmlText(acctBlock, "Ccy") ?? ctx.defaultCurrency ?? "EUR"
      );
      const ibanOrOthr =
        extractFirstXmlText(acctBlock, "IBAN") ??
        extractFirstXmlText(acctBlock, "Id") ??
        `ACCT-${sIdx + 1}`;
      const maskedAcct = maskAccountNumber(ibanOrOthr);
      const acctName = extractFirstXmlText(acctBlock, "Nm") ?? `ISO20022 Account (${maskedAcct})`;

      let openingBal: MoneyMinor | undefined;
      let closingBal: MoneyMinor | undefined;

      const balBlocks = extractXmlBlocksLinear(stmtBlock, "Bal");
      for (const balBlock of balBlocks) {
        const tpCode = (extractFirstXmlText(balBlock, "Cd") ?? "").toUpperCase();
        const rawAmt = extractFirstXmlText(balBlock, "Amt") ?? "0";
        const amtBlock = extractXmlBlocksLinear(balBlock, "Amt")[0] ?? "";
        const balCcy = normalizeCurrencyCode(extractXmlAttr(amtBlock, "Ccy") ?? acctCcy);
        const ind = (extractFirstXmlText(balBlock, "CdtDbtInd") ?? "CRDT").toUpperCase();
        const mag = absMoneyMinor(parseDecimalToMinorUnits(rawAmt, balCcy));
        const signed = ind === "DBIT" ? negateMoneyMinor(mag) : mag;

        if (tpCode === "OPBD" || tpCode === "PRCD") {
          openingBal = signed;
        } else if (tpCode === "CLBD" || tpCode === "CLAV") {
          closingBal = signed;
        }
      }

      const acctProv = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["camt053_acct", stmtId, maskedAcct, acctCcy],
        sourceSystem: "ISO20022",
        sourceFormat: "ISO20022_CAMT053_XML",
        sourceRecordId: stmtId,
        lineOrNodeRef: `Stmt[${sIdx + 1}].Acct`,
        importedAtIst: ctx.importedAtIst,
      });

      const accountId = `acct_${acctProv.recordFingerprint.slice(0, 16)}`;
      draft.accounts.push({
        id: accountId,
        accountName: acctName,
        accountType: "BANK",
        currency: acctCcy,
        maskedAccountNumber: maskedAcct,
        ...(openingBal ? { openingBalance: openingBal } : {}),
        ...(closingBal ? { closingBalance: closingBal } : {}),
        provenance: acctProv,
      });

      let sumCredits = zeroMoneyMinor(acctCcy);
      let sumDebits = zeroMoneyMinor(acctCcy);

      const ntryBlocks = extractXmlBlocksLinear(stmtBlock, "Ntry");
      ntryBlocks.forEach((ntryBlock, nIdx) => {
        const nodeRef = `Stmt[${sIdx + 1}].Ntry[${nIdx + 1}]`;
        const amtNode = extractXmlBlocksLinear(ntryBlock, "Amt")[0] ?? "";
        const rawAmt = extractFirstXmlText(ntryBlock, "Amt") ?? "0";
        const ntryCcy = normalizeCurrencyCode(extractXmlAttr(amtNode, "Ccy") ?? acctCcy);
        const ind = (extractFirstXmlText(ntryBlock, "CdtDbtInd") ?? "DBIT").toUpperCase();
        const direction: "DEBIT" | "CREDIT" = ind === "CRDT" ? "CREDIT" : "DEBIT";
        const amount = absMoneyMinor(parseDecimalToMinorUnits(rawAmt, ntryCcy));

        const bookDtRaw =
          extractFirstXmlText(extractXmlBlocksLinear(ntryBlock, "BookgDt")[0] ?? "", "Dt") ??
          extractFirstXmlText(extractXmlBlocksLinear(ntryBlock, "BookgDt")[0] ?? "", "DtTm") ??
          extractFirstXmlText(ntryBlock, "Dt") ??
          "";
        const valDtRaw =
          extractFirstXmlText(extractXmlBlocksLinear(ntryBlock, "ValDt")[0] ?? "", "Dt") ??
          extractFirstXmlText(extractXmlBlocksLinear(ntryBlock, "ValDt")[0] ?? "", "DtTm") ??
          "";

        const txnDateIst = normalizeDateToIstIso(bookDtRaw) ?? normalizeDateToIstIso(valDtRaw) ?? ctx.importedAtIst.slice(0, 10);
        const valueDateIst = normalizeDateToIstIso(valDtRaw) ?? undefined;

        const e2eId = extractFirstXmlText(ntryBlock, "EndToEndId") ?? undefined;
        const refNo = extractFirstXmlText(ntryBlock, "AcctSvcrRef") ?? extractFirstXmlText(ntryBlock, "NtryRef") ?? e2eId;
        const rawNarration =
          extractFirstXmlText(ntryBlock, "Ustrd") ??
          extractFirstXmlText(ntryBlock, "AddtlNtryInf") ??
          "ISO20022 Entry";
        const { cleaned: narration, suspicious } = checkNarrationSafety(rawNarration);
        if (suspicious) {
          draft.diagnostics.push({
            code: "SUSPICIOUS_NARRATION_TAGGED",
            severity: "WARNING",
            message: `${nodeRef} remittance info contains prompt-like directives; quarantined as data.`,
            lineOrNodeRef: nodeRef,
          });
        }

        const relatedParties = extractXmlBlocksLinear(ntryBlock, "RltdPties")[0] ?? "";
        const partyBlock =
          direction === "CREDIT"
            ? extractXmlBlocksLinear(relatedParties, "Dbtr")[0] ?? relatedParties
            : extractXmlBlocksLinear(relatedParties, "Cdtr")[0] ?? relatedParties;
        const counterpartyName = extractFirstXmlText(partyBlock, "Nm") ?? undefined;
        if (counterpartyName) {
          registerCounterparty(draft, ctx, "ISO20022", {
            name: counterpartyName,
            role: direction === "CREDIT" ? "CUSTOMER" : "VENDOR",
            lineOrNodeRef: nodeRef,
          });
        }

        // Extract optional original FX details
        let fxInfo: CanonicalFxConversion | undefined;
        const txAmtBlocks = extractXmlBlocksLinear(ntryBlock, "TxAmt");
        if (txAmtBlocks[0]) {
          const origAmtEl = extractXmlBlocksLinear(txAmtBlocks[0], "Amt")[0] ?? "";
          const origCcyRaw = extractXmlAttr(origAmtEl, "Ccy");
          const origAmtText = extractFirstXmlText(txAmtBlocks[0], "Amt");
          const xchgRateText = extractFirstXmlText(txAmtBlocks[0], "XchgRate");
          if (origCcyRaw && origAmtText) {
            const origCcy = normalizeCurrencyCode(origCcyRaw);
            const origMoney = absMoneyMinor(parseDecimalToMinorUnits(origAmtText, origCcy));
            const rateScaled = xchgRateText ? parseFxRateScaled(xchgRateText, 6).toString() : "1000000";
            fxInfo = {
              originalAmount: origMoney,
              convertedAmount: amount,
              rateScaled,
              rateScaleDecimals: 6,
            };
          }
        }

        if (amount.currency === acctCcy) {
          if (direction === "CREDIT") sumCredits = addMoneyMinor(sumCredits, amount);
          else sumDebits = addMoneyMinor(sumDebits, amount);
        }

        const prov = makeProvenanceEnvelope({
          fileSha256: ctx.fileSha256,
          fingerprintParts: ["camt053", stmtId, maskedAcct, txnDateIst, direction, amount.amountMinor, refNo ?? nIdx],
          sourceSystem: "ISO20022",
          sourceFormat: "ISO20022_CAMT053_XML",
          ...(refNo ? { sourceRecordId: refNo } : {}),
          lineOrNodeRef: nodeRef,
          importedAtIst: ctx.importedAtIst,
          statutoryFlags: suspicious ? ["SUSPICIOUS_NARRATION"] : [],
        });

        draft.bankTransactions.push({
          id: `btx_${prov.recordFingerprint.slice(0, 16)}`,
          accountId,
          txnDateIst,
          ...(valueDateIst ? { valueDateIst } : {}),
          direction,
          amount,
          ...(fxInfo ? { fxInfo } : {}),
          ...(refNo ? { referenceNo: refNo } : {}),
          ...(e2eId && e2eId !== "NOTPROVIDED" ? { utrOrEndToEndId: e2eId } : {}),
          narration,
          ...(counterpartyName ? { counterpartyName } : {}),
          ...(suspicious ? { suspiciousPromptInjection: true } : {}),
          provenance: prov,
        });
      });

      if (openingBal && closingBal) {
        const expectedClosing = subMoneyMinor(addMoneyMinor(openingBal, sumCredits), sumDebits);
        draft.conservationChecks.push(
          buildConservationCheck({
            checkId: `CAMT053_CONSERVATION_${stmtId}`,
            label: `ISO 20022 camt.053 Statement (${stmtId}, ${acctCcy}) Conservation`,
            expected: expectedClosing,
            actual: closingBal,
            details: `Opening (${formatMoneyMinorDisplay(openingBal)}) + Credits (${formatMoneyMinorDisplay(sumCredits)}) - Debits (${formatMoneyMinorDisplay(sumDebits)}) === Closing (${formatMoneyMinorDisplay(closingBal)})`,
          })
        );
      }

      draft.figureEvidence.push(
        buildBundleFigureEvidence({
          figureKey: `camt053_closing_${stmtId}`,
          displayLabel: `ISO 20022 Closing Balance (${acctCcy})`,
          totalMoney: closingBal ?? subMoneyMinor(sumCredits, sumDebits),
          fileName: ctx.fileName,
          fileSha256: ctx.fileSha256,
          format: "ISO20022_CAMT053_XML",
          importedAtIst: ctx.importedAtIst,
          ruleId: "RULE_ISO20022_CAMT053",
          ruleName: "ISO 20022 camt.053 Balance Equation",
          statutorySource: "ISO 20022 Bank-to-Customer Statement Standard",
          formula: "OPBD + credits - debits == CLBD",
          calculationTrace: `${ntryBlocks.length} entries (${acctCcy}): Credits=${formatMoneyMinorDisplay(sumCredits)}, Debits=${formatMoneyMinorDisplay(sumDebits)}`,
        })
      );
    });

    return finalizeIngestionBundle(ctx, "ISO20022", draft);
  },
};
