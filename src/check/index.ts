/**
 * @suranyx/ledger-core/check — Public Browser-Safe Barrel Export
 */

export {
  OfxSecurityError,
  looksLikeOfxDocument,
  parseOfxBrowserSafe,
  type ParsedOfxStatement,
  type ParsedOfxTransaction,
} from "./ofxParser.js";

export {
  auditFinancialFileContent,
  formatAuditReportMarkdown,
  formatAuditReportText,
  type ConservationViolation,
  type CurrencyAuditSummary,
  type DdeSecurityThreat,
  type DetectedAuditFormat,
  type DuplicateChargeFinding,
  type FinancialFileAuditReport,
} from "./fileAuditor.js";

export {
  generateCheckAuditCertificateHtml,
  verifyAuditCertificateHtml,
  type AuditCertificateOptions,
  type AuditCertificateType,
  type AuditCertificateVerificationResult,
} from "../report/htmlAuditCertificate.js";
