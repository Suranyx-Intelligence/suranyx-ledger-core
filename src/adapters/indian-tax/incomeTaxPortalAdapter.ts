/**
 * @suranyx/ledger-core — India Income Tax & TRACES Portal Adapter
 *
 * Covers user-downloaded files only (zero scraping):
 *   - Form 168 JSON (Income-tax Act, 2025 Sec 393 / Rule 218 — Tax Year 2026-27+)
 *   - Legacy Form 26AS Pipe/Caret Text (Income-tax Act, 1961 <= 31 Mar 2026)
 *   - AIS & TIS JSON
 *   - TDS Challan 281 / 281N Deposit Receipts
 */

import {
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  parseJsonScalarMoney,
  parseOptionalMoney,
  registerCounterparty,
} from "../../cfir/bundleBuilder.js";
import {
  addMoneyMinor,
  formatMoneyMinorDisplay,
  zeroMoneyMinor,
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
} from "../../cfir/types.js";
import {
  IngestionValidationError,
  buildHeaderIndex,
  isJsonRecord,
  locateCsvHeaderAndRows,
  parseSafeJsonValue,
  pickRowCell,
} from "../../parsers/safeTextParsers.js";

function strField(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

export const incomeTaxPortalAdapter: DocumentAdapter = {
  id: "income-tax-portal-adapter",
  supportedFormats: [
    "FORM_168_JSON",
    "INCOME_TAX_AIS_JSON",
    "INCOME_TAX_TIS_JSON",
    "FORM_26AS_TEXT",
    "TDS_CHALLAN_281",
  ],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();

    switch (ctx.profile.format) {
      case "FORM_168_JSON":
        parseForm168Json(decodedText, ctx, draft);
        return finalizeIngestionBundle(ctx, "INCOME_TAX_PORTAL", draft);
      case "INCOME_TAX_AIS_JSON":
        parseAisOrTisJson(decodedText, ctx, draft, "AIS");
        return finalizeIngestionBundle(ctx, "INCOME_TAX_PORTAL", draft);
      case "INCOME_TAX_TIS_JSON":
        parseAisOrTisJson(decodedText, ctx, draft, "TIS");
        return finalizeIngestionBundle(ctx, "INCOME_TAX_PORTAL", draft);
      case "FORM_26AS_TEXT":
        parseLegacyForm26AsText(decodedText, ctx, draft);
        return finalizeIngestionBundle(ctx, "TRACES_PORTAL", draft);
      case "TDS_CHALLAN_281":
        parseChallan281(decodedText, ctx, draft);
        return finalizeIngestionBundle(ctx, "TRACES_PORTAL", draft);
      default:
        throw new IngestionValidationError(
          "UNSUPPORTED_INCOME_TAX_FORMAT",
          `Unsupported format: ${ctx.profile.format}`
        );
    }
  },
};

function parseForm168Json(
  text: string,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const parsed = parseSafeJsonValue(text);
  if (!isJsonRecord(parsed)) {
    throw new IngestionValidationError("FORM168_INVALID", "Form 168 JSON must be an object.");
  }

  const root = isJsonRecord(parsed.form168) ? parsed.form168 : parsed;
  const taxYear = strField(root, "taxYear", "tax_year") || getTaxYearLabelFromDate(ctx.importedAtIst);
  const tdsRows = Array.isArray(root.tdsDetails)
    ? root.tdsDetails
    : Array.isArray(root.taxCredits)
      ? root.taxCredits
      : [];
  const advTaxRows = Array.isArray(root.advanceTaxPaid) ? root.advanceTaxPaid : [];

  let totalTds = zeroMoneyMinor("INR");
  tdsRows.forEach((row, idx) => {
    if (!isJsonRecord(row)) return;
    const lineRef = `tdsDetails[${idx}]`;
    const tan = strField(row, "deductorTan", "tan");
    const deductorName = strField(row, "deductorName", "name") || tan || `Deductor ${idx + 1}`;
    const section = strField(row, "section", "sectionCode") || "393";
    const dateIst = normalizeDateToIstIso(strField(row, "date", "txnDate", "creditDate")) ?? undefined;
    const grossPaid = parseJsonScalarMoney(row.amountPaid ?? row.grossAmount, "INR");
    const tds = parseJsonScalarMoney(row.tdsDeposited ?? row.tdsDeducted ?? row.taxAmount, "INR");
    totalTds = addMoneyMinor(totalTds, tds);

    registerCounterparty(draft, ctx, "INCOME_TAX_PORTAL", {
      name: deductorName,
      role: "CUSTOMER",
      ...(tan ? { pan: tan } : {}),
      lineOrNodeRef: lineRef,
    });

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["form168_tds", taxYear, tan, section, dateIst ?? "", tds.amountMinor],
      sourceSystem: "INCOME_TAX_PORTAL",
      sourceFormat: "FORM_168_JSON",
      ...(tan ? { sourceRecordId: `${tan}-${section}` } : {}),
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: ["INCOME_TAX_ACT_2025", "FORM_168", `SEC_${section}`],
      needsCaSignoff: true,
    });

    draft.taxRecords.push({
      id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
      regime: "INCOME_TAX",
      formType: "FORM-168-TDS",
      taxPeriod: taxYear,
      taxYearOrFy: taxYear,
      ...(tan ? { deductorTan: tan } : {}),
      invoiceOrChallanNo: `${section}-${idx + 1}`,
      ...(dateIst ? { docDateIst: dateIst } : {}),
      taxableValue: grossPaid,
      cgst: zeroMoneyMinor("INR"),
      sgst: zeroMoneyMinor("INR"),
      igst: zeroMoneyMinor("INR"),
      cess: zeroMoneyMinor("INR"),
      totalTax: tds,
      tdsAmount: tds,
      itcEligibility: "OUTSIDE_IMS_SCOPE",
      rcmApplicable: false,
      statutoryCitations: [
        STATUTORY_CITATIONS.IT_ACT_2025_FORM_168,
        STATUTORY_CITATIONS.IT_ACT_2025_SEC_393,
      ],
      recomputeRequired: false,
      needsCaSignoff: true,
      caNotice: CA_SIGNOFF_NOTICE,
      provenance: prov,
    });
  });

  let totalAdvTax = zeroMoneyMinor("INR");
  advTaxRows.forEach((row, idx) => {
    if (!isJsonRecord(row)) return;
    const lineRef = `advanceTaxPaid[${idx}]`;
    const challan = strField(row, "challanNo", "challanSerial", "cin") || `ADV-${idx + 1}`;
    const depositDate = normalizeDateToIstIso(strField(row, "depositDate", "date")) ?? undefined;
    const amt = parseJsonScalarMoney(row.amount ?? row.totalTax, "INR");
    totalAdvTax = addMoneyMinor(totalAdvTax, amt);

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["form168_advtax", taxYear, challan, amt.amountMinor],
      sourceSystem: "INCOME_TAX_PORTAL",
      sourceFormat: "FORM_168_JSON",
      sourceRecordId: challan,
      lineOrNodeRef: lineRef,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: ["INCOME_TAX_ACT_2025", "ADVANCE_TAX"],
      needsCaSignoff: true,
    });

    draft.taxRecords.push({
      id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
      regime: "INCOME_TAX",
      formType: "FORM-168-ADVANCE-TAX",
      taxPeriod: taxYear,
      taxYearOrFy: taxYear,
      invoiceOrChallanNo: challan,
      ...(depositDate ? { docDateIst: depositDate } : {}),
      taxableValue: zeroMoneyMinor("INR"),
      cgst: zeroMoneyMinor("INR"),
      sgst: zeroMoneyMinor("INR"),
      igst: zeroMoneyMinor("INR"),
      cess: zeroMoneyMinor("INR"),
      totalTax: amt,
      tdsAmount: amt,
      itcEligibility: "OUTSIDE_IMS_SCOPE",
      rcmApplicable: false,
      statutoryCitations: [STATUTORY_CITATIONS.IT_ACT_2025_ADVANCE_TAX],
      recomputeRequired: false,
      needsCaSignoff: true,
      caNotice: CA_SIGNOFF_NOTICE,
      provenance: prov,
    });
  });

  if (isJsonRecord(root.summary) && root.summary.totalTaxCredited !== undefined) {
    const statedSummary = parseJsonScalarMoney(root.summary.totalTaxCredited, "INR");
    const computedTotal = addMoneyMinor(totalTds, totalAdvTax);
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "FORM168_TOTAL_CREDIT_CONSERVATION",
        label: `Form 168 (${taxYear}) Total Tax Credit Conservation`,
        expected: computedTotal,
        actual: statedSummary,
        details: `Verifies TDS + Advance Tax (${formatMoneyMinorDisplay(computedTotal)}) === Summary (${formatMoneyMinorDisplay(statedSummary)}).`,
      })
    );
  }

  draft.figureEvidence.push(
    buildBundleFigureEvidence({
      figureKey: "form168_tds_credit",
      displayLabel: `Form 168 TDS Credits (${taxYear} — ${CA_SIGNOFF_NOTICE})`,
      totalMoney: totalTds,
      fileName: ctx.fileName,
      fileSha256: ctx.fileSha256,
      format: "FORM_168_JSON",
      importedAtIst: ctx.importedAtIst,
      ruleId: "RULE_IT_ACT_2025_FORM_168",
      ruleName: "Income-tax Act, 2025 Form 168 Tax Credit Extraction",
      statutorySource: STATUTORY_CITATIONS.IT_ACT_2025_FORM_168,
      formula: "sum(tdsDetails.tdsDeposited)",
      calculationTrace: `${tdsRows.length} TDS rows (${formatMoneyMinorDisplay(totalTds)}), ${advTaxRows.length} Advance Tax rows (${formatMoneyMinorDisplay(totalAdvTax)})`,
    })
  );
}

function parseAisOrTisJson(
  text: string,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>,
  kind: "AIS" | "TIS"
): void {
  const parsed = parseSafeJsonValue(text);
  if (!isJsonRecord(parsed)) {
    throw new IngestionValidationError(`${kind}_JSON_INVALID`, `${kind} JSON must be an object.`);
  }
  const fy = strField(parsed, "taxYear", "fy", "financialYear") || getTaxYearLabelFromDate(ctx.importedAtIst);
  const rows =
    (Array.isArray(parsed.aisDetails) ? parsed.aisDetails : null) ??
    (Array.isArray(parsed.sftDetails) ? parsed.sftDetails : null) ??
    (Array.isArray(parsed.tdsTcsInformation) ? parsed.tdsTcsInformation : null) ??
    (Array.isArray(parsed.tisSummary) ? parsed.tisSummary : null) ??
    (Array.isArray(parsed.informationSummary) ? parsed.informationSummary : null) ??
    [];

  let totalTaxVal = zeroMoneyMinor("INR");
  rows.forEach((row, idx) => {
    if (!isJsonRecord(row)) return;
    const category = strField(row, "infoCategory", "category", "description") || kind;
    const sourceName = strField(row, "sourceName", "deductorName", "reportingEntity") || `Source ${idx + 1}`;
    const reportedAmt = parseJsonScalarMoney(row.reportedValue ?? row.derivedValue ?? row.amount, "INR");
    const taxPaid = parseJsonScalarMoney(row.taxAmount ?? row.tdsAmount, "INR");
    totalTaxVal = addMoneyMinor(totalTaxVal, taxPaid.amountMinor > 0n ? taxPaid : reportedAmt);

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: [kind, fy, category, sourceName, reportedAmt.amountMinor],
      sourceSystem: "INCOME_TAX_PORTAL",
      sourceFormat: ctx.profile.format,
      lineOrNodeRef: `${kind}[${idx}]`,
      importedAtIst: ctx.importedAtIst,
      needsCaSignoff: true,
    });

    draft.taxRecords.push({
      id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
      regime: "INCOME_TAX",
      formType: kind,
      taxPeriod: fy,
      taxYearOrFy: fy,
      invoiceOrChallanNo: category,
      taxableValue: reportedAmt,
      cgst: zeroMoneyMinor("INR"),
      sgst: zeroMoneyMinor("INR"),
      igst: zeroMoneyMinor("INR"),
      cess: zeroMoneyMinor("INR"),
      totalTax: taxPaid,
      ...(taxPaid.amountMinor > 0n ? { tdsAmount: taxPaid } : {}),
      itcEligibility: "OUTSIDE_IMS_SCOPE",
      rcmApplicable: false,
      statutoryCitations: [STATUTORY_CITATIONS.IT_ACT_2025_SEC_393],
      recomputeRequired: false,
      needsCaSignoff: true,
      caNotice: CA_SIGNOFF_NOTICE,
      provenance: prov,
    });
  });

  if (draft.taxRecords.length > 0) {
    draft.figureEvidence.push(
      buildBundleFigureEvidence({
        figureKey: `${kind.toLowerCase()}_summary_total`,
        displayLabel: `${kind} Summary (${fy} — ${CA_SIGNOFF_NOTICE})`,
        totalMoney: totalTaxVal,
        fileName: ctx.fileName,
        fileSha256: ctx.fileSha256,
        format: ctx.profile.format,
        importedAtIst: ctx.importedAtIst,
        ruleId: `RULE_INCOME_TAX_${kind}`,
        ruleName: `${kind} Information Extraction`,
        statutorySource: STATUTORY_CITATIONS.IT_ACT_2025_SEC_393,
        formula: "sum(reported_or_tds)",
        calculationTrace: `${draft.taxRecords.length} ${kind} entries extracted`,
      })
    );
  }
}

function parseLegacyForm26AsText(
  text: string,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const sep = text.includes("^") ? "^" : "|";

  let totalDeducted = zeroMoneyMinor("INR");
  let totalDeposited = zeroMoneyMinor("INR");
  let postTransitionRows = 0;

  lines.forEach((line, idx) => {
    const cols = line.split(sep).map((c) => c.trim());
    if (cols.length < 6) return;
    // Detect data row containing valid TAN pattern (4 letters + 5 digits + 1 letter) or Section + Date
    const tanIdx = cols.findIndex((c) => /^[A-Z]{4}\d{5}[A-Z]$/i.test(c));
    if (tanIdx === -1) return;

    const tan = (cols[tanIdx] ?? "").toUpperCase();
    const deductorName = (cols[tanIdx - 1] && cols[tanIdx - 1] !== "" ? cols[tanIdx - 1] : cols[tanIdx + 1]) ?? `Deductor ${idx + 1}`;
    const section = cols.find((c) => /^(?:192|194[A-Z]|195|393)$/i.test(c)) ?? "194J";
    const dateCol = cols.find((c) => normalizeDateToIstIso(c) !== null);
    const txnDateIst = dateCol ? normalizeDateToIstIso(dateCol) ?? undefined : undefined;

    if (txnDateIst && txnDateIst >= "2026-04-01") {
      postTransitionRows += 1;
    }

    // Extract rightmost 3 monetary values: Amount Paid/Credited, Tax Deducted, TDS Deposited
    const numericCols = cols
      .slice(Math.max(tanIdx + 1, 0))
      .filter((c) => /^\d[\d,]*\.\d{2}$/.test(c));
    const amtPaid = parseOptionalMoney(numericCols[0] ?? "0", "INR");
    const taxDeducted = parseOptionalMoney(numericCols[1] ?? "0", "INR");
    const tdsDeposited = parseOptionalMoney(numericCols[2] ?? numericCols[1] ?? "0", "INR");

    totalDeducted = addMoneyMinor(totalDeducted, taxDeducted);
    totalDeposited = addMoneyMinor(totalDeposited, tdsDeposited);

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["form26as", tan, section, txnDateIst ?? idx + 1, tdsDeposited.amountMinor],
      sourceSystem: "TRACES_PORTAL",
      sourceFormat: "FORM_26AS_TEXT",
      sourceRecordId: `${tan}-${section}`,
      lineOrNodeRef: `line:${idx + 1}`,
      importedAtIst: ctx.importedAtIst,
      statutoryFlags: ["LEGACY_FORM_26AS"],
      needsCaSignoff: true,
    });

    draft.taxRecords.push({
      id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
      regime: "TDS",
      formType: "FORM-26AS-LEGACY",
      taxPeriod: txnDateIst ? txnDateIst.slice(0, 7) : "FY 2025-26",
      taxYearOrFy: "FY <= 2025-26 (Legacy <= 31 Mar 2026)",
      deductorTan: tan,
      invoiceOrChallanNo: `${section}-${idx + 1}`,
      ...(txnDateIst ? { docDateIst: txnDateIst } : {}),
      taxableValue: amtPaid,
      cgst: zeroMoneyMinor("INR"),
      sgst: zeroMoneyMinor("INR"),
      igst: zeroMoneyMinor("INR"),
      cess: zeroMoneyMinor("INR"),
      totalTax: tdsDeposited,
      tdsAmount: tdsDeposited,
      itcEligibility: "OUTSIDE_IMS_SCOPE",
      rcmApplicable: false,
      statutoryCitations: [STATUTORY_CITATIONS.IT_ACT_1961_LEGACY_26AS],
      recomputeRequired: false,
      needsCaSignoff: true,
      caNotice: CA_SIGNOFF_NOTICE,
      provenance: prov,
    });
  });

  if (postTransitionRows > 0) {
    draft.diagnostics.push({
      code: "LEGACY_26AS_POST_APRIL_2026_DATE",
      severity: "WARNING",
      message: `${postTransitionRows} row(s) dated >= 2026-04-01 found in legacy Form 26AS text; Form 168 (Income-tax Act 2025 Sec 393 / Rule 218) applies from Tax Year 2026-27 onward.`,
      needsCaSignoff: true,
    });
  }

  if (draft.taxRecords.length > 0) {
    draft.conservationChecks.push(
      buildConservationCheck({
        checkId: "FORM26AS_DEDUCTED_VS_DEPOSITED",
        label: `Form 26AS Tax Deducted === TDS Deposited (${draft.taxRecords.length} entries)`,
        expected: totalDeducted,
        actual: totalDeposited,
        details: `Compares deductor TDS deducted (${formatMoneyMinorDisplay(totalDeducted)}) against deposited credit (${formatMoneyMinorDisplay(totalDeposited)}).`,
      })
    );
  }
}

function parseChallan281(
  text: string,
  ctx: AdapterParseContext,
  draft: ReturnType<typeof createEmptyBundleDraft>
): void {
  const isCsv = text.includes(",") && /bsr\s*code/i.test(text);
  let sumComponents = zeroMoneyMinor("INR");
  let sumStatedTotal = zeroMoneyMinor("INR");

  if (isCsv) {
    const grid = locateCsvHeaderAndRows(text, ["bsr code", "challan", "section", "basic tax", "total"]);
    const hMap = buildHeaderIndex(grid.headers);
    grid.rows.forEach((row, idx) => {
      const bsr = pickRowCell(row, hMap, ["bsr code"]) || "0000000";
      const challanNo = pickRowCell(row, hMap, ["challan serial", "challan no", "challan"]) || `CH-${idx + 1}`;
      const section = pickRowCell(row, hMap, ["section", "section code"]) || "194J";
      const depositDate = normalizeDateToIstIso(pickRowCell(row, hMap, ["deposit date", "date"])) ?? undefined;
      const basicTax = parseOptionalMoney(pickRowCell(row, hMap, ["basic tax", "income tax", "tds"]), "INR");
      const surcharge = parseOptionalMoney(pickRowCell(row, hMap, ["surcharge"]), "INR");
      const cess = parseOptionalMoney(pickRowCell(row, hMap, ["cess", "education cess"]), "INR");
      const interest = parseOptionalMoney(pickRowCell(row, hMap, ["interest"]), "INR");
      const penalty = parseOptionalMoney(pickRowCell(row, hMap, ["penalty", "fee"]), "INR");
      const statedTotal = parseOptionalMoney(pickRowCell(row, hMap, ["total", "total tax", "amount deposited"]), "INR");

      const componentSum = addMoneyMinor(
        addMoneyMinor(basicTax, surcharge),
        addMoneyMinor(cess, addMoneyMinor(interest, penalty))
      );
      sumComponents = addMoneyMinor(sumComponents, componentSum);
      sumStatedTotal = addMoneyMinor(sumStatedTotal, statedTotal.amountMinor > 0n ? statedTotal : componentSum);

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["challan281", bsr, challanNo, depositDate ?? "", componentSum.amountMinor],
        sourceSystem: "TRACES_PORTAL",
        sourceFormat: "TDS_CHALLAN_281",
        sourceRecordId: `${bsr}-${challanNo}`,
        lineOrNodeRef: `row:${idx + 2}`,
        importedAtIst: ctx.importedAtIst,
        statutoryFlags: ["CHALLAN_281", `SEC_${section}`],
        needsCaSignoff: true,
      });

      draft.taxRecords.push({
        id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
        regime: "TDS",
        formType: "CHALLAN-281",
        taxPeriod: depositDate ? depositDate.slice(0, 7) : "CURRENT",
        taxYearOrFy: depositDate ? getTaxYearLabelFromDate(depositDate) : getTaxYearLabelFromDate(ctx.importedAtIst),
        invoiceOrChallanNo: `${bsr}/${challanNo}`,
        ...(depositDate ? { docDateIst: depositDate } : {}),
        taxableValue: zeroMoneyMinor("INR"),
        cgst: zeroMoneyMinor("INR"),
        sgst: zeroMoneyMinor("INR"),
        igst: zeroMoneyMinor("INR"),
        cess,
        totalTax: componentSum,
        tdsAmount: componentSum,
        itcEligibility: "OUTSIDE_IMS_SCOPE",
        rcmApplicable: false,
        statutoryCitations: [STATUTORY_CITATIONS.CHALLAN_281],
        recomputeRequired: false,
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        provenance: prov,
      });
    });
  } else {
    // Structured key-value receipt text for Challan 281
    const extractKv = (labelPattern: RegExp): string => {
      const m = text.match(labelPattern);
      return m && m[1] ? m[1].trim() : "";
    };
    const bsr = extractKv(/BSR\s*Code\s*[:\-]\s*([0-9]{7})/i) || "0000000";
    const challanNo = extractKv(/Challan\s*(?:Serial\s*)?(?:No\.?|Number)\s*[:\-]\s*([A-Z0-9\-]+)/i) || "281-1";
    const dateIst = normalizeDateToIstIso(extractKv(/(?:Date\s*of\s*Deposit|Tender\s*Date)\s*[:\-]\s*([0-9\-\/A-Za-z]+)/i)) ?? undefined;
    const basicTax = parseOptionalMoney(extractKv(/(?:Basic\s*Tax|Income\s*Tax)\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+\.\d{2}|[0-9,]+)/i), "INR");
    const surcharge = parseOptionalMoney(extractKv(/Surcharge\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+\.\d{2}|[0-9,]+)/i), "INR");
    const cess = parseOptionalMoney(extractKv(/(?:Health\s*&\s*Education\s*Cess|Cess)\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+\.\d{2}|[0-9,]+)/i), "INR");
    const interest = parseOptionalMoney(extractKv(/Interest\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+\.\d{2}|[0-9,]+)/i), "INR");
    const statedTotal = parseOptionalMoney(extractKv(/Total(?:\s*Tax)?(?:\s*Deposited)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([0-9,]+\.\d{2}|[0-9,]+)/i), "INR");

    const componentSum = addMoneyMinor(addMoneyMinor(basicTax, surcharge), addMoneyMinor(cess, interest));
    sumComponents = componentSum;
    sumStatedTotal = statedTotal.amountMinor > 0n ? statedTotal : componentSum;

    const prov = makeProvenanceEnvelope({
      fileSha256: ctx.fileSha256,
      fingerprintParts: ["challan281_txt", bsr, challanNo, dateIst ?? "", componentSum.amountMinor],
      sourceSystem: "TRACES_PORTAL",
      sourceFormat: "TDS_CHALLAN_281",
      sourceRecordId: `${bsr}-${challanNo}`,
      lineOrNodeRef: "receipt:1",
      importedAtIst: ctx.importedAtIst,
      needsCaSignoff: true,
    });

    draft.taxRecords.push({
      id: `tax_${prov.recordFingerprint.slice(0, 16)}`,
      regime: "TDS",
      formType: "CHALLAN-281",
      taxPeriod: dateIst ? dateIst.slice(0, 7) : "CURRENT",
      taxYearOrFy: dateIst ? getTaxYearLabelFromDate(dateIst) : getTaxYearLabelFromDate(ctx.importedAtIst),
      invoiceOrChallanNo: `${bsr}/${challanNo}`,
      ...(dateIst ? { docDateIst: dateIst } : {}),
      taxableValue: zeroMoneyMinor("INR"),
      cgst: zeroMoneyMinor("INR"),
      sgst: zeroMoneyMinor("INR"),
      igst: zeroMoneyMinor("INR"),
      cess,
      totalTax: componentSum,
      tdsAmount: componentSum,
      itcEligibility: "OUTSIDE_IMS_SCOPE",
      rcmApplicable: false,
      statutoryCitations: [STATUTORY_CITATIONS.CHALLAN_281],
      recomputeRequired: false,
      needsCaSignoff: true,
      caNotice: CA_SIGNOFF_NOTICE,
      provenance: prov,
    });
  }

  draft.conservationChecks.push(
    buildConservationCheck({
      checkId: "CHALLAN_281_SUM_CONSERVATION",
      label: "Challan 281 Basic + Surcharge + Cess + Interest === Total",
      expected: sumComponents,
      actual: sumStatedTotal,
      details: `Checks Challan 281 tax breakup (${formatMoneyMinorDisplay(sumComponents)}) === Total Deposited (${formatMoneyMinorDisplay(sumStatedTotal)}).`,
    })
  );
}
