/**
 * @suranyx/ledger-core — Deterministic SHA-256 Provenance, Fingerprints & Statutory Labels
 */

import { createHash } from "node:crypto";
import { toISTCalendarDate } from "../internal/dates.js";
import type { FigureEvidence } from "../internal/evidence.js";
import { buildFigureEvidence } from "../internal/evidence.js";
import type {
  CanonicalEntityProvenance,
  CanonicalSourceSystem,
  ConservationCheckResult,
  DocumentFormat,
} from "./types.js";
import type { MoneyMinor } from "./moneyMinor.js";
import { formatMoneyMinorDisplay, formatMoneyMinorPlain } from "./moneyMinor.js";

export const CA_SIGNOFF_NOTICE = "Indicative — Needs CA Review";

export const STATUTORY_CITATIONS = {
  GST_SEC_16_2_AA: "CGST Act s. 16(2)(aa)",
  GST_SEC_17_5: "CGST Act s. 17(5) Blocked Credit",
  GST_IMS_SCOPE: "GSTN Invoice Management System (IMS)",
  IGST_IMPORT_RCM: "IGST Act s. 5(3) Import of Services RCM",
  IT_ACT_2025_SEC_393: "Income-tax Act, 2025 Sec 393 / Rule 218 (Tax Year 2026–27)",
  IT_ACT_2025_FORM_168: "Income-tax Rules 2026 Form 168 (Annual Tax Statement, Tax Year 2026–27)",
  IT_ACT_2025_ADVANCE_TAX: "Income-tax Act, 2025 Sec 403/404/408/424–425 (Tax Year 2026–27)",
  IT_ACT_1961_LEGACY_26AS: "Income-tax Act, 1961 Form 26AS (Legacy Period <= 31 Mar 2026, Sec 536 transition)",
  CHALLAN_281: "TDS/TCS Challan No. 281",
} as const;

export function computeBytesSha256(bytes: Uint8Array | string): string {
  const hash = createHash("sha256");
  if (typeof bytes === "string") {
    hash.update(bytes, "utf8");
  } else {
    hash.update(bytes);
  }
  return hash.digest("hex");
}

export function computeRecordFingerprint(parts: readonly (string | bigint | number | boolean | null | undefined)[]): string {
  const canonical = parts
    .map((part) => (part === null || part === undefined ? "" : String(part).trim()))
    .join("|");
  return createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 32);
}

export function normalizeDateToIstIso(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);
  if (isoMatch) {
    if (s.includes("T")) {
      return toISTCalendarDate(s);
    }
    const y = Number.parseInt(isoMatch[1] ?? "0", 10);
    const m = Number.parseInt(isoMatch[2] ?? "0", 10);
    const d = Number.parseInt(isoMatch[3] ?? "0", 10);
    return checkCalendarDate(y, m, d);
  }

  // YYYYMMDD (Tally / MT940 / OFX)
  const compactMatch = s.match(/^(\d{4})(\d{2})(\d{2})(?:\d{6})?(?:\[.*\])?$/);
  if (compactMatch) {
    const y = Number.parseInt(compactMatch[1] ?? "0", 10);
    const m = Number.parseInt(compactMatch[2] ?? "0", 10);
    const d = Number.parseInt(compactMatch[3] ?? "0", 10);
    return checkCalendarDate(y, m, d);
  }

  // YYMMDD (SWIFT MT940 :61:)
  const shortYmd = s.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (shortYmd) {
    const yy = Number.parseInt(shortYmd[1] ?? "0", 10);
    const y = yy >= 80 ? 1900 + yy : 2000 + yy;
    const m = Number.parseInt(shortYmd[2] ?? "0", 10);
    const d = Number.parseInt(shortYmd[3] ?? "0", 10);
    return checkCalendarDate(y, m, d);
  }

  // DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY
  const dmyMatch = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (dmyMatch) {
    const d = Number.parseInt(dmyMatch[1] ?? "0", 10);
    const m = Number.parseInt(dmyMatch[2] ?? "0", 10);
    let y = Number.parseInt(dmyMatch[3] ?? "0", 10);
    if ((dmyMatch[3] ?? "").length === 2) y += 2000;
    return checkCalendarDate(y, m, d);
  }

  // MM/DD/YYYY (QuickBooks .IIF often uses MM/DD/YYYY when first part <= 12 and second > 12)
  // Callers expecting US MM/DD/YYYY should use parseUsSlashDateToIstIso explicitly.

  // DD-Mon-YYYY / DD Mon YYYY
  const monthMap: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6,
    jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const dMonY = s.match(/^(\d{1,2})[\s\-\/]+([A-Za-z]{3,9})[\s\-\/,]+(\d{2,4})$/);
  if (dMonY) {
    const d = Number.parseInt(dMonY[1] ?? "0", 10);
    const m = monthMap[(dMonY[2] ?? "").toLowerCase()] ?? 0;
    let y = Number.parseInt(dMonY[3] ?? "0", 10);
    if ((dMonY[3] ?? "").length === 2) y += 2000;
    return checkCalendarDate(y, m, d);
  }

  return null;
}

export function parseUsSlashDateToIstIso(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!match) return normalizeDateToIstIso(raw);
  const m = Number.parseInt(match[1] ?? "0", 10);
  const d = Number.parseInt(match[2] ?? "0", 10);
  let y = Number.parseInt(match[3] ?? "0", 10);
  if ((match[3] ?? "").length === 2) y += 2000;
  return checkCalendarDate(y, m, d);
}

function checkCalendarDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getTaxYearLabelFromDate(isoDate: string): string {
  const year = Number.parseInt(isoDate.slice(0, 4), 10);
  const month = Number.parseInt(isoDate.slice(5, 7), 10);
  const fyStart = month >= 4 ? year : year - 1;
  const nextTwo = String((fyStart + 1) % 100).padStart(2, "0");
  if (isoDate >= "2026-04-01") {
    return `Tax Year ${fyStart}-${nextTwo}`;
  }
  return `FY ${fyStart}-${nextTwo}`;
}

export function sanitizeCsvFormulaPrefix(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export function makeProvenanceEnvelope(params: {
  fileSha256: string;
  fingerprintParts: readonly (string | bigint | number | boolean | null | undefined)[];
  sourceSystem: CanonicalSourceSystem;
  sourceFormat: DocumentFormat;
  sourceRecordId?: string;
  lineOrNodeRef: string;
  importedAtIst: string;
  statutoryFlags?: readonly string[];
  needsCaSignoff?: boolean;
}): CanonicalEntityProvenance {
  const needsCa = params.needsCaSignoff ?? false;
  return {
    fileSha256: params.fileSha256,
    recordFingerprint: computeRecordFingerprint([params.fileSha256, ...params.fingerprintParts]),
    sourceSystem: params.sourceSystem,
    sourceFormat: params.sourceFormat,
    ...(params.sourceRecordId ? { sourceRecordId: params.sourceRecordId } : {}),
    lineOrNodeRef: params.lineOrNodeRef,
    importedAtIst: params.importedAtIst,
    statutoryFlags: params.statutoryFlags ?? [],
    needsCaSignoff: needsCa,
    ...(needsCa ? { caNotice: CA_SIGNOFF_NOTICE } : {}),
  };
}

export function buildConservationCheck(params: {
  checkId: string;
  label: string;
  expected: MoneyMinor;
  actual: MoneyMinor;
  details: string;
}): ConservationCheckResult {
  if (params.expected.currency !== params.actual.currency) {
    return {
      checkId: params.checkId,
      label: params.label,
      currency: params.expected.currency,
      passed: false,
      expectedMinor: params.expected.amountMinor,
      actualMinor: params.actual.amountMinor,
      driftMinor: params.actual.amountMinor,
      details: `Currency mismatch in conservation check (${params.expected.currency} vs ${params.actual.currency}): ${params.details}`,
    };
  }
  const driftMinor = params.actual.amountMinor - params.expected.amountMinor;
  return {
    checkId: params.checkId,
    label: params.label,
    currency: params.expected.currency,
    passed: driftMinor === 0n,
    expectedMinor: params.expected.amountMinor,
    actualMinor: params.actual.amountMinor,
    driftMinor,
    details: params.details,
  };
}

export function buildBundleFigureEvidence(params: {
  figureKey: string;
  displayLabel: string;
  totalMoney: MoneyMinor;
  fileName: string;
  fileSha256: string;
  format: DocumentFormat;
  importedAtIst: string;
  ruleId: string;
  ruleName: string;
  statutorySource: string;
  formula: string;
  calculationTrace: string;
}): FigureEvidence {
  return buildFigureEvidence({
    figureKey: params.figureKey,
    displayLabel: params.displayLabel,
    computedValue: formatMoneyMinorPlain(params.totalMoney),
    formattedValue: formatMoneyMinorDisplay(params.totalMoney),
    sourceDocuments: [
      {
        documentId: params.fileSha256.slice(0, 16),
        fileName: params.fileName,
        documentType: params.format.includes("TALLY")
          ? "TALLY_XML"
          : params.format.includes("2B") || params.format.includes("IMS")
            ? "GSTR_2B"
            : params.format.includes("26AS") || params.format.includes("168")
              ? "FORM_26AS"
              : "BANK_STATEMENT_CSV",
        uploadedAt: params.importedAtIst,
        sha256: params.fileSha256,
      },
    ],
    sourceRows: [],
    rule: {
      ruleId: params.ruleId,
      ruleName: params.ruleName,
      statutorySource: params.statutorySource,
      formula: params.formula,
      verifiedDate: params.importedAtIst.slice(0, 10),
    },
    calculationTrace: params.calculationTrace,
  });
}
