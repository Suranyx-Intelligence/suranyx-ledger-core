/**
 * @suranyx/ledger-core — Canonical Financial Intermediate Representation (CF-IR)
 *
 * Defines 8 multi-currency BigInt minor-unit entities covering Indian ERPs,
 * India GST/IMS/Income-tax portals, global banking/ERP standards, and payment gateways.
 * Strictly zero raw file retention on disk.
 */

import type { FigureEvidence } from "../internal/evidence.js";
import type { MoneyMinor } from "./moneyMinor.js";

export type DocumentFormat =
  | "SURANYX_BANK_CSV"
  | "GST_TAX_INVOICE"
  | "PDF_TEXT_STATEMENT"
  | "TALLY_PRIME_XML"
  | "TALLY_PRIME_JSON"
  | "ZOHO_BOOKS_CSV"
  | "ZOHO_BOOKS_JSON"
  | "BUSY_CSV"
  | "MARG_CSV"
  | "VYAPAR_CSV"
  | "GSTR_2B_JSON"
  | "GST_IMS_JSON"
  | "GSTR_1_JSON"
  | "GSTR_3B_JSON"
  | "INCOME_TAX_AIS_JSON"
  | "INCOME_TAX_TIS_JSON"
  | "FORM_168_JSON"
  | "FORM_26AS_TEXT"
  | "TDS_CHALLAN_281"
  | "ISO20022_CAMT053_XML"
  | "OFX_SGML"
  | "OFX_V2_XML"
  | "SWIFT_MT940"
  | "QUICKBOOKS_CSV"
  | "QUICKBOOKS_IIF"
  | "XERO_CSV"
  | "OECD_SAFT_XML"
  | "GENERIC_TRIAL_BALANCE_CSV"
  | "RAZORPAY_SETTLEMENT_CSV"
  | "CASHFREE_SETTLEMENT_CSV"
  | "STRIPE_SETTLEMENT_CSV";

export type CanonicalSourceSystem =
  | "TALLY_PRIME"
  | "ZOHO_BOOKS"
  | "BUSY"
  | "MARG"
  | "VYAPAR"
  | "GSTN_PORTAL"
  | "INCOME_TAX_PORTAL"
  | "TRACES_PORTAL"
  | "BANK_EXPORT"
  | "ISO20022"
  | "OFX_QFX"
  | "SWIFT_MT940"
  | "QUICKBOOKS"
  | "XERO"
  | "SAFT"
  | "RAZORPAY"
  | "CASHFREE"
  | "STRIPE"
  | "GENERIC_CSV";

export interface CanonicalEntityProvenance {
  readonly fileSha256: string;
  readonly recordFingerprint: string;
  readonly sourceSystem: CanonicalSourceSystem;
  readonly sourceFormat: DocumentFormat;
  readonly sourceRecordId?: string;
  readonly lineOrNodeRef: string;
  readonly importedAtIst: string;
  readonly statutoryFlags: readonly string[];
  readonly needsCaSignoff: boolean;
  readonly caNotice?: string;
}

export type CanonicalAccountType =
  | "BANK"
  | "CASH"
  | "CREDIT_CARD"
  | "AR"
  | "AP"
  | "REVENUE"
  | "EXPENSE"
  | "GST_INPUT"
  | "GST_OUTPUT"
  | "TDS_PAYABLE"
  | "TDS_RECEIVABLE"
  | "EQUITY"
  | "OTHER";

export interface CanonicalAccount {
  readonly id: string;
  readonly accountCode?: string;
  readonly accountName: string;
  readonly accountType: CanonicalAccountType;
  readonly currency: string;
  readonly maskedAccountNumber?: string;
  readonly ifscOrRouting?: string;
  readonly openingBalance?: MoneyMinor;
  readonly closingBalance?: MoneyMinor;
  readonly provenance: CanonicalEntityProvenance;
}

export type CounterpartyRole =
  | "VENDOR"
  | "CUSTOMER"
  | "GATEWAY"
  | "TAX_AUTHORITY"
  | "BANK"
  | "INTERNAL"
  | "UNKNOWN";

export interface CanonicalCounterparty {
  readonly id: string;
  readonly name: string;
  readonly role: CounterpartyRole;
  readonly gstin?: string;
  readonly gstinValid?: boolean;
  readonly pan?: string;
  readonly countryCode?: string;
  readonly isForeignSupplier?: boolean;
  readonly isBlockedSec17_5Hint?: boolean;
  readonly provenance: CanonicalEntityProvenance;
}

export interface CanonicalFxConversion {
  readonly originalAmount: MoneyMinor;
  readonly convertedAmount: MoneyMinor;
  readonly rateScaled: string;
  readonly rateScaleDecimals: number;
}

export interface CanonicalBankTransaction {
  readonly id: string;
  readonly accountId: string;
  readonly txnDateIst: string;
  readonly valueDateIst?: string;
  readonly direction: "DEBIT" | "CREDIT";
  readonly amount: MoneyMinor;
  readonly runningBalance?: MoneyMinor;
  readonly fxInfo?: CanonicalFxConversion;
  readonly referenceNo?: string;
  readonly utrOrEndToEndId?: string;
  readonly narration: string;
  readonly counterpartyName?: string;
  readonly suspiciousPromptInjection?: boolean;
  readonly isTransferOrReversalHint?: boolean;
  readonly provenance: CanonicalEntityProvenance;
}

export interface CanonicalJournalLine {
  readonly lineIndex: number;
  readonly ledgerName: string;
  readonly side: "DEBIT" | "CREDIT";
  readonly amount: MoneyMinor;
  readonly costCenter?: string;
  readonly taxSectionHint?: string;
}

export interface CanonicalLedgerJournalEntry {
  readonly id: string;
  readonly voucherType: string;
  readonly voucherNumber?: string;
  readonly postingDateIst: string;
  readonly partyName?: string;
  readonly narration?: string;
  readonly lines: readonly CanonicalJournalLine[];
  readonly totalDebits: MoneyMinor;
  readonly totalCredits: MoneyMinor;
  readonly balanced: boolean;
  readonly isCancelled: boolean;
  readonly isOptional: boolean;
  readonly provenance: CanonicalEntityProvenance;
}

export type CommercialDocKind =
  | "SALES_INVOICE"
  | "PURCHASE_BILL"
  | "CREDIT_NOTE"
  | "DEBIT_NOTE";

export interface CanonicalCommercialDocument {
  readonly id: string;
  readonly docKind: CommercialDocKind;
  readonly docNumber: string;
  readonly docDateIst: string;
  readonly dueDateIst?: string;
  readonly counterpartyName?: string;
  readonly sellerGstin?: string;
  readonly buyerGstin?: string;
  readonly irn?: string;
  readonly hsnSacCodes?: readonly string[];
  readonly taxableAmount: MoneyMinor;
  readonly taxAmount: MoneyMinor;
  readonly totalAmount: MoneyMinor;
  readonly tdsExpected?: MoneyMinor;
  readonly paidStatus?: "PAID" | "UNPAID" | "OVERDUE" | "PARTIAL";
  readonly provenance: CanonicalEntityProvenance;
}

export type TaxRecordRegime = "GST" | "INCOME_TAX" | "TDS";

export type ItcEligibilityStatus =
  | "ELIGIBLE"
  | "INELIGIBLE"
  | "SEC_17_5_BLOCKED"
  | "OUTSIDE_IMS_SCOPE"
  | "NEEDS_REVIEW";

export type ImsActionStatus = "ACCEPT" | "REJECT" | "PENDING" | "NO_ACTION";

export interface CanonicalTaxRecord {
  readonly id: string;
  readonly regime: TaxRecordRegime;
  readonly formType: string;
  readonly taxPeriod: string;
  readonly taxYearOrFy: string;
  readonly supplierGstin?: string;
  readonly recipientGstin?: string;
  readonly deductorTan?: string;
  readonly invoiceOrChallanNo?: string;
  readonly docDateIst?: string;
  readonly taxableValue: MoneyMinor;
  readonly cgst: MoneyMinor;
  readonly sgst: MoneyMinor;
  readonly igst: MoneyMinor;
  readonly cess: MoneyMinor;
  readonly totalTax: MoneyMinor;
  readonly tdsAmount?: MoneyMinor;
  readonly itcEligibility: ItcEligibilityStatus;
  readonly imsAction?: ImsActionStatus;
  readonly rcmApplicable: boolean;
  readonly rcmScopeReason?: string;
  readonly statutoryCitations: readonly string[];
  readonly recomputeRequired: boolean;
  readonly needsCaSignoff: true;
  readonly caNotice: string;
  readonly provenance: CanonicalEntityProvenance;
}

export interface CanonicalPaymentSettlement {
  readonly id: string;
  readonly gateway: "RAZORPAY" | "CASHFREE" | "STRIPE";
  readonly settlementId: string;
  readonly paymentOrChargeId?: string;
  readonly settledDateIst: string;
  readonly grossAmount: MoneyMinor;
  readonly gatewayFee: MoneyMinor;
  readonly taxOnFee: MoneyMinor;
  readonly netSettlement: MoneyMinor;
  readonly conservesGrossMinusFeeMinusTax: boolean;
  readonly gstItcOnFeeClaimable: boolean;
  readonly feeGstNote?: string;
  readonly settlementCurrency: string;
  readonly presentmentAmount?: MoneyMinor;
  readonly provenance: CanonicalEntityProvenance;
}

export type ReconciliationEdgeKind =
  | "BANK_TO_GATEWAY_PAYOUT"
  | "GSTR2B_TO_IMS"
  | "INVOICE_TO_BANK_NET_TDS"
  | "CHALLAN_281_TO_168"
  | "INTER_ACCOUNT_TRANSFER";

export interface CanonicalReconciliationEdge {
  readonly id: string;
  readonly edgeKind: ReconciliationEdgeKind;
  readonly leftRefId: string;
  readonly rightRefId: string;
  readonly expectedMinor?: MoneyMinor;
  readonly actualMinor?: MoneyMinor;
  readonly varianceMinor?: MoneyMinor;
  readonly status: "MATCHED_EXACT" | "MATCHED_NET_OF_TDS" | "CANDIDATE" | "DISCREPANCY";
  readonly provenance: CanonicalEntityProvenance;
}

export interface ConservationCheckResult {
  readonly checkId: string;
  readonly label: string;
  readonly currency: string;
  readonly passed: boolean;
  readonly expectedMinor: bigint;
  readonly actualMinor: bigint;
  readonly driftMinor: bigint;
  readonly details: string;
}

export interface VerificationDiagnostic {
  readonly code: string;
  readonly severity: "INFO" | "WARNING" | "ERROR";
  readonly message: string;
  readonly lineOrNodeRef?: string;
  readonly needsCaSignoff?: boolean;
}

export interface CanonicalIngestionBundle {
  readonly bundleVersion: "2.0";
  readonly bundleId: string;
  readonly zeroRawRetention: true;
  readonly fileName: string;
  readonly byteLength: number;
  readonly fileSha256: string;
  readonly detectedFormat: DocumentFormat;
  readonly sourceSystem: CanonicalSourceSystem;
  readonly confidence: number;
  readonly accounts: readonly CanonicalAccount[];
  readonly counterparties: readonly CanonicalCounterparty[];
  readonly bankTransactions: readonly CanonicalBankTransaction[];
  readonly journalEntries: readonly CanonicalLedgerJournalEntry[];
  readonly commercialDocuments: readonly CanonicalCommercialDocument[];
  readonly taxRecords: readonly CanonicalTaxRecord[];
  readonly paymentSettlements: readonly CanonicalPaymentSettlement[];
  readonly reconciliationEdges: readonly CanonicalReconciliationEdge[];
  readonly conservationChecks: readonly ConservationCheckResult[];
  readonly conservationPassed: boolean;
  readonly diagnostics: readonly VerificationDiagnostic[];
  readonly figureEvidence: readonly FigureEvidence[];
  readonly needsCaSignoff: boolean;
  readonly caNotice?: string;
}

export interface DetectedDocumentProfile {
  readonly format: DocumentFormat;
  readonly sourceSystem: CanonicalSourceSystem;
  readonly confidence: number;
  readonly matchedSignals: readonly string[];
  readonly encoding: "utf-8" | "utf-16le" | "utf-16be" | "binary";
  readonly bomStripped: boolean;
  readonly sanitizedFileName: string;
  readonly byteLength: number;
  readonly fileSha256: string;
}

export interface AdapterParseContext {
  readonly fileName: string;
  readonly fileSha256: string;
  readonly byteLength: number;
  readonly importedAtIst: string;
  readonly profile: DetectedDocumentProfile;
  readonly buyerGstin?: string;
  readonly defaultCurrency?: string;
}

export interface DocumentAdapter {
  readonly id: string;
  readonly supportedFormats: readonly DocumentFormat[];
  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle;
}
