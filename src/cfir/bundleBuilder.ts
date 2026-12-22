/**
 * @suranyx/ledger-core — Shared Bundle Assembler & Field Extractors
 *
 * Centralizes CanonicalIngestionBundle construction, counterparty registry deduplication,
 * GSTIN validation, and prompt-injection flagging across all adapters.
 */

import { isSuspiciousNarration } from "../internal/narrationGuard.js";
import { GSTIN_REGEX, verifyGstinChecksum } from "../internal/gstinChecksum.js";
import type { FigureEvidence } from "../internal/evidence.js";
import type {
  AdapterParseContext,
  CanonicalAccount,
  CanonicalBankTransaction,
  CanonicalCommercialDocument,
  CanonicalCounterparty,
  CanonicalIngestionBundle,
  CanonicalLedgerJournalEntry,
  CanonicalPaymentSettlement,
  CanonicalReconciliationEdge,
  CanonicalSourceSystem,
  CanonicalTaxRecord,
  ConservationCheckResult,
  CounterpartyRole,
  VerificationDiagnostic,
} from "./types.js";
import {
  addMoneyMinor,
  parseDecimalToMinorUnits,
  zeroMoneyMinor,
  type MoneyMinor,
  type ParseDecimalOptions,
} from "./moneyMinor.js";
import {
  CA_SIGNOFF_NOTICE,
  makeProvenanceEnvelope,
  sanitizeCsvFormulaPrefix,
} from "./provenance.js";

export interface MutableBundleDraft {
  accounts: CanonicalAccount[];
  counterparties: CanonicalCounterparty[];
  bankTransactions: CanonicalBankTransaction[];
  journalEntries: CanonicalLedgerJournalEntry[];
  commercialDocuments: CanonicalCommercialDocument[];
  taxRecords: CanonicalTaxRecord[];
  paymentSettlements: CanonicalPaymentSettlement[];
  reconciliationEdges: CanonicalReconciliationEdge[];
  conservationChecks: ConservationCheckResult[];
  diagnostics: VerificationDiagnostic[];
  figureEvidence: FigureEvidence[];
  seenCounterpartyKeys: Set<string>;
}

export function createEmptyBundleDraft(): MutableBundleDraft {
  return {
    accounts: [],
    counterparties: [],
    bankTransactions: [],
    journalEntries: [],
    commercialDocuments: [],
    taxRecords: [],
    paymentSettlements: [],
    reconciliationEdges: [],
    conservationChecks: [],
    diagnostics: [],
    figureEvidence: [],
    seenCounterpartyKeys: new Set<string>(),
  };
}

export function extractValidatedGstin(text: string): { gstin?: string; gstinValid?: boolean } {
  const upper = text.toUpperCase();
  const matches = upper.match(GSTIN_REGEX);
  const candidate = matches?.[0];
  if (!candidate) return {};
  return {
    gstin: candidate,
    gstinValid: verifyGstinChecksum(candidate),
  };
}

export function registerCounterparty(
  draft: MutableBundleDraft,
  ctx: AdapterParseContext,
  sourceSystem: CanonicalSourceSystem,
  params: {
    name: string;
    role: CounterpartyRole;
    gstin?: string;
    pan?: string;
    countryCode?: string;
    isForeignSupplier?: boolean;
    isBlockedSec17_5Hint?: boolean;
    lineOrNodeRef: string;
  }
): void {
  const cleanedName = sanitizeCsvFormulaPrefix(params.name.trim()) || "UNKNOWN_PARTY";
  const key = `${params.role}|${cleanedName.toUpperCase()}|${params.gstin ?? ""}`;
  if (draft.seenCounterpartyKeys.has(key)) return;
  draft.seenCounterpartyKeys.add(key);

  const gstinValid = params.gstin ? verifyGstinChecksum(params.gstin) : undefined;
  const prov = makeProvenanceEnvelope({
    fileSha256: ctx.fileSha256,
    fingerprintParts: ["counterparty", params.role, cleanedName, params.gstin ?? ""],
    sourceSystem,
    sourceFormat: ctx.profile.format,
    lineOrNodeRef: params.lineOrNodeRef,
    importedAtIst: ctx.importedAtIst,
    statutoryFlags: gstinValid === false ? ["INVALID_GSTIN_CHECKSUM"] : [],
    needsCaSignoff: gstinValid === false || Boolean(params.isBlockedSec17_5Hint),
  });

  draft.counterparties.push({
    id: `cp_${prov.recordFingerprint.slice(0, 16)}`,
    name: cleanedName,
    role: params.role,
    ...(params.gstin ? { gstin: params.gstin } : {}),
    ...(gstinValid !== undefined ? { gstinValid } : {}),
    ...(params.pan ? { pan: params.pan } : {}),
    ...(params.countryCode ? { countryCode: params.countryCode } : {}),
    ...(params.isForeignSupplier !== undefined ? { isForeignSupplier: params.isForeignSupplier } : {}),
    ...(params.isBlockedSec17_5Hint !== undefined ? { isBlockedSec17_5Hint: params.isBlockedSec17_5Hint } : {}),
    provenance: prov,
  });
}

export function parseOptionalMoney(
  raw: string | undefined | null,
  currency: string,
  options: ParseDecimalOptions = {}
): MoneyMinor {
  if (!raw || !raw.trim() || raw.trim() === "-" || raw.trim() === "--") {
    return zeroMoneyMinor(currency);
  }
  return parseDecimalToMinorUnits(raw, currency, {
    ...options,
    allowEmptyAsZero: true,
  });
}

export function parseJsonScalarMoney(
  raw: unknown,
  currency = "INR",
  options: ParseDecimalOptions = {}
): MoneyMinor {
  if (typeof raw === "bigint") {
    return parseDecimalToMinorUnits(raw, currency, options);
  }
  if (typeof raw === "string") {
    return parseOptionalMoney(raw, currency, options);
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new Error(`Non-finite numeric value in JSON money field: ${raw}`);
    }
    return parseOptionalMoney(raw.toString(), currency, options);
  }
  return zeroMoneyMinor(currency);
}

export function checkNarrationSafety(narration: string): {
  cleaned: string;
  suspicious: boolean;
} {
  const cleaned = sanitizeCsvFormulaPrefix(narration);
  const suspicious = isSuspiciousNarration(narration);
  return { cleaned, suspicious };
}

export function sumMoneyArraySameCurrency(items: readonly MoneyMinor[], currency: string): MoneyMinor {
  let acc = zeroMoneyMinor(currency);
  for (const item of items) {
    acc = addMoneyMinor(acc, item);
  }
  return acc;
}

export function finalizeIngestionBundle(
  ctx: AdapterParseContext,
  sourceSystem: CanonicalSourceSystem,
  draft: MutableBundleDraft
): CanonicalIngestionBundle {
  const conservationPassed =
    draft.conservationChecks.length === 0 ||
    draft.conservationChecks.every((c) => c.passed);

  const isStatutoryPortal =
    sourceSystem === "GSTN_PORTAL" ||
    sourceSystem === "INCOME_TAX_PORTAL" ||
    sourceSystem === "TRACES_PORTAL";

  const needsCaSignoff =
    isStatutoryPortal ||
    draft.taxRecords.length > 0 ||
    draft.paymentSettlements.some((s) => s.gstItcOnFeeClaimable) ||
    draft.journalEntries.some((je) => je.provenance.needsCaSignoff) ||
    draft.accounts.some((a) => a.provenance.needsCaSignoff) ||
    draft.commercialDocuments.some((d) => d.provenance.needsCaSignoff) ||
    draft.diagnostics.some((d) => Boolean(d.needsCaSignoff));

  return {
    bundleVersion: "2.0",
    bundleId: `ufia_${ctx.fileSha256.slice(0, 20)}`,
    zeroRawRetention: true,
    fileName: ctx.profile.sanitizedFileName,
    byteLength: ctx.byteLength,
    fileSha256: ctx.fileSha256,
    detectedFormat: ctx.profile.format,
    sourceSystem,
    confidence: ctx.profile.confidence,
    accounts: draft.accounts,
    counterparties: draft.counterparties,
    bankTransactions: draft.bankTransactions,
    journalEntries: draft.journalEntries,
    commercialDocuments: draft.commercialDocuments,
    taxRecords: draft.taxRecords,
    paymentSettlements: draft.paymentSettlements,
    reconciliationEdges: draft.reconciliationEdges,
    conservationChecks: draft.conservationChecks,
    conservationPassed,
    diagnostics: draft.diagnostics,
    figureEvidence: draft.figureEvidence,
    needsCaSignoff,
    ...(needsCaSignoff ? { caNotice: CA_SIGNOFF_NOTICE } : {}),
  };
}
