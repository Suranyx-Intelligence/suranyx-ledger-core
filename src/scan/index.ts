/**
 * @suranyx/ledger-core/scan — Public Browser-Safe Barrel Export
 */

export {
  FINANCIAL_SCAN_RULES,
  FINANCIAL_SCAN_RULES_BY_ID,
  type FinancialScanRule,
  type ScanLanguage,
  type ScanRuleId,
  type ScanSeverity,
} from "./rules.js";

export {
  scanFinancialFiles,
  scanFinancialSource,
  type FinancialCodeFinding,
  type FinancialCodeScanOptions,
  type FinancialCodeScanReport,
  type ScanSourceFileInput,
} from "./codeScanner.js";

export {
  formatScanReportJson,
  formatScanReportMarkdown,
  formatScanReportSarif,
  formatScanReportText,
} from "./formatters.js";

export {
  autoFixFinancialFiles,
  autoFixFinancialSource,
  formatUnifiedDiff,
  type AutoFixAppliedChange,
  type AutoFixBatchResult,
  type AutoFixFileResult,
  type AutoFixOptions,
  type AutoFixSourceInput,
  type SupportedCurrencyCode,
} from "./autoFixer.js";

export {
  generateScanAuditCertificateHtml,
  verifyAuditCertificateHtml,
  type AuditCertificateOptions,
  type AuditCertificateType,
  type AuditCertificateVerificationResult,
} from "../report/htmlAuditCertificate.js";
