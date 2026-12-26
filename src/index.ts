/**
 * @suranyx/ledger-core — Public ESM Entrypoint
 *
 * Zero-dependency pure-BigInt financial ingestion, hostile-file parser guards,
 * O(N) 3-way reconciliation, Excel DDE formula shield, tamper-evident SHA-256
 * audit manifests, and Tax Year 2026–27 (Income-tax Act, 2025) engine.
 *
 * For browser/edge apps wanting zero `node:*` imports, import `@suranyx/ledger-core/tax`.
 */

export const LEDGER_CORE_VERSION = "0.3.0";

export * from "./cfir/moneyMinor.js";
export * from "./cfir/types.js";
export * from "./cfir/provenance.js";
export * from "./cfir/bundleBuilder.js";
export * from "./parsers/safeTextParsers.js";
export * from "./detector/detectDocumentProfile.js";
export * from "./ingestFinancialDocument.js";
export * from "./export/csvFormulaGuard.js";
export * from "./internal/auditManifest.js";
export {
  GSTIN_REGEX,
  calculateGstinCheckDigit,
  verifyGstinChecksum,
  isValidGstinFormat,
  validateIRN,
} from "./internal/gstinChecksum.js";
export {
  toISTCalendarDate,
  getISTDateString,
  parseBankCalendarDate,
} from "./internal/dates.js";
export {
  detectBankFormat,
  type DetectedBankCode,
} from "./internal/bankFormatDetector.js";

export { bankStatementCsvAdapter } from "./adapters/bank/bankStatementCsvAdapter.js";
export { tallyPrimeXmlAdapter } from "./adapters/indian-erp/tallyPrimeXmlAdapter.js";
export { zohoBooksExportAdapter } from "./adapters/indian-erp/zohoBooksExportAdapter.js";
export { indianSmeErpCsvAdapter } from "./adapters/indian-erp/indianSmeErpCsvAdapter.js";
export { gstPortalJsonAdapter } from "./adapters/indian-tax/gstPortalJsonAdapter.js";
export { incomeTaxPortalAdapter } from "./adapters/indian-tax/incomeTaxPortalAdapter.js";
export { iso20022Camt053Adapter } from "./adapters/global/iso20022Camt053Adapter.js";
export { ofxQfxAdapter } from "./adapters/global/ofxQfxAdapter.js";
export { swiftMt940Adapter } from "./adapters/global/swiftMt940Adapter.js";
export { qboXeroSaftAdapter } from "./adapters/global/qboXeroSaftAdapter.js";
export { paymentGatewaySettlementAdapter } from "./adapters/gateways/paymentGatewaySettlementAdapter.js";

// O(N) 3-Way Cross-Source Reconciliation Engine
export * from "./reconciliation/threeWayReconciler.js";

// Browser-Safe Fluent Pure-BigInt Money Value Object
// (CurrencyMismatchError already re-exported from ./cfir/moneyMinor.js — avoids TS2308)
export {
  Money,
  MoneyAllocationError,
  money,
  type MoneyJson,
} from "./money/index.js";

// Browser-Safe Pure-BigInt Double-Entry Ledger Kernel & Hash-Chained Statements
export * from "./ledger/index.js";

// Browser-Safe Pure-BigInt SaaS Metrics & Cash Runway Engine
export * from "./metrics/index.js";

// Browser-Safe Single-File Tamper-Evident Offline HTML Audit Certificates
export * from "./report/index.js";

// Browser-Safe Zero-Dep AI Agent Financial Guardrail SDK (12-Tool Registry)
export * from "./ai/index.js";

// Browser-Safe Universal Zero-Config Financial File Auditor & OFX/QFX Parser
export {
  OfxSecurityError,
  looksLikeOfxDocument,
  parseOfxBrowserSafe,
  auditFinancialFileContent,
  formatAuditReportMarkdown,
  formatAuditReportText,
  type ParsedOfxStatement,
  type ParsedOfxTransaction,
  type ConservationViolation,
  type CurrencyAuditSummary,
  type DdeSecurityThreat,
  type DetectedAuditFormat,
  type DuplicateChargeFinding,
  type FinancialFileAuditReport,
} from "./check/index.js";

// Browser-Safe Deterministic Financial Code Bug Scanner (FIN-001..FIN-010, SARIF 2.1.0)
export {
  FINANCIAL_SCAN_RULES,
  FINANCIAL_SCAN_RULES_BY_ID,
  scanFinancialFiles,
  scanFinancialSource,
  formatScanReportJson,
  formatScanReportMarkdown,
  formatScanReportSarif,
  formatScanReportText,
  autoFixFinancialFiles,
  autoFixFinancialSource,
  formatUnifiedDiff,
  type FinancialScanRule,
  type ScanLanguage,
  type ScanRuleId,
  type ScanSeverity,
  type FinancialCodeFinding,
  type FinancialCodeScanOptions,
  type FinancialCodeScanReport,
  type ScanSourceFileInput,
  type AutoFixAppliedChange,
  type AutoFixBatchResult,
  type AutoFixFileResult,
  type AutoFixOptions,
  type AutoFixSourceInput,
  type SupportedCurrencyCode,
} from "./scan/index.js";

// Browser-Safe Pure-BigInt Global 7-Currency & 4-Jurisdiction Tax Engine
// (CurrencyMismatchError already re-exported from ./cfir/moneyMinor.js — avoids TS2308)
export {
  GLOBAL_CURRENCY_REGISTRY,
  SUPPORTED_GLOBAL_CURRENCIES,
  formatMoneyMinorExact,
  addSameCurrencyMinor,
  convertCurrencyMinorScaled1e6,
  sumLedgerByCurrency,
  type GlobalCurrencyCode,
  type GlobalCurrencyExponent,
  type GlobalCurrencySpec,
  type GlobalMoneyAmount,
  type FormatMoneyExactOptions,
  type LedgerCurrencyEntry,
  type LedgerByCurrencySummary,
} from "./global/currencyRegistry.js";
export * from "./global/globalTaxEngine.js";

// Pure-BigInt Tax Year 2026–27 Engine (explicit non-overlapping re-exports to prevent TS2308 on mulPercentHalfUp)
export * from "./tax/taxCalculatorEngine.js";
export {
  TAX_YEAR_2026_LABEL,
  TAX_STATUTORY_DISCLAIMER,
  PAISE_PER_RUPEE,
  ONE_LAKH_PAISE,
  ONE_CRORE_PAISE,
  BPS_DENOMINATOR,
  NEW_REGIME_SLABS_2026,
  NEW_REGIME_STANDARD_DEDUCTION_PAISE,
  NEW_REGIME_FAMILY_PENSION_CAP_PAISE,
  NEW_REGIME_EMPLOYER_NPS_MAX_BPS,
  NEW_REGIME_REBATE_LIMIT_PAISE,
  NEW_REGIME_REBATE_MAX_PAISE,
  NEW_REGIME_MAX_SURCHARGE_BPS,
  SPECIAL_INCOME_MAX_SURCHARGE_BPS,
  NEW_REGIME_SURCHARGE_BANDS,
  OLD_REGIME_EXEMPT_LIMIT_PAISE,
  getOldRegimeSlabs,
  OLD_REGIME_STANDARD_DEDUCTION_PAISE,
  OLD_REGIME_80C_CAP_PAISE,
  OLD_REGIME_80CCD1B_CAP_PAISE,
  OLD_REGIME_80D_CAP_PAISE,
  OLD_REGIME_24B_CAP_PAISE,
  OLD_REGIME_EMPLOYER_NPS_MAX_BPS,
  OLD_REGIME_REBATE_LIMIT_PAISE,
  OLD_REGIME_REBATE_MAX_PAISE,
  OLD_REGIME_SURCHARGE_BANDS,
  HEALTH_EDUCATION_CESS_BPS,
  STCG_LISTED_EQUITY_RATE_BPS,
  LTCG_LISTED_EQUITY_RATE_BPS,
  LTCG_LISTED_EQUITY_EXEMPTION_PAISE,
  LTCG_OTHER_RATE_BPS,
  SEC58_BUSINESS_DIGITAL_RATE_BPS,
  SEC58_BUSINESS_CASH_RATE_BPS,
  SEC58_BUSINESS_BASE_CAP_PAISE,
  SEC58_BUSINESS_ENHANCED_CAP_PAISE,
  SEC58_PROFESSION_RATE_BPS,
  SEC58_PROFESSION_BASE_CAP_PAISE,
  SEC58_PROFESSION_ENHANCED_CAP_PAISE,
  SEC58_ENHANCED_CASH_LIMIT_PERCENT,
  CORP_SEC200_RATE_BPS,
  CORP_SEC201_RATE_BPS,
  CORP_CONCESSIONAL_SURCHARGE_BPS,
  CORP_SEC200_MAT_CREDIT_CAP_BPS,
  CORP_NORMAL_LOW_TURNOVER_RATE_BPS,
  CORP_NORMAL_HIGH_TURNOVER_RATE_BPS,
  CORP_NORMAL_TURNOVER_THRESHOLD_PAISE,
  CORP_MAT_SEC206_RATE_BPS,
  CORP_NORMAL_SURCHARGE_BANDS,
  LLP_BASE_RATE_BPS,
  LLP_SURCHARGE_THRESHOLD_PAISE,
  LLP_SURCHARGE_BPS,
  LLP_PARTNER_CAPITAL_INTEREST_MAX_BPS,
  LLP_SEC40B_FIRST_PROFIT_BAND_PAISE,
  LLP_SEC40B_MIN_FIRST_BAND_PAISE,
  LLP_SEC40B_FIRST_BAND_BPS,
  LLP_SEC40B_BALANCE_BPS,
  LLP_SEC194T_THRESHOLD_PAISE,
  LLP_SEC194T_TDS_BPS,
  LLP_AMT_RATE_BPS,
  ADVANCE_TAX_EXEMPTION_LIMIT_PAISE,
  ADVANCE_TAX_SHORTFALL_RATE_PER_MONTH_BPS,
  RULE_119A_ROUNDING_PAISE,
  maxBigInt,
  minBigInt,
  nonNegativePaise,
  mulBpsHalfUp,
  computeRateBpsHalfUp,
  truncateRule119APaise,
  parseRupeeStringToPaise,
  formatInrPaise,
  formatBpsAsPercent,
  type TaxSlabRule,
  type SurchargeBandRule,
  type TaxAgeBand,
} from "./tax/taxYear2026Rules.js";
