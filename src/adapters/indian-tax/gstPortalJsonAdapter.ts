/**
 * @suranyx/ledger-core — India GST Portal JSON Adapter
 *
 * Handles user-downloaded JSONs ONLY (zero scraping):
 *   - GSTR-2B JSON (CGST Act s. 16(2)(aa) + Sec 17(5) blocked ITC handling)
 *   - Post-April 2026 GST IMS JSON (ACCEPT/REJECT/PENDING + post-14th recompute + RCM/Import/ISD exclusion)
 *   - GSTR-1 & GSTR-3B JSON summaries
 * Every record emits needsCaSignoff: true and "Indicative — Needs CA Review".
 */

import { verifyGstinChecksum } from "../../internal/gstinChecksum.js";
import {
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  parseJsonScalarMoney,
  registerCounterparty,
} from "../../cfir/bundleBuilder.js";
import {
  absMoneyMinor,
  addMoneyMinor,
  createMoneyMinor,
  formatMoneyMinorDisplay,
  zeroMoneyMinor,
  type MoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  CA_SIGNOFF_NOTICE,
  STATUTORY_CITATIONS,
  buildBundleFigureEvidence,
  buildConservationCheck,
  getTaxYearLabelFromDate,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  DocumentAdapter,
  ImsActionStatus,
  ItcEligibilityStatus,
} from "../../cfir/types.js";
import {
  IngestionValidationError,
  PARSER_BOMB_LIMITS,
  ParserBombError,
  isJsonRecord,
  parseSafeJsonValue,
} from "../../parsers/safeTextParsers.js";

const SEC_17_5_KEYWORDS = /\b(?:17\s*\(\s*5\s*\)|blocked|ineligible|motor\s*vehicle|food|catering|club|personal|health\s*club|works\s*contract)\b/i;

function strField(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function classifyImsAction(raw: string): ImsActionStatus {
  const upper = raw.trim().toUpperCase();
  if (upper === "ACCEPT" || upper === "ACCEPTED") return "ACCEPT";
  if (upper === "REJECT" || upper === "REJECTED") return "REJECT";
  if (upper === "PENDING") return "PENDING";
  return "NO_ACTION";
}

export const gstPortalJsonAdapter: DocumentAdapter = {
  id: "gst-portal-json-adapter",
  supportedFormats: ["GSTR_2B_JSON", "GST_IMS_JSON", "GSTR_1_JSON", "GSTR_3B_JSON"],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const parsed = parseSafeJsonValue(decodedText);
    const root = isJsonRecord(parsed)
      ? parsed
      : Array.isArray(parsed)
        ? { invoices: parsed }
        : null;

    if (!root) {
      throw new IngestionValidationError("GST_JSON_INVALID", "GST portal JSON must be an object or array.");
    }

    switch (ctx.profile.format) {
      case "GSTR_2B_JSON":
        parseGstr2b(root, ctx, draft);
        break;
      case "GST_IMS_JSON":
        parseGstIms(root, ctx, draft);
        break;
      case "GSTR_1_JSON":
        parseGstr1(root, ctx, draft);
        break;
      case "GSTR_3B_JSON":
        parseGstr3b(root, ctx, draft);
        break;
      default:
        throw new IngestionValidationError("UNSUPPORTED_GST_FORMAT", `Unsupported format: ${ctx.profile.format}`);
    }

    return finalizeIngestionBundle(ctx, "GSTN_PORTAL", draft);
  },
};

function parseGstr2b(
  root: Record<string, unknown>,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const container = isJsonRecord(root.data) ? root.data : root;
  const docdata = isJsonRecord(container.docdata) ? container.docdata : null;
  if (!docdata) {
    throw new IngestionValidationError("GSTR2B_MISSING_DOCDATA", "GSTR-2B JSON missing docdata object.");
  }

  const recipientGstin = strField(container, "gstin", "recipientGstin") || ctx.buyerGstin || "";
  const rtnprd = strField(container, "rtnprd", "fp") || "UNKNOWN";
  const b2bList = Array.isArray(docdata.b2b) ? docdata.b2b : [];
  const b2baList = Array.isArray(docdata.b2ba) ? docdata.b2ba : [];
  const cdnrList = Array.isArray(docdata.cdnr) ? docdata.cdnr : [];
  const cdnraList = Array.isArray(docdata.cdnra) ? docdata.cdnra : [];
  const impgList = Array.isArray(docdata.impg) ? docdata.impg : [];
  const impgsezList = Array.isArray(docdata.impgsez) ? docdata.impgsez : [];

  let eligibleItcTotal = zeroMoneyMinor("INR");
  let blockedSec17_5Total = zeroMoneyMinor("INR");
  let sumTxAndTax = zeroMoneyMinor("INR");
  let sumInvoiceVal = zeroMoneyMinor("INR");
  let totalRecordsSeen = 0;

  const assertCombinedRecordCap = (): void => {
    totalRecordsSeen += 1;
    if (totalRecordsSeen > PARSER_BOMB_LIMITS.MAX_CSV_ROWS) {
      throw new ParserBombError(
        "UPLOAD_ROW_LIMIT_EXCEEDED",
        413,
        `GSTR-2B record count exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_ROWS} combined limit.`
      );
    }
  };

  const applyNoteSign = (m: MoneyMinor, isCreditNote: boolean): MoneyMinor => {
    const mag = absMoneyMinor(m);
    if (mag.amountMinor === 0n) return zeroMoneyMinor(m.currency);
    return isCreditNote ? createMoneyMinor(-mag.amountMinor, m.currency) : mag;
  };

  const resolveItcEligibility = (itcavl: string, reason: string): { isBlocked: boolean; status: ItcEligibilityStatus } => {
    const isBlocked = itcavl === "N" || SEC_17_5_KEYWORDS.test(reason);
    const status: ItcEligibilityStatus = isBlocked
      ? "SEC_17_5_BLOCKED"
      : itcavl === "Y" || itcavl === ""
        ? "ELIGIBLE"
        : "NEEDS_REVIEW";
    return { isBlocked, status };
  };

  const parseSupplierInvoiceSection = (
    list: unknown[],
    section: "b2b" | "b2ba"
  ): void => {
    list.forEach((supplierEntry, sIdx) => {
      if (!isJsonRecord(supplierEntry)) return;
      const supplierGstin = strField(supplierEntry, "ctin", "supplierGstin");
      const supplierName = strField(supplierEntry, "trdnm", "supplierName") || supplierGstin || `Supplier-${sIdx + 1}`;
      const validGstin = supplierGstin ? verifyGstinChecksum(supplierGstin) : false;

      const invList = Array.isArray(supplierEntry.inv) ? supplierEntry.inv : [];
      let anySec175 = false;

      invList.forEach((inv, iIdx) => {
        if (!isJsonRecord(inv)) return;
        assertCombinedRecordCap();
        const lineRef = `docdata.${section}[${sIdx}].inv[${iIdx}]`;
        const invNum = strField(inv, "inum", "invoiceNumber") || `INV-${sIdx + 1}-${iIdx + 1}`;
        const origInvNum = section === "b2ba" ? strField(inv, "oinum", "originalInvoiceNumber") : "";
        const invDate = normalizeDateToIstIso(strField(inv, "dt", "invoiceDate")) ?? undefined;
        const taxable = parseJsonScalarMoney(inv.txval, "INR");
        const cgst = parseJsonScalarMoney(inv.cgst, "INR");
        const sgst = parseJsonScalarMoney(inv.sgst, "INR");
        const igst = parseJsonScalarMoney(inv.igst, "INR");
        const cess = parseJsonScalarMoney(inv.cess, "INR");
        const invVal = parseJsonScalarMoney(inv.val, "INR");

        const totalTax = addMoneyMinor(addMoneyMinor(cgst, sgst), addMoneyMinor(igst, cess));
        const computedInvVal = addMoneyMinor(taxable, totalTax);
        sumTxAndTax = addMoneyMinor(sumTxAndTax, computedInvVal);
        sumInvoiceVal = addMoneyMinor(sumInvoiceVal, invVal.amountMinor > 0n ? invVal : computedInvVal);

        if (invVal.amountMinor > 0n && invVal.amountMinor !== computedInvVal.amountMinor) {
          draft.diagnostics.push({
            code: "GSTR2B_INVOICE_SUM_MISMATCH",
            severity: "WARNING",
            message: `GSTR-2B ${invNum}: taxable+tax (${formatMoneyMinorDisplay(computedInvVal)}) differs from stated val (${formatMoneyMinorDisplay(invVal)}).`,
            lineOrNodeRef: lineRef,
            needsCaSignoff: true,
          });
        }

        const itcavl = strField(inv, "itcavl").toUpperCase();
        const reason = strField(inv, "rsn", "reason");
        const rev = strField(inv, "rev").toUpperCase() === "Y";
        const { isBlocked, status: itcEligibility } = resolveItcEligibility(itcavl, reason);
        if (isBlocked) anySec175 = true;

        if (itcEligibility === "ELIGIBLE") {
          eligibleItcTotal = addMoneyMinor(eligibleItcTotal, totalTax);
        } else if (itcEligibility === "SEC_17_5_BLOCKED") {
          blockedSec17_5Total = addMoneyMinor(blockedSec17_5Total, totalTax);
        }

        if (!validGstin && supplierGstin) {
          draft.diagnostics.push({
            code: "GSTR2B_INVALID_SUPPLIER_GSTIN",
            severity: "WARNING",
            message: `Supplier GSTIN "${supplierGstin}" on invoice ${invNum} failed weighted Mod-36 checksum.`,
            lineOrNodeRef: lineRef,
            needsCaSignoff: true,
          });
        }

        const prov = makeProvenanceEnvelope({
          fileSha256: ctx.fileSha256,
          fingerprintParts: [
            section === "b2b" ? "gstr2b" : "gstr2b_b2ba",
            rtnprd,
            supplierGstin,
            invNum,
            ...(section === "b2ba" && origInvNum ? [origInvNum] : []),
            totalTax.amountMinor,
            itcEligibility,
          ],
          sourceSystem: "GSTN_PORTAL",
          sourceFormat: "GSTR_2B_JSON",
          sourceRecordId: invNum,
          lineOrNodeRef: lineRef,
          importedAtIst: ctx.importedAtIst,
          statutoryFlags: [
            itcEligibility,
            STATUTORY_CITATIONS.GST_SEC_16_2_AA,
            ...(section === "b2ba" ? ["SECTION_B2BA", ...(origInvNum ? [`AMENDS:${origInvNum}`] : [])] : []),
          ],
          needsCaSignoff: true,
        });

        draft.taxRecords.push({
          id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
          regime: "GST",
          formType: section === "b2b" ? "GSTR-2B" : "GSTR-2B-B2BA",
          taxPeriod: rtnprd,
          taxYearOrFy: invDate ? getTaxYearLabelFromDate(invDate) : "CURRENT_PERIOD",
          ...(supplierGstin ? { supplierGstin } : {}),
          ...(recipientGstin ? { recipientGstin } : {}),
          invoiceOrChallanNo: invNum,
          ...(invDate ? { docDateIst: invDate } : {}),
          taxableValue: taxable,
          cgst,
          sgst,
          igst,
          cess,
          totalTax,
          itcEligibility,
          rcmApplicable: rev,
          ...(rev ? { rcmScopeReason: "GSTR-2B Reverse Charge Supply (rev=Y)" } : {}),
          statutoryCitations: [
            STATUTORY_CITATIONS.GST_SEC_16_2_AA,
            ...(isBlocked ? [STATUTORY_CITATIONS.GST_SEC_17_5] : []),
            ...(section === "b2ba" && origInvNum ? [`Amended Invoice Ref: ${origInvNum}`] : []),
          ],
          recomputeRequired: false,
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          provenance: prov,
        });
      });

      registerCounterparty(draft, ctx, "GSTN_PORTAL", {
        name: supplierName,
        role: "VENDOR",
        ...(supplierGstin ? { gstin: supplierGstin } : {}),
        isBlockedSec17_5Hint: anySec175,
        lineOrNodeRef: `docdata.${section}[${sIdx}]`,
      });
    });
  };

  const parseNoteSection = (
    list: unknown[],
    section: "cdnr" | "cdnra"
  ): void => {
    list.forEach((supplierEntry, sIdx) => {
      if (!isJsonRecord(supplierEntry)) return;
      const supplierGstin = strField(supplierEntry, "ctin", "supplierGstin");
      const supplierName = strField(supplierEntry, "trdnm", "supplierName") || supplierGstin || `Supplier-${sIdx + 1}`;
      const validGstin = supplierGstin ? verifyGstinChecksum(supplierGstin) : false;

      const ntList = Array.isArray(supplierEntry.nt) ? supplierEntry.nt : [];
      let anySec175 = false;

      ntList.forEach((nt, nIdx) => {
        if (!isJsonRecord(nt)) return;
        assertCombinedRecordCap();
        const lineRef = `docdata.${section}[${sIdx}].nt[${nIdx}]`;
        const noteNum = strField(nt, "ntnum", "noteNumber", "inum") || `NOTE-${sIdx + 1}-${nIdx + 1}`;
        const origNoteNum = section === "cdnra" ? strField(nt, "ontnum", "originalNoteNumber") : "";
        const rawTyp = strField(nt, "typ", "nttyp", "noteType").toUpperCase();
        const isCreditNote = rawTyp === "C" || rawTyp === "CN" || rawTyp === "CREDIT";
        const isDebitNote = rawTyp === "D" || rawTyp === "DN" || rawTyp === "DEBIT";
        const noteDate = normalizeDateToIstIso(strField(nt, "dt", "noteDate")) ?? undefined;

        const taxable = applyNoteSign(parseJsonScalarMoney(nt.txval, "INR"), isCreditNote);
        const cgst = applyNoteSign(parseJsonScalarMoney(nt.cgst, "INR"), isCreditNote);
        const sgst = applyNoteSign(parseJsonScalarMoney(nt.sgst, "INR"), isCreditNote);
        const igst = applyNoteSign(parseJsonScalarMoney(nt.igst, "INR"), isCreditNote);
        const cess = applyNoteSign(parseJsonScalarMoney(nt.cess, "INR"), isCreditNote);
        const rawVal = parseJsonScalarMoney(nt.val, "INR");
        const signedNoteVal = applyNoteSign(rawVal, isCreditNote);

        const totalTax = addMoneyMinor(addMoneyMinor(cgst, sgst), addMoneyMinor(igst, cess));
        const computedVal = addMoneyMinor(taxable, totalTax);
        sumTxAndTax = addMoneyMinor(sumTxAndTax, computedVal);
        sumInvoiceVal = addMoneyMinor(sumInvoiceVal, rawVal.amountMinor !== 0n ? signedNoteVal : computedVal);

        if (rawVal.amountMinor !== 0n && signedNoteVal.amountMinor !== computedVal.amountMinor) {
          draft.diagnostics.push({
            code: "GSTR2B_INVOICE_SUM_MISMATCH",
            severity: "WARNING",
            message: `GSTR-2B ${section.toUpperCase()} ${noteNum}: taxable+tax (${formatMoneyMinorDisplay(computedVal)}) differs from stated val (${formatMoneyMinorDisplay(signedNoteVal)}).`,
            lineOrNodeRef: lineRef,
            needsCaSignoff: true,
          });
        }

        const itcavl = strField(nt, "itcavl").toUpperCase();
        const reason = strField(nt, "rsn", "reason");
        const rev = strField(nt, "rev").toUpperCase() === "Y";
        let { isBlocked, status: itcEligibility } = resolveItcEligibility(itcavl, reason);

        if (!isCreditNote && !isDebitNote) {
          itcEligibility = "NEEDS_REVIEW";
          draft.diagnostics.push({
            code: "GSTR2B_UNKNOWN_NOTE_TYPE",
            severity: "WARNING",
            message: `GSTR-2B ${section.toUpperCase()} ${noteNum} has unrecognized note type "${rawTyp}"; marked NEEDS_REVIEW.`,
            lineOrNodeRef: lineRef,
            needsCaSignoff: true,
          });
        }
        if (isBlocked) anySec175 = true;

        if (itcEligibility === "ELIGIBLE") {
          eligibleItcTotal = addMoneyMinor(eligibleItcTotal, totalTax);
        } else if (itcEligibility === "SEC_17_5_BLOCKED") {
          blockedSec17_5Total = addMoneyMinor(blockedSec17_5Total, totalTax);
        }

        if (!validGstin && supplierGstin) {
          draft.diagnostics.push({
            code: "GSTR2B_INVALID_SUPPLIER_GSTIN",
            severity: "WARNING",
            message: `Supplier GSTIN "${supplierGstin}" on note ${noteNum} failed weighted Mod-36 checksum.`,
            lineOrNodeRef: lineRef,
            needsCaSignoff: true,
          });
        }

        const prov = makeProvenanceEnvelope({
          fileSha256: ctx.fileSha256,
          fingerprintParts: [
            `gstr2b_${section}`,
            rtnprd,
            supplierGstin,
            noteNum,
            rawTyp,
            ...(section === "cdnra" && origNoteNum ? [origNoteNum] : []),
            totalTax.amountMinor,
            itcEligibility,
          ],
          sourceSystem: "GSTN_PORTAL",
          sourceFormat: "GSTR_2B_JSON",
          sourceRecordId: noteNum,
          lineOrNodeRef: lineRef,
          importedAtIst: ctx.importedAtIst,
          statutoryFlags: [
            itcEligibility,
            STATUTORY_CITATIONS.GST_SEC_16_2_AA,
            section === "cdnr" ? "SECTION_CDNR" : "SECTION_CDNRA",
            isCreditNote ? "NOTE_TYPE_C_CREDIT" : isDebitNote ? "NOTE_TYPE_D_DEBIT" : "NOTE_TYPE_UNKNOWN",
            ...(origNoteNum ? [`AMENDS:${origNoteNum}`] : []),
          ],
          needsCaSignoff: true,
        });

        draft.taxRecords.push({
          id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
          regime: "GST",
          formType: section === "cdnr" ? "GSTR-2B-CDNR" : "GSTR-2B-CDNRA",
          taxPeriod: rtnprd,
          taxYearOrFy: noteDate ? getTaxYearLabelFromDate(noteDate) : "CURRENT_PERIOD",
          ...(supplierGstin ? { supplierGstin } : {}),
          ...(recipientGstin ? { recipientGstin } : {}),
          invoiceOrChallanNo: noteNum,
          ...(noteDate ? { docDateIst: noteDate } : {}),
          taxableValue: taxable,
          cgst,
          sgst,
          igst,
          cess,
          totalTax,
          itcEligibility,
          rcmApplicable: rev,
          ...(rev ? { rcmScopeReason: `GSTR-2B ${section.toUpperCase()} Reverse Charge Note (rev=Y)` } : {}),
          statutoryCitations: [
            STATUTORY_CITATIONS.GST_SEC_16_2_AA,
            ...(isBlocked ? [STATUTORY_CITATIONS.GST_SEC_17_5] : []),
            ...(isCreditNote ? ["Credit Note ITC Reduction (typ=C)"] : []),
            ...(section === "cdnra" && origNoteNum ? [`Amended Note Ref: ${origNoteNum}`] : []),
          ],
          recomputeRequired: false,
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          provenance: prov,
        });
      });

      registerCounterparty(draft, ctx, "GSTN_PORTAL", {
        name: supplierName,
        role: "VENDOR",
        ...(supplierGstin ? { gstin: supplierGstin } : {}),
        isBlockedSec17_5Hint: anySec175,
        lineOrNodeRef: `docdata.${section}[${sIdx}]`,
      });
    });
  };

  const parseImportSection = (
    list: unknown[],
    section: "impg" | "impgsez"
  ): void => {
    const pushBoe = (
      boe: Record<string, unknown>,
      lineRef: string,
      supplierGstin: string,
      supplierName: string
    ): void => {
      assertCombinedRecordCap();
      const boeNum = strField(boe, "boenum", "boeNumber", "refnum") || `BOE-${totalRecordsSeen}`;
      const boeDate = normalizeDateToIstIso(strField(boe, "boedt", "boeDate", "refdt")) ?? undefined;
      const portCode = strField(boe, "portcode", "portCode");
      const isAmended = boe.isamd === true || strField(boe, "isamd").toUpperCase() === "Y";
      const taxable = parseJsonScalarMoney(boe.txval, "INR");
      const cgst = zeroMoneyMinor("INR");
      const sgst = zeroMoneyMinor("INR");
      const igst = parseJsonScalarMoney(boe.igst, "INR");
      const cess = parseJsonScalarMoney(boe.cess, "INR");
      const rawVal = parseJsonScalarMoney(boe.val, "INR");

      const totalTax = addMoneyMinor(igst, cess);
      const computedVal = addMoneyMinor(taxable, totalTax);
      sumTxAndTax = addMoneyMinor(sumTxAndTax, computedVal);
      sumInvoiceVal = addMoneyMinor(sumInvoiceVal, rawVal.amountMinor > 0n ? rawVal : computedVal);

      const itcavl = strField(boe, "itcavl").toUpperCase();
      const reason = strField(boe, "rsn", "reason");
      const { isBlocked, status: itcEligibility } = resolveItcEligibility(itcavl, reason);

      if (itcEligibility === "ELIGIBLE") {
        eligibleItcTotal = addMoneyMinor(eligibleItcTotal, totalTax);
      } else if (isBlocked) {
        blockedSec17_5Total = addMoneyMinor(blockedSec17_5Total, totalTax);
      }

      if (supplierName) {
        registerCounterparty(draft, ctx, "GSTN_PORTAL", {
          name: supplierName,
          role: "VENDOR",
          ...(supplierGstin ? { gstin: supplierGstin } : {}),
          isForeignSupplier: section === "impg",
          lineOrNodeRef: lineRef,
        });
      }

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: [
          `gstr2b_${section}`,
          rtnprd,
          supplierGstin,
          portCode,
          boeNum,
          totalTax.amountMinor,
          isAmended ? "AMD" : "ORIG",
        ],
        sourceSystem: "GSTN_PORTAL",
        sourceFormat: "GSTR_2B_JSON",
        sourceRecordId: boeNum,
        lineOrNodeRef: lineRef,
        importedAtIst: ctx.importedAtIst,
        statutoryFlags: [
          itcEligibility,
          section === "impg" ? "SECTION_IMPG" : "SECTION_IMPGSEZ",
          "IGST_IMPORT_OF_GOODS",
          ...(portCode ? [`PORT:${portCode}`] : []),
          ...(isAmended ? ["AMENDED_BOE"] : []),
        ],
        needsCaSignoff: true,
      });

      draft.taxRecords.push({
        id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
        regime: "GST",
        formType: section === "impg" ? "GSTR-2B-IMPG" : "GSTR-2B-IMPGSEZ",
        taxPeriod: rtnprd,
        taxYearOrFy: boeDate ? getTaxYearLabelFromDate(boeDate) : "CURRENT_PERIOD",
        ...(supplierGstin ? { supplierGstin } : {}),
        ...(recipientGstin ? { recipientGstin } : {}),
        invoiceOrChallanNo: boeNum,
        ...(boeDate ? { docDateIst: boeDate } : {}),
        taxableValue: taxable,
        cgst,
        sgst,
        igst,
        cess,
        totalTax,
        itcEligibility,
        rcmApplicable: false,
        statutoryCitations: [
          STATUTORY_CITATIONS.GST_SEC_16_2_AA,
          `Bill of Entry IGST (${section.toUpperCase()}${portCode ? ` · Port ${portCode}` : ""})`,
          ...(isBlocked ? [STATUTORY_CITATIONS.GST_SEC_17_5] : []),
        ],
        recomputeRequired: false,
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        provenance: prov,
      });
    };

    list.forEach((entry, idx) => {
      if (!isJsonRecord(entry)) return;
      const supplierGstin = strField(entry, "ctin", "supplierGstin");
      const supplierName = strField(entry, "trdnm", "supplierName");
      if (Array.isArray(entry.boe)) {
        entry.boe.forEach((boeEntry, bIdx) => {
          if (!isJsonRecord(boeEntry)) return;
          pushBoe(boeEntry, `docdata.${section}[${idx}].boe[${bIdx}]`, supplierGstin, supplierName);
        });
      } else {
        pushBoe(entry, `docdata.${section}[${idx}]`, supplierGstin, supplierName);
      }
    });
  };

  parseSupplierInvoiceSection(b2bList, "b2b");
  parseSupplierInvoiceSection(b2baList, "b2ba");
  parseNoteSection(cdnrList, "cdnr");
  parseNoteSection(cdnraList, "cdnra");
  parseImportSection(impgList, "impg");
  parseImportSection(impgsezList, "impgsez");

  if (draft.taxRecords.length > 0) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "GSTR2B_INVOICE_CONSERVATION",
        label: `GSTR-2B Taxable + Tax === Invoice Value (${draft.taxRecords.length} invoices)`,
        expected: sumTxAndTax,
        actual: sumInvoiceVal,
        details: `Eligible ITC: ${formatMoneyMinorDisplay(eligibleItcTotal)}, Blocked Sec 17(5): ${formatMoneyMinorDisplay(blockedSec17_5Total)} (${CA_SIGNOFF_NOTICE}).`,
      })
    );

    draft.figureEvidence.push(
      buildBundleFigureEvidence({
        figureKey: "gstr2b_eligible_itc",
        displayLabel: `GSTR-2B Eligible ITC (${CA_SIGNOFF_NOTICE})`,
        totalMoney: eligibleItcTotal,
        fileName: ctx.fileName,
        fileSha256: ctx.fileSha256,
        format: "GSTR_2B_JSON",
        importedAtIst: ctx.importedAtIst,
        ruleId: "RULE_GSTR2B_SEC16_2_AA",
        ruleName: "CGST Act Sec 16(2)(aa) & Sec 17(5) Filter",
        statutorySource: STATUTORY_CITATIONS.GST_SEC_16_2_AA,
        formula: "sum(itcavl == 'Y' ? cgst + sgst + igst + cess : 0)",
        calculationTrace: `Eligible=${formatMoneyMinorDisplay(eligibleItcTotal)}, Blocked Sec 17(5)=${formatMoneyMinorDisplay(blockedSec17_5Total)}`,
      })
    );
  }
}

function parseGstIms(
  root: Record<string, unknown>,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const container = isJsonRecord(root.data) ? root.data : root;
  const rawRecords =
    (Array.isArray(container.imsdata) ? container.imsdata : null) ??
    (Array.isArray(container.imsRecords) ? container.imsRecords : null) ??
    (Array.isArray(container.invoices) ? container.invoices : null) ??
    [];

  const recipientGstin = strField(container, "gstin", "recipientGstin") || ctx.buyerGstin || "";
  const rtnprd = strField(container, "rtnprd", "fp") || "CURRENT_IMS";

  let acceptedItc = zeroMoneyMinor("INR");
  let excludedOutsideOrRejected = zeroMoneyMinor("INR");
  let anyRecomputeRequired = false;

  rawRecords.forEach((rec, idx) => {
    if (!isJsonRecord(rec)) return;
    const lineRef = `ims[${idx}]`;
    const supplierGstin = strField(rec, "ctin", "supplierGstin");
    const supplierName = strField(rec, "trdnm", "supplierName") || supplierGstin || `IMS Supplier ${idx + 1}`;
    const invNum = strField(rec, "inum", "invoiceNumber") || `IMS-${idx + 1}`;
    const invDate = normalizeDateToIstIso(strField(rec, "dt", "invoiceDate")) ?? undefined;

    const taxable = parseJsonScalarMoney(rec.txval ?? rec.taxableValue, "INR");
    const cgst = parseJsonScalarMoney(rec.cgst, "INR");
    const sgst = parseJsonScalarMoney(rec.sgst, "INR");
    const igst = parseJsonScalarMoney(rec.igst, "INR");
    const cess = parseJsonScalarMoney(rec.cess, "INR");
    const totalTax = addMoneyMinor(addMoneyMinor(cgst, sgst), addMoneyMinor(igst, cess));

    const imsAction = classifyImsAction(strField(rec, "imsAction", "actionTaken", "action"));
    const supplyType = strField(rec, "supplyType", "recordType", "category").toUpperCase();
    const isImportOrRcm =
      rec.isRcm === true ||
      rec.rcm === true ||
      supplyType.includes("RCM") ||
      supplyType.includes("IMPORT") ||
      supplyType.includes("IGST_IMPORT");
    const isIsd = rec.isIsd === true || supplyType.includes("ISD");
    const outsideIms = isImportOrRcm || isIsd || rec.outsideImsScope === true;

    const recomputeRequired =
      rec.recomputeRequired === true ||
      rec.post14thModified === true ||
      imsAction === "PENDING";
    if (recomputeRequired) anyRecomputeRequired = true;

    let itcEligibility: ItcEligibilityStatus;
    const citations: string[] = [STATUTORY_CITATIONS.GST_IMS_SCOPE];

    if (outsideIms) {
      itcEligibility = "OUTSIDE_IMS_SCOPE";
      if (isImportOrRcm) citations.push(STATUTORY_CITATIONS.IGST_IMPORT_RCM);
      excludedOutsideOrRejected = addMoneyMinor(excludedOutsideOrRejected, totalTax);
    } else if (imsAction === "REJECT") {
      itcEligibility = "INELIGIBLE";
      excludedOutsideOrRejected = addMoneyMinor(excludedOutsideOrRejected, totalTax);
    } else if (imsAction === "PENDING") {
      itcEligibility = "NEEDS_REVIEW";
      excludedOutsideOrRejected = addMoneyMinor(excludedOutsideOrRejected, totalTax);
    } else {
      itcEligibility = "ELIGIBLE";
      acceptedItc = addMoneyMinor(acceptedItc, totalTax);
    }

    if (supplierName) {
      registerCounterparty(draft, ctx, "GSTN_PORTAL", {
        name: supplierName,
        role: "VENDOR",
        ...(supplierGstin ? { gstin: supplierGstin } : {}),
        isForeignSupplier: supplyType.includes("IMPORT"),
        lineOrNodeRef: lineRef,
      });
    }

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["gst_ims", rtnprd, supplierGstin, invNum, imsAction, itcEligibility, totalTax.amountMinor],
      sourceSystem: "GSTN_PORTAL",
      sourceFormat: "GST_IMS_JSON",
      sourceRecordId: invNum,
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: [imsAction, itcEligibility, ...(recomputeRequired ? ["RECOMPUTE_GSTR2B_REQUIRED"] : [])],
      needsCaSignoff: true,
    });

    draft.taxRecords.push({
      id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
      regime: "GST",
      formType: "GST-IMS",
      taxPeriod: rtnprd,
      taxYearOrFy: invDate ? getTaxYearLabelFromDate(invDate) : "POST_APRIL_2026",
      ...(supplierGstin ? { supplierGstin } : {}),
      ...(recipientGstin ? { recipientGstin } : {}),
      invoiceOrChallanNo: invNum,
      ...(invDate ? { docDateIst: invDate } : {}),
      taxableValue: taxable,
      cgst,
      sgst,
      igst,
      cess,
      totalTax,
      itcEligibility,
      imsAction,
      rcmApplicable: isImportOrRcm,
      ...(outsideIms
        ? {
            rcmScopeReason: isImportOrRcm
              ? "RCM / Import of Services flows outside standard supplier IMS queue (IGST Act s. 5(3))."
              : "ISD credit distribution sits outside supplier IMS queue.",
          }
        : {}),
      statutoryCitations: citations,
      recomputeRequired,
      needsCaSignoff: true,
      caNotice: CA_SIGNOFF_NOTICE,
      provenance: prov,
    });
  });

  if (anyRecomputeRequired) {
    draft.diagnostics.push({
      code: "IMS_RECOMPUTE_REQUIRED",
      severity: "WARNING",
      message: `One or more GST IMS items are PENDING or modified post-14th; Recompute GSTR-2B recommended before GSTR-3B filing (${CA_SIGNOFF_NOTICE}).`,
      needsCaSignoff: true,
    });
  }

  draft.figureEvidence.push(
    buildBundleFigureEvidence({
      figureKey: "gst_ims_accepted_itc",
      displayLabel: `GST IMS Accepted Eligible ITC (${CA_SIGNOFF_NOTICE})`,
      totalMoney: acceptedItc,
      fileName: ctx.fileName,
      fileSha256: ctx.fileSha256,
      format: "GST_IMS_JSON",
      importedAtIst: ctx.importedAtIst,
      ruleId: "RULE_GST_IMS_ELIGIBLE",
      ruleName: "Post-April 2026 GST IMS Action & Outside-Scope Filter",
      statutorySource: STATUTORY_CITATIONS.GST_IMS_SCOPE,
      formula: "sum(imsAction in [ACCEPT, NO_ACTION] and inScope ? totalTax : 0)",
      calculationTrace: `Accepted=${formatMoneyMinorDisplay(acceptedItc)}, Excluded(Rejected/Pending/OutsideScope)=${formatMoneyMinorDisplay(excludedOutsideOrRejected)}`,
    })
  );
}

function parseGstr1(
  root: Record<string, unknown>,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const gstin = strField(root, "gstin");
  const fp = strField(root, "fp") || "UNKNOWN";
  const b2bList = Array.isArray(root.b2b) ? root.b2b : [];

  let totalTaxOutward = zeroMoneyMinor("INR");
  b2bList.forEach((cust, cIdx) => {
    if (!isJsonRecord(cust)) return;
    const ctin = strField(cust, "ctin");
    const invs = Array.isArray(cust.inv) ? cust.inv : [];
    invs.forEach((inv, iIdx) => {
      if (!isJsonRecord(inv)) return;
      const inum = strField(inv, "inum") || `GSTR1-${cIdx + 1}-${iIdx + 1}`;
      const invDate = normalizeDateToIstIso(strField(inv, "dt")) ?? undefined;
      const itms = Array.isArray(inv.itms) ? inv.itms : [];
      let txval = zeroMoneyMinor("INR");
      let cgst = zeroMoneyMinor("INR");
      let sgst = zeroMoneyMinor("INR");
      let igst = zeroMoneyMinor("INR");
      let cess = zeroMoneyMinor("INR");

      if (itms.length > 0) {
        for (const it of itms) {
          if (!isJsonRecord(it)) continue;
          const det = isJsonRecord(it.itm_det) ? it.itm_det : it;
          txval = addMoneyMinor(txval, parseJsonScalarMoney(det.txval, "INR"));
          cgst = addMoneyMinor(cgst, parseJsonScalarMoney(det.camt ?? det.cgst, "INR"));
          sgst = addMoneyMinor(sgst, parseJsonScalarMoney(det.samt ?? det.sgst, "INR"));
          igst = addMoneyMinor(igst, parseJsonScalarMoney(det.iamt ?? det.igst, "INR"));
          cess = addMoneyMinor(cess, parseJsonScalarMoney(det.csamt ?? det.cess, "INR"));
        }
      } else {
        txval = parseJsonScalarMoney(inv.txval, "INR");
        cgst = parseJsonScalarMoney(inv.cgst, "INR");
        sgst = parseJsonScalarMoney(inv.sgst, "INR");
        igst = parseJsonScalarMoney(inv.igst, "INR");
        cess = parseJsonScalarMoney(inv.cess, "INR");
      }

      const taxSum = addMoneyMinor(addMoneyMinor(cgst, sgst), addMoneyMinor(igst, cess));
      totalTaxOutward = addMoneyMinor(totalTaxOutward, taxSum);

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["gstr1", fp, ctin, inum, taxSum.amountMinor],
        sourceSystem: "GSTN_PORTAL",
        sourceFormat: "GSTR_1_JSON",
        sourceRecordId: inum,
        lineOrNodeRef: `b2b[${cIdx}].inv[${iIdx}]`,
        importedAtIst: ctx.importedAtIst,
        needsCaSignoff: true,
      });

      draft.taxRecords.push({
        id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
        regime: "GST",
        formType: "GSTR-1",
        taxPeriod: fp,
        taxYearOrFy: invDate ? getTaxYearLabelFromDate(invDate) : "CURRENT_PERIOD",
        ...(gstin ? { supplierGstin: gstin } : {}),
        ...(ctin ? { recipientGstin: ctin } : {}),
        invoiceOrChallanNo: inum,
        ...(invDate ? { docDateIst: invDate } : {}),
        taxableValue: txval,
        cgst,
        sgst,
        igst,
        cess,
        totalTax: taxSum,
        itcEligibility: "OUTSIDE_IMS_SCOPE",
        rcmApplicable: false,
        statutoryCitations: ["CGST Act s. 37 Outward Supply Return"],
        recomputeRequired: false,
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        provenance: prov,
      });
    });
  });

  if (draft.taxRecords.length > 0) {
    draft.figureEvidence.push(
      buildBundleFigureEvidence({
        figureKey: "gstr1_outward_tax",
        displayLabel: `GSTR-1 Outward Tax Liability (${CA_SIGNOFF_NOTICE})`,
        totalMoney: totalTaxOutward,
        fileName: ctx.fileName,
        fileSha256: ctx.fileSha256,
        format: "GSTR_1_JSON",
        importedAtIst: ctx.importedAtIst,
        ruleId: "RULE_GSTR1_OUTWARD_SUM",
        ruleName: "GSTR-1 Outward Tax Summary",
        statutorySource: "CGST Act s. 37",
        formula: "sum(cgst + sgst + igst + cess)",
        calculationTrace: `${draft.taxRecords.length} B2B outward invoices totaling ${formatMoneyMinorDisplay(totalTaxOutward)}`,
      })
    );
  }
}

function parseGstr3b(
  root: Record<string, unknown>,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const gstin = strField(root, "gstin");
  const period = strField(root, "ret_period", "fp") || "UNKNOWN";
  const supDetails = isJsonRecord(root.sup_details) ? root.sup_details : null;
  const osupDet = supDetails && isJsonRecord(supDetails.osup_det) ? supDetails.osup_det : null;

  const taxable = osupDet ? parseJsonScalarMoney(osupDet.txval, "INR") : zeroMoneyMinor("INR");
  const igst = osupDet ? parseJsonScalarMoney(osupDet.iamt, "INR") : zeroMoneyMinor("INR");
  const cgst = osupDet ? parseJsonScalarMoney(osupDet.camt, "INR") : zeroMoneyMinor("INR");
  const sgst = osupDet ? parseJsonScalarMoney(osupDet.samt, "INR") : zeroMoneyMinor("INR");
  const cess = osupDet ? parseJsonScalarMoney(osupDet.csamt, "INR") : zeroMoneyMinor("INR");
  const totalTax = addMoneyMinor(addMoneyMinor(cgst, sgst), addMoneyMinor(igst, cess));

  const prov = makeProvenanceEnvelope({
    fileSha256: ctx.fileSha256,
    fingerprintParts: ["gstr3b", period, gstin, totalTax.amountMinor],
    sourceSystem: "GSTN_PORTAL",
    sourceFormat: "GSTR_3B_JSON",
    sourceRecordId: `GSTR3B-${period}`,
    lineOrNodeRef: "sup_details.osup_det",
    importedAtIst: ctx.importedAtIst,
    needsCaSignoff: true,
  });

  draft.taxRecords.push({
    id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
    regime: "GST",
    formType: "GSTR-3B",
    taxPeriod: period,
    taxYearOrFy: "CURRENT_PERIOD",
    ...(gstin ? { supplierGstin: gstin } : {}),
    invoiceOrChallanNo: `GSTR3B-${period}`,
    taxableValue: taxable,
    cgst,
    sgst,
    igst,
    cess,
    totalTax,
    itcEligibility: "NEEDS_REVIEW",
    rcmApplicable: false,
    statutoryCitations: ["CGST Act s. 39 Monthly/Quarterly Summary Return"],
    recomputeRequired: false,
    needsCaSignoff: true,
    caNotice: CA_SIGNOFF_NOTICE,
    provenance: prov,
  });
}
