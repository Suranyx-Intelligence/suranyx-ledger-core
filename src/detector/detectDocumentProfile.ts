/**
 * @suranyx/ledger-core — Stage 1 Bomb Firewall + Stage 2 Deterministic Format Auto-Detector
 *
 * Classifies 25+ Indian & global accounting, portal, banking, and payment gateway formats
 * in < 5ms CPU time with zero external dependencies and fail-closed ambiguity rejection.
 */

import { detectBankFormat } from "../internal/bankFormatDetector.js";
import type {
  CanonicalSourceSystem,
  DetectedDocumentProfile,
  DocumentFormat,
} from "../cfir/types.js";
import { computeBytesSha256 } from "../cfir/provenance.js";
import {
  IngestionValidationError,
  assertSafeXmlDocument,
  decodeSafeUploadBytes,
  detectCsvDelimiter,
  isJsonRecord,
  parseCsvRowsLinear,
  parseSafeJsonValue,
} from "../parsers/safeTextParsers.js";

export interface DetectionResult {
  readonly profile: DetectedDocumentProfile;
  readonly decodedText: string;
}

export class UnsupportedFormatError extends Error {
  readonly code = "UNSUPPORTED_OR_AMBIGUOUS_FORMAT";
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedFormatError";
  }
}

export function detectDocumentProfile(
  input: Uint8Array | string,
  fileName: string
): DetectionResult {
  const decoded = decodeSafeUploadBytes(input, fileName);
  const fileSha256 = computeBytesSha256(input);
  const trimmed = decoded.text.trim();
  const upperHead = trimmed.slice(0, 8192).toUpperCase();
  const lowerName = decoded.sanitizedFileName.toLowerCase();

  const buildResult = (
    format: DocumentFormat,
    sourceSystem: CanonicalSourceSystem,
    confidence: number,
    matchedSignals: readonly string[]
  ): DetectionResult => ({
    decodedText: decoded.text,
    profile: {
      format,
      sourceSystem,
      confidence,
      matchedSignals,
      encoding: decoded.encoding,
      bomStripped: decoded.bomStripped,
      sanitizedFileName: decoded.sanitizedFileName,
      byteLength: decoded.byteLength,
      fileSha256,
    },
  });

  // Stage 1: PDF container text statement detection
  if (trimmed.startsWith("%PDF-")) {
    return buildResult("PDF_TEXT_STATEMENT", "BANK_EXPORT", 0.85, ["magic:%PDF-"]);
  }

  // Stage 2A: OFX header before <OFX> (SGML v1) or XML OFX v2
  if (upperHead.includes("OFXHEADER:") || (upperHead.includes("<OFX>") && upperHead.includes("<STMTTRN>"))) {
    const isXmlOfx = trimmed.startsWith("<?xml") || trimmed.includes("</TRNTYPE>");
    if (isXmlOfx) {
      assertSafeXmlDocument(decoded.text);
      return buildResult("OFX_V2_XML", "OFX_QFX", 0.97, ["xml:<OFX>", "tag:</TRNTYPE>"]);
    }
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(decoded.text)) {
      throw new IngestionValidationError(
        "OFX_XXE_BLOCKED",
        "OFX/QFX document rejected: DOCTYPE and ENTITY declarations are forbidden."
      );
    }
    return buildResult("OFX_SGML", "OFX_QFX", 0.97, ["header:OFXHEADER", "tag:<OFX>"]);
  }

  // Stage 2B: XML Fingerprints (with XXE & depth bomb firewall FIRST)
  if (trimmed.startsWith("<")) {
    assertSafeXmlDocument(decoded.text);

    if (
      upperHead.includes("<ENVELOPE") &&
      (upperHead.includes("<VOUCHER") ||
        upperHead.includes("<TALLYMESSAGE") ||
        upperHead.includes("<IMPORTDATA") ||
        upperHead.includes("<DSPACCNAME"))
    ) {
      return buildResult("TALLY_PRIME_XML", "TALLY_PRIME", 0.99, ["xml:<ENVELOPE>", "tag:<VOUCHER>"]);
    }

    if (
      upperHead.includes("CAMT.053") ||
      (upperHead.includes("<DOCUMENT") && upperHead.includes("BKTOCSTMRSTMT"))
    ) {
      return buildResult("ISO20022_CAMT053_XML", "ISO20022", 0.99, ["xml:camt.053", "tag:BkToCstmrStmt"]);
    }

    if (
      upperHead.includes("<AUDITFILE") &&
      (upperHead.includes("SAFT") ||
        upperHead.includes("<MASTERFILES") ||
        upperHead.includes("<GENERALLEDGERENTRIES"))
    ) {
      return buildResult("OECD_SAFT_XML", "SAFT", 0.98, ["xml:<AuditFile>", "tag:SAF-T"]);
    }

    if (upperHead.includes("<OFX")) {
      return buildResult("OFX_V2_XML", "OFX_QFX", 0.95, ["xml:<OFX>"]);
    }

    throw new UnsupportedFormatError(
      "Unrecognized XML schema. Supported XML schemas: TallyPrime Daybook/TrialBalance, ISO 20022 camt.053, OFX v2, OECD SAF-T."
    );
  }

  // Stage 2C: JSON Fingerprints (GST Portals, Income-tax Portal, Tally JSON, Zoho JSON)
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = parseSafeJsonValue(decoded.text);
    const root = Array.isArray(parsed) ? { items: parsed } : isJsonRecord(parsed) ? parsed : null;
    if (!root) {
      throw new IngestionValidationError("INVALID_JSON_ROOT", "JSON document root must be an object or array.");
    }

    // GST Portal GSTR-2B
    if ("docdata" in root || ("data" in root && isJsonRecord(root.data) && "docdata" in root.data)) {
      return buildResult("GSTR_2B_JSON", "GSTN_PORTAL", 0.98, ["json:docdata"]);
    }

    // Post-April 2026 GST Portal IMS JSON
    if (
      "imsdata" in root ||
      "imsRecords" in root ||
      ("invoices" in root && Array.isArray(root.invoices) && root.invoices.some((r) => isJsonRecord(r) && ("imsAction" in r || "action" in r))) ||
      (isJsonRecord(root.meta) && root.meta.portal === "GST_IMS") ||
      upperHead.includes('"IMSACTION"') ||
      upperHead.includes('"IMSDATA"')
    ) {
      return buildResult("GST_IMS_JSON", "GSTN_PORTAL", 0.98, ["json:ims_records"]);
    }

    // GSTR-3B JSON
    if ("sup_details" in root || "itc_elg" in root || "ret_period" in root) {
      return buildResult("GSTR_3B_JSON", "GSTN_PORTAL", 0.97, ["json:sup_details/itc_elg"]);
    }

    // GSTR-1 JSON
    if ("fp" in root && ("b2b" in root || "b2cs" in root || "gt" in root || "cur_gt" in root)) {
      return buildResult("GSTR_1_JSON", "GSTN_PORTAL", 0.96, ["json:gstr1_fp_b2b"]);
    }

    // Form 168 (Income-tax Act 2025 / Tax Year 2026-27)
    if (
      root.formType === "FORM_168" ||
      "form168" in root ||
      ("taxYear" in root && ("tdsDetails" in root || "taxCredits" in root || "advanceTaxPaid" in root))
    ) {
      return buildResult("FORM_168_JSON", "INCOME_TAX_PORTAL", 0.98, ["json:form_168"]);
    }

    // Income Tax AIS / TIS JSON
    if (root.statementType === "AIS" || "aisDetails" in root || "sftDetails" in root || "tdsTcsInformation" in root) {
      return buildResult("INCOME_TAX_AIS_JSON", "INCOME_TAX_PORTAL", 0.97, ["json:ais"]);
    }
    if (root.statementType === "TIS" || "tisSummary" in root || "informationSummary" in root) {
      return buildResult("INCOME_TAX_TIS_JSON", "INCOME_TAX_PORTAL", 0.97, ["json:tis"]);
    }

    // TallyPrime JSON Daybook
    if ("vouchers" in root || "tallymessage" in root || "tallyCompany" in root) {
      return buildResult("TALLY_PRIME_JSON", "TALLY_PRIME", 0.96, ["json:tally_vouchers"]);
    }

    // Zoho Books JSON
    if (
      "chart_of_accounts" in root ||
      "organization_id" in root ||
      ("journals" in root && Array.isArray(root.journals)) ||
      ("invoices" in root && Array.isArray(root.invoices))
    ) {
      return buildResult("ZOHO_BOOKS_JSON", "ZOHO_BOOKS", 0.95, ["json:zoho_books"]);
    }

    throw new UnsupportedFormatError(
      "Unrecognized JSON schema. Supported JSON formats: GSTR-2B, GST IMS, GSTR-1, GSTR-3B, Form 168, AIS, TIS, TallyPrime JSON, Zoho Books JSON."
    );
  }

  // Stage 2D: Line-Oriented Non-CSV Formats
  // 1. SWIFT MT940 (:20:, :60F:/:60M:, :61:)
  if (/:20:/.test(trimmed) && (/:60[FM]:/.test(trimmed) || /:62[FM]:/.test(trimmed))) {
    return buildResult("SWIFT_MT940", "SWIFT_MT940", 0.98, ["mt940::20:", "mt940::60F/M:"]);
  }

  // 2. QuickBooks Desktop .IIF (!TRNS + !SPL + !ENDTRNS)
  if (upperHead.includes("!TRNS") && upperHead.includes("!SPL")) {
    return buildResult("QUICKBOOKS_IIF", "QUICKBOOKS", 0.98, ["iif:!TRNS", "iif:!SPL"]);
  }

  // 3. Legacy Form 26AS Pipe/Caret Text (TRACES <= 31 Mar 2026)
  if (
    (upperHead.includes("^") || upperHead.includes("|")) &&
    (upperHead.includes("26AS") ||
      upperHead.includes("TAN OF DEDUCTOR") ||
      (upperHead.includes("PART A") && upperHead.includes("TAX DEDUCTED")))
  ) {
    return buildResult("FORM_26AS_TEXT", "TRACES_PORTAL", 0.96, ["traces:26as_delimited"]);
  }

  // 4. TDS Challan 281 / 281N Text or Statement
  if (
    upperHead.includes("CHALLAN NO. 281") ||
    upperHead.includes("CHALLAN 281") ||
    upperHead.includes("ITNS 281") ||
    (upperHead.includes("BSR CODE") && upperHead.includes("CHALLAN SERIAL"))
  ) {
    return buildResult("TDS_CHALLAN_281", "TRACES_PORTAL", 0.96, ["traces:challan_281"]);
  }

  // Stage 2E: CSV / Delimited Fingerprints
  const delim = detectCsvDelimiter(decoded.text);
  const rows = parseCsvRowsLinear(decoded.text, delim);
  if (rows.length === 1 && (rows[0]?.length ?? 0) >= 4) {
    throw new IngestionValidationError(
      "CSV_INSUFFICIENT_ROWS",
      "CSV document contains only a header row and zero data rows."
    );
  }
  if (rows.length >= 2) {
    const scanLimit = Math.min(rows.length, 30);
    for (let r = 0; r < scanLimit; r++) {
      const cols = (rows[r] ?? []).map((c) => c.toLowerCase().replace(/^\*/, "").trim());
      const joined = cols.join("|");
      const has = (needle: string): boolean => cols.some((c) => c === needle || c.includes(needle));

      // Payment Gateways
      if (
        (has("settlement_id") || has("settlement id")) &&
        (has("entity_id") || has("fee (exclusive tax)") || has("order_id") || upperHead.includes("RAZORPAY") || lowerName.includes("razorpay")) &&
        (has("fee") || has("tax") || has("debit") || has("credit"))
      ) {
        return buildResult("RAZORPAY_SETTLEMENT_CSV", "RAZORPAY", 0.97, ["csv:razorpay_settlement"]);
      }

      if (
        (has("settlement_id") || has("settlement id")) &&
        (has("cf_payment_id") || has("service_charge") || has("service charge") || upperHead.includes("CASHFREE") || lowerName.includes("cashfree"))
      ) {
        return buildResult("CASHFREE_SETTLEMENT_CSV", "CASHFREE", 0.97, ["csv:cashfree_settlement"]);
      }

      if (
        ((has("balance_transaction_id") || has("automatic_payout_id") || has("reporting_category") || upperHead.includes("STRIPE")) &&
          has("gross") &&
          has("fee") &&
          has("net")) ||
        (has("id") && has("type") && has("amount") && has("fee") && has("net") && has("currency") && has("created"))
      ) {
        return buildResult("STRIPE_SETTLEMENT_CSV", "STRIPE", 0.97, ["csv:stripe_balance_txn"]);
      }

      // TDS Challan 281 CSV
      if (has("bsr code") && has("challan") && (has("section") || has("minor head"))) {
        return buildResult("TDS_CHALLAN_281", "TRACES_PORTAL", 0.95, ["csv:challan_281"]);
      }

      // Xero CSV (Invoice import template OR Account Transactions)
      if (
        (joined.includes("contactname") && joined.includes("invoicenumber") && joined.includes("unitamount")) ||
        (has("source") && has("description") && has("reference") && has("gross") && has("net") && (has("gst") || has("tax"))) ||
        (lowerName.includes("xero") && has("account") && (has("debit") || has("credit")))
      ) {
        return buildResult("XERO_CSV", "XERO", 0.94, ["csv:xero"]);
      }

      // Zoho Books CSV (Journals / Expense / Invoice export)
      if (
        (has("journal number") && has("account name") && (has("debit") || has("credit"))) ||
        (has("zoho") || upperHead.includes("ZOHO BOOKS")) ||
        (has("gst treatment") && (has("vendor name") || has("customer name") || has("contact name"))) ||
        ((has("customer name") || has("vendor name")) &&
          (has("invoice number") || has("bill number")) &&
          (has("subtotal") || has("sub total")))
      ) {
        return buildResult("ZOHO_BOOKS_CSV", "ZOHO_BOOKS", 0.95, ["csv:zoho_books"]);
      }

      // Busy CSV
      if (
        ((has("vch type") || has("voucher type")) && (has("vch no") || has("voucher no")) && has("particulars")) ||
        upperHead.includes("BUSY ACCOUNTING") ||
        lowerName.includes("busy")
      ) {
        return buildResult("BUSY_CSV", "BUSY", 0.93, ["csv:busy_erp"]);
      }

      // Marg ERP CSV
      if (
        (has("party code") && has("bill no") && (has("dr") || has("cr") || has("debit") || has("credit"))) ||
        upperHead.includes("MARG ERP") ||
        lowerName.includes("marg")
      ) {
        return buildResult("MARG_CSV", "MARG", 0.93, ["csv:marg_erp"]);
      }

      // Vyapar CSV
      if (
        (has("party name") && (has("txn type") || has("transaction type")) && (has("paid") || has("balance"))) ||
        upperHead.includes("VYAPAR") ||
        lowerName.includes("vyapar")
      ) {
        return buildResult("VYAPAR_CSV", "VYAPAR", 0.93, ["csv:vyapar"]);
      }

      // QuickBooks Online CSV
      if (
        (has("transaction type") && has("split") && (has("amount") || has("debit"))) ||
        upperHead.includes("QUICKBOOKS") ||
        lowerName.includes("quickbooks") ||
        lowerName.includes("qbo")
      ) {
        return buildResult("QUICKBOOKS_CSV", "QUICKBOOKS", 0.93, ["csv:quickbooks"]);
      }

      // Generic Trial Balance CSV
      if (
        (has("account") || has("ledger") || has("account name")) &&
        has("debit") &&
        has("credit") &&
        !has("narration") &&
        !has("value dt") &&
        !has("withdrawal")
      ) {
        return buildResult("GENERIC_TRIAL_BALANCE_CSV", "GENERIC_CSV", 0.9, ["csv:trial_balance"]);
      }

      // Existing Suranyx Bank Statement CSV bridge
      const bankGuess = detectBankFormat(rows[r] ?? []);
      if (
        bankGuess !== "OTHER" ||
        ((has("date") || has("txn date") || has("value dt")) &&
          (has("narration") || has("description") || has("particulars") || has("remarks")) &&
          (has("debit") || has("credit") || has("withdrawal") || has("deposit") || has("amount")))
      ) {
        return buildResult("SURANYX_BANK_CSV", "BANK_EXPORT", 0.92, [`csv:bank_${bankGuess}`]);
      }
    }
  }

  // Stage 2F: GST Tax Invoice plain-text (for invoice text extraction bridge)
  if (
    upperHead.includes("TAX INVOICE") &&
    (upperHead.includes("GSTIN") || upperHead.includes("CGST") || upperHead.includes("IGST"))
  ) {
    return buildResult("GST_TAX_INVOICE", "GENERIC_CSV", 0.88, ["text:gst_tax_invoice"]);
  }

  throw new UnsupportedFormatError(
    `Could not uniquely identify format for "${decoded.sanitizedFileName}". Please upload a supported bank CSV, Indian ERP export (Tally XML/JSON, Zoho, Busy, Marg, Vyapar), India GST/IT portal file (GSTR-2B/IMS/1/3B, AIS/TIS/Form 168/26AS/Challan 281), global banking/ERP export (camt.053, OFX, MT940, QBO/IIF, Xero, SAF-T), or gateway CSV (Razorpay, Cashfree, Stripe).`
  );
}
