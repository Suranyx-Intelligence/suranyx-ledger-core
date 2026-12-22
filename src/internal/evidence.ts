/**
 * Lightweight audit evidence types for CF-IR bundle lineage.
 * Pure TypeScript, zero external dependencies.
 */

export interface SourceDocumentEvidence {
  documentId: string;
  fileName: string;
  documentType: "BANK_STATEMENT_CSV" | "GST_TAX_INVOICE" | "TALLY_XML" | "GSTR_2B" | "FORM_26AS" | "MANUAL_ENTRY";
  bankOrVendor?: string;
  uploadedAt: string;
  sha256: string;
  accountMask?: string;
  statementPeriod?: { startDate: string; endDate: string };
}

export interface SourceRowEvidence {
  rowId: string;
  sourceFile: string;
  lineNumber?: number;
  date: string;
  description: string;
  amount: number;
  direction: "DEBIT" | "CREDIT" | "TAX_INVOICE" | "SUPPLIER_ENTRY";
  rawHash?: string;
  category?: string;
  ruleMatched?: string | null;
}

export interface RuleEvidence {
  ruleId: string;
  ruleName: string;
  rulePattern?: string;
  statutorySource?: string;
  formula: string;
  verifiedDate: string;
}

export interface FigureEvidence {
  figureKey: string;
  displayLabel: string;
  computedValue: number | string;
  formattedValue: string;
  currency: "INR";
  sourceDocuments: SourceDocumentEvidence[];
  sourceRows: SourceRowEvidence[];
  rule: RuleEvidence;
  calculationTrace: string;
  extractedAt: string;
}

export function buildFigureEvidence(params: {
  figureKey: string;
  displayLabel: string;
  computedValue: number | string;
  formattedValue: string;
  sourceDocuments: SourceDocumentEvidence[];
  sourceRows: SourceRowEvidence[];
  rule: RuleEvidence;
  calculationTrace: string;
}): FigureEvidence {
  return {
    figureKey: params.figureKey,
    displayLabel: params.displayLabel,
    computedValue: params.computedValue,
    formattedValue: params.formattedValue,
    currency: "INR",
    sourceDocuments: params.sourceDocuments,
    sourceRows: params.sourceRows,
    rule: params.rule,
    calculationTrace: params.calculationTrace,
    extractedAt: new Date().toISOString(),
  };
}
