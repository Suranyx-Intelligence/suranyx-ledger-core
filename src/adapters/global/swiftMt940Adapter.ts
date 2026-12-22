/**
 * @suranyx/ledger-core — SWIFT MT940 Bank Statement Adapter
 *
 * Parses MT940 tags :20:, :25:, :28C:, :60F:/:60M:, :61:, :86:, and :62F:/:62M:.
 * Handles comma decimals, C/D/RC/RD signs, and enforces exact opening + credits - debits === closing.
 */

import {
  checkNarrationSafety,
  createEmptyBundleDraft,
  finalizeIngestionBundle,
} from "../../cfir/bundleBuilder.js";
import {
  absMoneyMinor,
  addMoneyMinor,
  formatMoneyMinorDisplay,
  negateMoneyMinor,
  normalizeCurrencyCode,
  parseDecimalToMinorUnits,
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
  CanonicalIngestionBundle,
  DocumentAdapter,
} from "../../cfir/types.js";
import { IngestionValidationError } from "../../parsers/safeTextParsers.js";

interface Mt940Balance {
  readonly balance: MoneyMinor;
  readonly dateIst: string;
}

function parseMt940BalanceField(rawValue: string): Mt940Balance {
  const m = rawValue.trim().match(/^([CD])(\d{6})([A-Z]{3})([0-9]+,[0-9]*|[0-9]+)$/i);
  if (!m) {
    throw new IngestionValidationError("MT940_INVALID_BALANCE", `Malformed MT940 balance tag value: "${rawValue}"`);
  }
  const cd = (m[1] ?? "C").toUpperCase();
  const dateIst = normalizeDateToIstIso(m[2] ?? "") ?? "1970-01-01";
  const ccy = normalizeCurrencyCode(m[3] ?? "EUR");
  const amt = absMoneyMinor(parseDecimalToMinorUnits(m[4] ?? "0", ccy, { decimalSeparator: "," }));
  return {
    balance: cd === "D" ? negateMoneyMinor(amt) : amt,
    dateIst,
  };
}

function maskAcct(raw: string): string {
  const cleaned = raw.replace(/\s+/g, "");
  return cleaned.length <= 4 ? cleaned : `****${cleaned.slice(-4)}`;
}

export const swiftMt940Adapter: DocumentAdapter = {
  id: "swift-mt940-adapter",
  supportedFormats: ["SWIFT_MT940"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const lines = decodedText.split(/\r?\n/);

    // Parse tagged lines (including continuation lines for :86: / :61:)
    const fields: { tag: string; value: string; lineNo: number }[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      const tagMatch = line.match(/^:([0-9]{2}[A-Z]?):(.*)$/);
      if (tagMatch && tagMatch[1]) {
        fields.push({
          tag: tagMatch[1].toUpperCase(),
          value: (tagMatch[2] ?? "").trim(),
          lineNo: i + 1,
        });
      } else if (fields.length > 0 && line.trim() !== "-" && !line.trim().startsWith("{")) {
        const last = fields[fields.length - 1]!;
        last.value = `${last.value} ${line.trim()}`.trim();
      }
    }

    const ref20 = fields.find((f) => f.tag === "20")?.value ?? "MT940";
    const acct25 = fields.find((f) => f.tag === "25")?.value ?? "MT940-ACCT";
    const maskedAcct = maskAcct(acct25);

    const f60 = fields.find((f) => f.tag === "60F" || f.tag === "60M");
    const f62 = fields.find((f) => f.tag === "62F" || f.tag === "62M");
    if (!f60 || !f62) {
      throw new IngestionValidationError(
        "MT940_MISSING_BALANCES",
        "SWIFT MT940 message requires both :60F:/:60M: opening balance and :62F:/:62M: closing balance."
      );
    }

    const opening = parseMt940BalanceField(f60.value);
    const closing = parseMt940BalanceField(f62.value);
    const ccy = opening.balance.currency;

    const acctProv = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["mt940_acct", maskedAcct, ccy, ref20],
      sourceSystem: "SWIFT_MT940",
      sourceFormat: "SWIFT_MT940",
      sourceRecordId: ref20,
      lineOrNodeRef: `tag:25`,
      importedAtIst: ctx.importedAtIst,
    });

    const accountId = `acct_${acctProv.recordFingerprint.slice(0, 16)}`;
    draft.accounts.push({
      id: accountId,
      accountName: `SWIFT MT940 (${maskedAcct})`,
      accountType: "BANK",
      currency: ccy,
      maskedAccountNumber: maskedAcct,
      openingBalance: opening.balance,
      closingBalance: closing.balance,
      provenance: acctProv,
    });

    let sumCredits = zeroMoneyMinor(ccy);
    let sumDebits = zeroMoneyMinor(ccy);

    for (let i = 0; i < fields.length; i++) {
      const fld = fields[i]!;
      if (fld.tag !== "61") continue;

      const lineRef = `tag:61@line${fld.lineNo}`;
      // :61:YYMMDD[MMDD](RC|RD|C|D)[A-Z]?<amount><N|F|S><3charCode><ref>
      const m61 = fld.value.match(
        /^(\d{6})(?:\d{4})?(RC|RD|C|D)[A-Z]?([0-9]+,[0-9]*|[0-9]+)[NFS]([A-Z0-9]{3})(.*)$/i
      );
      if (!m61) {
        draft.diagnostics.push({
          code: "MT940_UNPARSED_LINE61",
          severity: "WARNING",
          message: `Could not parse :61: line "${fld.value}".`,
          lineOrNodeRef: lineRef,
        });
        continue;
      }

      const valDateIst = normalizeDateToIstIso(m61[1] ?? "") ?? opening.dateIst;
      const signMarker = (m61[2] ?? "D").toUpperCase();
      const amount = absMoneyMinor(parseDecimalToMinorUnits(m61[3] ?? "0", ccy, { decimalSeparator: "," }));
      const swiftCode = (m61[4] ?? "MSC").toUpperCase();
      const tailRef = (m61[5] ?? "").trim();

      // Reversal semantics: RD (reversal of debit) restores balance (+), RC (reversal of credit) reduces (-)
      const isCreditEffect = signMarker === "C" || signMarker === "RD";
      const isReversal = signMarker === "RC" || signMarker === "RD";
      const direction: "DEBIT" | "CREDIT" = isCreditEffect ? "CREDIT" : "DEBIT";

      const nextField = fields[i + 1];
      const tag86Text = nextField?.tag === "86" ? nextField.value : `${swiftCode} ${tailRef}`.trim();
      const { cleaned: narration, suspicious } = checkNarrationSafety(tag86Text);

      if (direction === "CREDIT") sumCredits = addMoneyMinor(sumCredits, amount);
      else sumDebits = addMoneyMinor(sumDebits, amount);

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["mt940_61", ref20, maskedAcct, valDateIst, signMarker, amount.amountMinor, i],
        sourceSystem: "SWIFT_MT940",
        sourceFormat: "SWIFT_MT940",
        ...(tailRef ? { sourceRecordId: tailRef.split("//")[0]?.trim() } : {}),
        lineOrNodeRef: lineRef,
        importedAtIst: ctx.importedAtIst,
        statutoryFlags: [
          ...(isReversal ? [`MT940_REVERSAL_${signMarker}`] : []),
          ...(suspicious ? ["SUSPICIOUS_NARRATION"] : []),
        ],
      });

      draft.bankTransactions.push({
        id: `btx_${prov.recordFingerprint.slice(0, 16)}`,
        accountId,
        txnDateIst: valDateIst,
        valueDateIst: valDateIst,
        direction,
        amount,
        ...(tailRef ? { referenceNo: tailRef.split("//")[0]?.trim() } : {}),
        narration,
        ...(suspicious ? { suspiciousPromptInjection: true } : {}),
        ...(isReversal ? { isTransferOrReversalHint: true } : {}),
        provenance: prov,
      });
    }

    const expectedClosing = subMoneyMinor(addMoneyMinor(opening.balance, sumCredits), sumDebits);
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: `MT940_CONSERVATION_${ref20}`,
        label: `SWIFT MT940 Statement (${ref20}, ${ccy}) Conservation`,
        expected: expectedClosing,
        actual: closing.balance,
        details: `Opening (${formatMoneyMinorDisplay(opening.balance)}) + Credits (${formatMoneyMinorDisplay(sumCredits)}) - Debits (${formatMoneyMinorDisplay(sumDebits)}) === Closing (${formatMoneyMinorDisplay(closing.balance)})`,
      })
    );

    draft.figureEvidence.push(
      buildBundleFigureEvidence({
        figureKey: `mt940_closing_${ref20}`,
        displayLabel: `SWIFT MT940 Closing Balance (${ccy})`,
        totalMoney: closing.balance,
        fileName: ctx.fileName,
        fileSha256: ctx.fileSha256,
        format: "SWIFT_MT940",
        importedAtIst: ctx.importedAtIst,
        ruleId: "RULE_SWIFT_MT940",
        ruleName: "SWIFT MT940 Tag 60/61/62 Balance Conservation",
        statutorySource: "SWIFT MT940 Customer Statement Standard",
        formula: ":60F: + Credits - Debits == :62F:",
        calculationTrace: `Credits=${formatMoneyMinorDisplay(sumCredits)}, Debits=${formatMoneyMinorDisplay(sumDebits)}, Closing=${formatMoneyMinorDisplay(closing.balance)}`,
      })
    );

    return finalizeIngestionBundle(ctx, "SWIFT_MT940", draft);
  },
};
