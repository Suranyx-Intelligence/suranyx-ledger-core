/**
 * @suranyx/ledger-core — Deterministic 3-Way Cross-Source Reconciliation Engine (Phase U4)
 *
 * Hash-bucketed, O(N) pure-BigInt reconciliation across:
 *   - Leg 1: Bank Credits <-> Payment Gateway Settlements (Razorpay, Cashfree, Stripe)
 *   - Leg 2: Bank Transactions <-> Accounting Books (TallyPrime, Zoho, QBO, Xero, Busy, Marg, Vyapar)
 *   - Leg 3: Accounting Books <-> Indian Tax Portals (GSTR-2B, Post-April 2026 IMS, Form 168 / Sec 536 Form 26AS)
 *
 * Guarantees:
 *   - Zero floating-point currency arithmetic (100% MoneyMinor BigInt)
 *   - Zero cross-currency mixing (strict per-ISO-4217 bucket isolation)
 *   - Zero apples-to-oranges bucket summation (separate risk/recovery totals)
 *   - Strict suppression of automated outreach for PAID_NET_OF_TDS, SEC_17_5_BLOCKED,
 *     IMPORT_OF_SERVICES_RCM, DISPUTED, DO_NOT_CHASE, and INTERNAL_TRANSFER
 *   - Performance target: >= 10,000 rows in < 500ms via hash-bucket indexing
 */

import { getISTDateString } from "../internal/dates.js";
import {
  absMoneyMinor,
  addMoneyMinor,
  createMoneyMinor,
  formatMoneyMinorDisplay,
  mulPercentHalfUp,
  subMoneyMinor,
  zeroMoneyMinor,
  type MoneyMinor,
} from "../cfir/moneyMinor.js";
import {
  CA_SIGNOFF_NOTICE,
  STATUTORY_CITATIONS,
  buildConservationCheck,
  computeRecordFingerprint,
  getTaxYearLabelFromDate,
  makeProvenanceEnvelope,
} from "../cfir/provenance.js";
import type {
  CanonicalBankTransaction,
  CanonicalCommercialDocument,
  CanonicalIngestionBundle,
  CanonicalLedgerJournalEntry,
  CanonicalPaymentSettlement,
  CanonicalReconciliationEdge,
  CanonicalTaxRecord,
  ConservationCheckResult,
} from "../cfir/types.js";

export type ThreeWayLeg =
  | "LEG_1_BANK_GATEWAY"
  | "LEG_2_BANK_BOOKS"
  | "LEG_3_BOOKS_TAX_PORTAL";

export type ThreeWayFindingKind =
  | "GATEWAY_PAYOUT_MATCHED"
  | "GATEWAY_PAYOUT_IN_TRANSIT_OR_MISSING"
  | "GATEWAY_FEE_GST_ITC_AVAILABLE"
  | "BOOK_BANK_MATCHED"
  | "PAID_NET_OF_TDS"
  | "UNBOOKED_BANK_TRANSACTION"
  | "PHANTOM_BOOK_ENTRY"
  | "GST_ITC_MATCHED"
  | "GST_ITC_MATCHED_WITH_ROUNDING_DIFF"
  | "BOOKS_ITC_MISSING_IN_GSTR2B"
  | "IMS_ACTION_BLOCKING_ITC"
  | "SEC_17_5_BLOCKED"
  | "FOREIGN_SAAS_RCM_UNBOOKED"
  | "TDS_FORM_MATCHED"
  | "TDS_PORTAL_SHORTFALL";

export type ThreeWaySuppressionReason =
  | "SEC_17_5_BLOCKED"
  | "IMPORT_OF_SERVICES_RCM"
  | "DISPUTED"
  | "DO_NOT_CHASE"
  | "PAID_NET_OF_TDS"
  | "INTERNAL_TRANSFER";

export interface ThreeWayFinding {
  readonly findingId: string;
  readonly leg: ThreeWayLeg;
  readonly kind: ThreeWayFindingKind;
  readonly currency: string;
  readonly amount: MoneyMinor;
  readonly secondaryAmount?: MoneyMinor;
  readonly dateIst: string;
  readonly title: string;
  readonly counterpartyName?: string;
  readonly referenceNo?: string;
  readonly gstinOrTan?: string;
  readonly matchTier?: "EXACT_REF_AND_AMOUNT" | "EXACT_AMOUNT_AND_WINDOW" | "PAID_NET_OF_TDS_MATCH";
  readonly suppressOutreach: boolean;
  readonly suppressionReason?: ThreeWaySuppressionReason;
  readonly needsCaSignoff: boolean;
  readonly caNotice?: typeof CA_SIGNOFF_NOTICE;
  readonly statutoryCitation?: string;
  readonly recomputeRequired?: boolean;
  readonly taxPeriodLabel?: string;
  readonly evidenceDigestId: string;
  readonly leftRecordId?: string;
  readonly rightRecordId?: string;
}

export interface ThreeWayCurrencyBuckets {
  readonly currency: string;
  readonly matchedCleanlyCount: number;
  readonly gatewayMatched: MoneyMinor;
  readonly gatewayInTransitOrMissing: MoneyMinor;
  readonly gatewayFeeGstItcAvailable: MoneyMinor;
  readonly bookBankMatched: MoneyMinor;
  readonly unbookedBankInflows: MoneyMinor;
  readonly unbookedBankOutflows: MoneyMinor;
  readonly phantomBookEntries: MoneyMinor;
  readonly paidNetOfTdsMatched: MoneyMinor;
  readonly paidNetOfTdsTdsDeducted: MoneyMinor;
  readonly gstItcMatched: MoneyMinor;
  readonly gstItcAtRiskMissingGstr2b: MoneyMinor;
  readonly gstImsBlockedOrPending: MoneyMinor;
  readonly gstSec17_5Blocked: MoneyMinor;
  readonly foreignSaasRcmLiability: MoneyMinor;
  readonly tdsMatchedAmount: MoneyMinor;
  readonly tdsShortfallAmount: MoneyMinor;
}

export interface ThreeWayReconciliationReport {
  readonly reportVersion: "1.0";
  readonly generatedAtIst: string;
  readonly dedupedInputRecordsCount: number;
  readonly totalInputRecordsCount: number;
  readonly currencyList: readonly string[];
  readonly bucketsByCurrency: Readonly<Record<string, ThreeWayCurrencyBuckets>>;
  readonly edges: readonly CanonicalReconciliationEdge[];
  readonly findings: readonly ThreeWayFinding[];
  readonly conservationChecks: readonly ConservationCheckResult[];
  readonly conservationPassed: boolean;
  readonly elapsedMs: number;
  readonly needsCaSignoff: true;
  readonly caNotice: typeof CA_SIGNOFF_NOTICE;
  readonly antiInflationNotice: string;
}

export interface ReconcileThreeWayOptions {
  readonly bundles: readonly CanonicalIngestionBundle[];
  readonly nowIst?: string;
  readonly tdsToleranceMinor?: bigint;
  readonly gstRoundingToleranceMinor?: bigint;
  readonly includeMatchedFindings?: boolean;
}

interface MutableCurrencyAccumulator {
  currency: string;
  matchedCleanlyCount: number;
  gatewayMatched: MoneyMinor;
  gatewayInTransitOrMissing: MoneyMinor;
  gatewayFeeGstItcAvailable: MoneyMinor;
  bookBankMatched: MoneyMinor;
  unbookedBankInflows: MoneyMinor;
  unbookedBankOutflows: MoneyMinor;
  phantomBookEntries: MoneyMinor;
  paidNetOfTdsMatched: MoneyMinor;
  paidNetOfTdsTdsDeducted: MoneyMinor;
  gstItcMatched: MoneyMinor;
  gstItcAtRiskMissingGstr2b: MoneyMinor;
  gstImsBlockedOrPending: MoneyMinor;
  gstSec17_5Blocked: MoneyMinor;
  foreignSaasRcmLiability: MoneyMinor;
  tdsMatchedAmount: MoneyMinor;
  tdsShortfallAmount: MoneyMinor;
}

interface NormalizedBookObligation {
  readonly id: string;
  readonly expectedDirection: "CREDIT" | "DEBIT";
  readonly docKind: "SALES" | "PURCHASE" | "RECEIPT" | "PAYMENT";
  readonly dateIst: string;
  readonly referenceNo: string;
  readonly partyName: string;
  readonly sellerGstin?: string;
  readonly buyerGstin?: string;
  readonly taxable: MoneyMinor;
  readonly tax: MoneyMinor;
  readonly total: MoneyMinor;
  readonly tdsExpected?: MoneyMinor;
  readonly markPaid: boolean;
  readonly isDisputed: boolean;
  readonly isDoNotChase: boolean;
  readonly isForeignRcm: boolean;
  readonly isBlockedSec17_5: boolean;
  readonly isGstB2B: boolean;
  readonly provenance: CanonicalCommercialDocument["provenance"];
}

const DEFAULT_TDS_TOLERANCE_MINOR = 100n; // INR 1.00 rounding tolerance
const DEFAULT_GST_ROUNDING_TOLERANCE_MINOR = 100n; // INR 1.00 GSTR-2B rounding tolerance
const STATUTORY_TDS_RATES_PCT = [10n, 2n, 1n, 5n] as const;

const PARTY_NOISE_WORDS = new Set([
  "ltd",
  "pvt",
  "private",
  "limited",
  "inc",
  "llp",
  "corp",
  "india",
  "payment",
  "payments",
  "services",
  "solutions",
  "technologies",
  "tech",
  "upi",
  "neft",
  "rtgs",
  "imps",
  "bank",
  "from",
  "transfer",
  "payout",
  "invoice",
]);

function normRef(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function normPartyTokens(raw: string | undefined | null): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  for (const tok of cleaned.split(/\s+/)) {
    if (tok.length >= 3 && !PARTY_NOISE_WORDS.has(tok)) {
      out.add(tok);
    }
  }
  return out;
}

function hasPartyTokenOverlap(a: Set<string>, bRaw: string | undefined): boolean {
  if (a.size === 0 || !bRaw) return true;
  const b = normPartyTokens(bRaw);
  if (b.size === 0) return true;
  for (const tok of a) {
    if (b.has(tok)) return true;
  }
  return false;
}

function parseIstDateDayEpoch(dateIst: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIst);
  if (!m) return null;
  const y = Number.parseInt(m[1] ?? "0", 10);
  const mo = Number.parseInt(m[2] ?? "0", 10);
  const d = Number.parseInt(m[3] ?? "0", 10);
  return Math.floor(Date.UTC(y, mo - 1, d) / 86_400_000);
}

function diffIstDaysAbs(a: string, b: string): number {
  const da = parseIstDateDayEpoch(a);
  const db = parseIstDateDayEpoch(b);
  if (da === null || db === null) return 9999;
  return Math.abs(da - db);
}

function majorUnitBucket(m: MoneyMinor): bigint {
  const div = 10n ** BigInt(m.exponent);
  return div > 0n ? m.amountMinor / div : m.amountMinor;
}

function getOrCreateAccumulator(
  map: Map<string, MutableCurrencyAccumulator>,
  currency: string
): MutableCurrencyAccumulator {
  const existing = map.get(currency);
  if (existing) return existing;
  const created: MutableCurrencyAccumulator = {
    currency,
    matchedCleanlyCount: 0,
    gatewayMatched: zeroMoneyMinor(currency),
    gatewayInTransitOrMissing: zeroMoneyMinor(currency),
    gatewayFeeGstItcAvailable: zeroMoneyMinor(currency),
    bookBankMatched: zeroMoneyMinor(currency),
    unbookedBankInflows: zeroMoneyMinor(currency),
    unbookedBankOutflows: zeroMoneyMinor(currency),
    phantomBookEntries: zeroMoneyMinor(currency),
    paidNetOfTdsMatched: zeroMoneyMinor(currency),
    paidNetOfTdsTdsDeducted: zeroMoneyMinor(currency),
    gstItcMatched: zeroMoneyMinor(currency),
    gstItcAtRiskMissingGstr2b: zeroMoneyMinor(currency),
    gstImsBlockedOrPending: zeroMoneyMinor(currency),
    gstSec17_5Blocked: zeroMoneyMinor(currency),
    foreignSaasRcmLiability: zeroMoneyMinor(currency),
    tdsMatchedAmount: zeroMoneyMinor(currency),
    tdsShortfallAmount: zeroMoneyMinor(currency),
  };
  map.set(currency, created);
  return created;
}

function addToBucket(current: MoneyMinor, delta: MoneyMinor): MoneyMinor {
  if (delta.currency !== current.currency) {
    return current;
  }
  return addMoneyMinor(current, delta);
}

function hasAnyFlag(flags: readonly string[], re: RegExp): boolean {
  for (const f of flags) {
    if (re.test(f)) return true;
  }
  return false;
}

function buildDigest(parts: readonly (string | bigint | number | boolean | null | undefined)[]): string {
  return `evd_${computeRecordFingerprint(parts)}`;
}

function isPositiveOrCredit(v: MoneyMinor): MoneyMinor {
  return v.amountMinor < 0n ? absMoneyMinor(v) : v;
}

function buildTdsCitationForDate(dateIst: string): { readonly label: string; readonly citation: string } {
  if (dateIst >= "2026-04-01") {
    return {
      label: `${getTaxYearLabelFromDate(dateIst)} (Form 168)`,
      citation: `${STATUTORY_CITATIONS.IT_ACT_2025_SEC_393}; ${STATUTORY_CITATIONS.IT_ACT_2025_FORM_168}`,
    };
  }
  return {
    label: `${getTaxYearLabelFromDate(dateIst)} (Form 26AS / Sec 536)`,
    citation: STATUTORY_CITATIONS.IT_ACT_1961_LEGACY_26AS,
  };
}

function extractBookObligations(
  commercialDocs: readonly CanonicalCommercialDocument[],
  journals: readonly CanonicalLedgerJournalEntry[]
): NormalizedBookObligation[] {
  const obligations: NormalizedBookObligation[] = [];
  const seenDocVoucherKeys = new Set<string>();

  for (const doc of commercialDocs) {
    if (doc.docKind === "CREDIT_NOTE" || doc.docKind === "DEBIT_NOTE") continue;
    const isSales = doc.docKind === "SALES_INVOICE";
    const flags = doc.provenance.statutoryFlags;
    const isForeignRcm = hasAnyFlag(flags, /IMPORT_OF_SERVICES|OUTSIDE_IMS_SCOPE|FOREIGN_SAAS|IGST.*5\(3\)/i);
    const isBlockedSec17_5 = hasAnyFlag(flags, /SEC_17_5|BLOCKED_CREDIT/i);
    const isDisputed = hasAnyFlag(flags, /DISPUTED/i);
    const isDoNotChase = hasAnyFlag(flags, /DO_NOT_CHASE/i);
    const party = doc.counterpartyName ?? "";
    const refNorm = normRef(doc.docNumber || doc.provenance.sourceRecordId || doc.id);
    if (refNorm) {
      seenDocVoucherKeys.add(`${doc.docDateIst}:${refNorm}`);
    }

    obligations.push({
      id: doc.id,
      expectedDirection: isSales ? "CREDIT" : "DEBIT",
      docKind: isSales ? "SALES" : "PURCHASE",
      dateIst: doc.docDateIst,
      referenceNo: doc.docNumber,
      partyName: party,
      ...(doc.sellerGstin ? { sellerGstin: doc.sellerGstin } : {}),
      ...(doc.buyerGstin ? { buyerGstin: doc.buyerGstin } : {}),
      taxable: isPositiveOrCredit(doc.taxableAmount),
      tax: isPositiveOrCredit(doc.taxAmount),
      total: isPositiveOrCredit(doc.totalAmount),
      ...(doc.tdsExpected ? { tdsExpected: isPositiveOrCredit(doc.tdsExpected) } : {}),
      markPaid: doc.paidStatus === "PAID",
      isDisputed,
      isDoNotChase,
      isForeignRcm,
      isBlockedSec17_5,
      isGstB2B: !isSales && !isForeignRcm && Boolean(doc.sellerGstin || doc.taxAmount.amountMinor > 0n),
      provenance: doc.provenance,
    });
  }

  for (const j of journals) {
    if (j.isCancelled || j.isOptional) continue;
    const vType = j.voucherType.trim().toUpperCase();
    if (vType === "CONTRA") continue;

    const refRaw = j.voucherNumber || j.provenance.sourceRecordId || "";
    const refNorm = normRef(refRaw);
    if (refNorm && seenDocVoucherKeys.has(`${j.postingDateIst}:${refNorm}`)) {
      // Avoid double counting when tallyPrimeXmlAdapter emitted both commercialDocument + journalEntry
      continue;
    }

    const isReceiptOrSales = vType === "RECEIPT" || vType === "SALES";
    const isPaymentOrPurchase = vType === "PAYMENT" || vType === "PURCHASE";
    if (!isReceiptOrSales && !isPaymentOrPurchase) continue;

    const flags = j.provenance.statutoryFlags;
    const isForeignRcm = hasAnyFlag(flags, /IMPORT_OF_SERVICES|OUTSIDE_IMS_SCOPE|FOREIGN_SAAS|IGST.*5\(3\)/i);
    const isBlockedSec17_5 = hasAnyFlag(flags, /SEC_17_5|BLOCKED_CREDIT/i);
    const total = isPositiveOrCredit(j.totalDebits);
    if (total.amountMinor <= 0n) continue;

    obligations.push({
      id: j.id,
      expectedDirection: isReceiptOrSales ? "CREDIT" : "DEBIT",
      docKind: vType === "RECEIPT" ? "RECEIPT" : vType === "PAYMENT" ? "PAYMENT" : isReceiptOrSales ? "SALES" : "PURCHASE",
      dateIst: j.postingDateIst,
      referenceNo: refRaw || j.id,
      partyName: j.partyName ?? "",
      taxable: total,
      tax: zeroMoneyMinor(total.currency),
      total,
      markPaid: vType === "RECEIPT" || vType === "PAYMENT",
      isDisputed: hasAnyFlag(flags, /DISPUTED/i),
      isDoNotChase: hasAnyFlag(flags, /DO_NOT_CHASE/i),
      isForeignRcm,
      isBlockedSec17_5,
      isGstB2B: false,
      provenance: j.provenance,
    });
  }

  return obligations;
}

/**
 * Executes hash-bucketed, deterministic 3-Way Cross-Source Reconciliation across Bank,
 * Payment Gateways, Accounting Books, and Indian Tax Portals using strictly pure BigInt math.
 */
export function reconcileThreeWay(options: ReconcileThreeWayOptions): ThreeWayReconciliationReport {
  const t0 = performance.now();
  const nowIst = options.nowIst ?? getISTDateString();
  const tdsTolMinor = options.tdsToleranceMinor ?? DEFAULT_TDS_TOLERANCE_MINOR;
  const gstTolMinor = options.gstRoundingToleranceMinor ?? DEFAULT_GST_ROUNDING_TOLERANCE_MINOR;
  const includeMatchedFindings = options.includeMatchedFindings ?? false;

  // Step 0: Content-fingerprint deduplication across all bundles (prevents re-upload double counting)
  const seenBankFp = new Set<string>();
  const seenDocFp = new Set<string>();
  const seenJournalFp = new Set<string>();
  const seenSettlementFp = new Set<string>();
  const seenTaxFp = new Set<string>();

  const bankTxs: CanonicalBankTransaction[] = [];
  const commercialDocs: CanonicalCommercialDocument[] = [];
  const journals: CanonicalLedgerJournalEntry[] = [];
  const settlements: CanonicalPaymentSettlement[] = [];
  const taxRecords: CanonicalTaxRecord[] = [];

  let totalInputRecordsCount = 0;
  let dedupedInputRecordsCount = 0;

  for (const bundle of options.bundles) {
    for (const tx of bundle.bankTransactions) {
      totalInputRecordsCount += 1;
      const isBankRowContentHash =
        tx.provenance.sourceFormat === "SURANYX_BANK_CSV" &&
        typeof tx.provenance.sourceRecordId === "string" &&
        /^[a-f0-9]{64}$/i.test(tx.provenance.sourceRecordId);
      const fp = isBankRowContentHash
        ? `bankhash:${tx.provenance.sourceRecordId}|${tx.txnDateIst}|${tx.direction}|${tx.amount.currency}:${tx.amount.amountMinor}`
        : `${tx.provenance.recordFingerprint}|${tx.txnDateIst}|${tx.direction}|${tx.amount.currency}:${tx.amount.amountMinor}`;
      if (seenBankFp.has(fp)) {
        dedupedInputRecordsCount += 1;
        continue;
      }
      seenBankFp.add(fp);
      bankTxs.push(tx);
    }
    for (const doc of bundle.commercialDocuments) {
      totalInputRecordsCount += 1;
      const fp = `${doc.provenance.recordFingerprint}|${doc.docKind}|${doc.docNumber}`;
      if (seenDocFp.has(fp)) {
        dedupedInputRecordsCount += 1;
        continue;
      }
      seenDocFp.add(fp);
      commercialDocs.push(doc);
    }
    for (const j of bundle.journalEntries) {
      totalInputRecordsCount += 1;
      const fp = `${j.provenance.recordFingerprint}|${j.postingDateIst}|${j.voucherType}`;
      if (seenJournalFp.has(fp)) {
        dedupedInputRecordsCount += 1;
        continue;
      }
      seenJournalFp.add(fp);
      journals.push(j);
    }
    for (const st of bundle.paymentSettlements) {
      totalInputRecordsCount += 1;
      const fp = `${st.provenance.recordFingerprint}|${st.gateway}|${st.settlementId}`;
      if (seenSettlementFp.has(fp)) {
        dedupedInputRecordsCount += 1;
        continue;
      }
      seenSettlementFp.add(fp);
      settlements.push(st);
    }
    for (const tr of bundle.taxRecords) {
      totalInputRecordsCount += 1;
      const fp = `${tr.provenance.recordFingerprint}|${tr.formType}|${tr.invoiceOrChallanNo ?? ""}`;
      if (seenTaxFp.has(fp)) {
        dedupedInputRecordsCount += 1;
        continue;
      }
      seenTaxFp.add(fp);
      taxRecords.push(tr);
    }
  }

  const accMap = new Map<string, MutableCurrencyAccumulator>();
  const edges: CanonicalReconciliationEdge[] = [];
  const findings: ThreeWayFinding[] = [];
  const conservationChecks: ConservationCheckResult[] = [];

  // Index Bank Transactions in O(N) hash buckets
  const bankByRef = new Map<string, number[]>(); // `${dir}:${ccy}:${normRef}` -> [idx]
  const bankByAmt = new Map<string, number[]>(); // `${dir}:${ccy}:${minor}` -> [idx]
  const bankByMajorBucket = new Map<string, number[]>(); // `${dir}:${ccy}:${major}` -> [idx]

  const pushIdx = (map: Map<string, number[]>, key: string, idx: number): void => {
    const arr = map.get(key);
    if (arr) arr.push(idx);
    else map.set(key, [idx]);
  };

  for (let i = 0; i < bankTxs.length; i += 1) {
    const tx = bankTxs[i]!;
    const ccy = tx.amount.currency;
    getOrCreateAccumulator(accMap, ccy);
    const minor = tx.amount.amountMinor;
    pushIdx(bankByAmt, `${tx.direction}:${ccy}:${minor.toString()}`, i);
    pushIdx(bankByMajorBucket, `${tx.direction}:${ccy}:${majorUnitBucket(tx.amount).toString()}`, i);

    const ref1 = normRef(tx.utrOrEndToEndId);
    if (ref1.length >= 3) pushIdx(bankByRef, `${tx.direction}:${ccy}:${ref1}`, i);
    const ref2 = normRef(tx.referenceNo);
    if (ref2.length >= 3 && ref2 !== ref1) pushIdx(bankByRef, `${tx.direction}:${ccy}:${ref2}`, i);
  }

  // =========================================================================
  // LEG 1: Bank Credits <-> Payment Gateways (Razorpay, Cashfree, Stripe)
  // =========================================================================
  const matchedLeg1BankIdx = new Set<number>();
  const leg1TotalSettlementsByCcy = new Map<string, MoneyMinor>();

  for (const st of settlements) {
    const ccy = st.netSettlement.currency;
    const acc = getOrCreateAccumulator(accMap, ccy);
    leg1TotalSettlementsByCcy.set(ccy, addToBucket(leg1TotalSettlementsByCcy.get(ccy) ?? zeroMoneyMinor(ccy), st.netSettlement));

    const stRef = normRef(st.settlementId || st.paymentOrChargeId);
    let matchedIdx: number | undefined;

    if (stRef.length >= 3) {
      const candidates = bankByRef.get(`CREDIT:${ccy}:${stRef}`) ?? [];
      for (const idx of candidates) {
        if (matchedLeg1BankIdx.has(idx)) continue;
        if (bankTxs[idx]!.amount.amountMinor === st.netSettlement.amountMinor) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx === undefined) {
      const amtCandidates = bankByAmt.get(`CREDIT:${ccy}:${st.netSettlement.amountMinor.toString()}`) ?? [];
      for (const idx of amtCandidates) {
        if (matchedLeg1BankIdx.has(idx)) continue;
        if (diffIstDaysAbs(bankTxs[idx]!.txnDateIst, st.settledDateIst) <= 5) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx !== undefined) {
      matchedLeg1BankIdx.add(matchedIdx);
      const bankTx = bankTxs[matchedIdx]!;
      acc.matchedCleanlyCount += 1;
      acc.gatewayMatched = addToBucket(acc.gatewayMatched, st.netSettlement);

      const prov = makeProvenanceEnvelope({
        fileSha256: st.provenance.fileSha256,
        fingerprintParts: ["L1_MATCH", st.id, bankTx.id],
        sourceSystem: st.provenance.sourceSystem,
        sourceFormat: st.provenance.sourceFormat,
        lineOrNodeRef: st.provenance.lineOrNodeRef,
        importedAtIst: nowIst,
      });

      edges.push({
        id: `edge_${prov.recordFingerprint.slice(0, 16)}`,
        edgeKind: "BANK_TO_GATEWAY_PAYOUT",
        leftRefId: st.id,
        rightRefId: bankTx.id,
        expectedMinor: st.netSettlement,
        actualMinor: bankTx.amount,
        varianceMinor: zeroMoneyMinor(ccy),
        status: "MATCHED_EXACT",
        provenance: prov,
      });

      if (includeMatchedFindings) {
        findings.push({
          findingId: `fnd_l1_${prov.recordFingerprint.slice(0, 14)}`,
          leg: "LEG_1_BANK_GATEWAY",
          kind: "GATEWAY_PAYOUT_MATCHED",
          currency: ccy,
          amount: st.netSettlement,
          dateIst: st.settledDateIst,
          title: `${st.gateway} payout settled cleanly in bank`,
          referenceNo: st.settlementId,
          suppressOutreach: true,
          suppressionReason: "INTERNAL_TRANSFER",
          needsCaSignoff: false,
          evidenceDigestId: buildDigest(["L1_OK", st.settlementId, bankTx.id, st.netSettlement.amountMinor]),
          leftRecordId: st.id,
          rightRecordId: bankTx.id,
        });
      }
    } else {
      acc.gatewayInTransitOrMissing = addToBucket(acc.gatewayInTransitOrMissing, st.netSettlement);
      findings.push({
        findingId: `fnd_l1_miss_${computeRecordFingerprint([st.id, st.settlementId])}`,
        leg: "LEG_1_BANK_GATEWAY",
        kind: "GATEWAY_PAYOUT_IN_TRANSIT_OR_MISSING",
        currency: ccy,
        amount: st.netSettlement,
        dateIst: st.settledDateIst,
        title: `${st.gateway} settlement pending bank credit (${formatMoneyMinorDisplay(st.netSettlement)})`,
        referenceNo: st.settlementId,
        suppressOutreach: false,
        needsCaSignoff: false,
        evidenceDigestId: buildDigest(["L1_MISS", st.settlementId, st.netSettlement.amountMinor]),
        leftRecordId: st.id,
      });
    }

    if (st.gstItcOnFeeClaimable && st.taxOnFee.amountMinor > 0n) {
      acc.gatewayFeeGstItcAvailable = addToBucket(acc.gatewayFeeGstItcAvailable, st.taxOnFee);
      findings.push({
        findingId: `fnd_l1_itc_${computeRecordFingerprint([st.id, "FEE_GST_ITC"])}`,
        leg: "LEG_1_BANK_GATEWAY",
        kind: "GATEWAY_FEE_GST_ITC_AVAILABLE",
        currency: st.taxOnFee.currency,
        amount: st.taxOnFee,
        secondaryAmount: st.gatewayFee,
        dateIst: st.settledDateIst,
        title: `${st.gateway} 18% GST on gateway fee eligible for ITC review`,
        referenceNo: st.settlementId,
        suppressOutreach: true,
        suppressionReason: "INTERNAL_TRANSFER",
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: `${STATUTORY_CITATIONS.GST_SEC_16_2_AA} (Gateway B2B Fee Tax Invoice)`,
        evidenceDigestId: buildDigest(["L1_FEE_ITC", st.settlementId, st.taxOnFee.amountMinor]),
        leftRecordId: st.id,
      });
    }
  }

  for (const [ccy, totalSt] of leg1TotalSettlementsByCcy.entries()) {
    const acc = getOrCreateAccumulator(accMap, ccy);
    const actualSum = addMoneyMinor(acc.gatewayMatched, acc.gatewayInTransitOrMissing);
    conservationChecks.push(
      buildConservationCheck({
        checkId: `CONSERVE_LEG1_${ccy}`,
        label: `Leg 1 (${ccy}) Gateway Settlements = Matched + In-Transit`,
        expected: totalSt,
        actual: actualSum,
        details: "Bank <-> Payment Gateway net settlement conservation",
      })
    );
  }

  // =========================================================================
  // LEG 2: Bank Transactions <-> Accounting Books (incl. PAID_NET_OF_TDS)
  // =========================================================================
  const bookObligations = extractBookObligations(commercialDocs, journals);
  const matchedLeg2BankIdx = new Set<number>();
  const realizedTdsReceivables: Array<{ ob: NormalizedBookObligation; tdsDeducted: MoneyMinor; bankTxId: string }> = [];

  for (const ob of bookObligations) {
    const ccy = ob.total.currency;
    const acc = getOrCreateAccumulator(accMap, ccy);
    const dir = ob.expectedDirection;
    const refCleaned = normRef(ob.referenceNo);
    const partyTokens = normPartyTokens(ob.partyName);

    let matchedBankIdx: number | undefined;
    let matchTier: ThreeWayFinding["matchTier"];
    let tdsDeductedMinor: MoneyMinor | undefined;

    // Tier 1: EXACT_REF_AND_AMOUNT (within 7 days IST)
    if (refCleaned.length >= 3) {
      const refCandidates = bankByRef.get(`${dir}:${ccy}:${refCleaned}`) ?? [];
      for (const idx of refCandidates) {
        if (matchedLeg2BankIdx.has(idx)) continue;
        const bt = bankTxs[idx]!;
        if (bt.amount.amountMinor === ob.total.amountMinor && diffIstDaysAbs(bt.txnDateIst, ob.dateIst) <= 7) {
          matchedBankIdx = idx;
          matchTier = "EXACT_REF_AND_AMOUNT";
          break;
        }
      }
    }

    // Tier 2: EXACT_AMOUNT_AND_WINDOW (within 5 days IST + party overlap if available)
    if (matchedBankIdx === undefined) {
      const amtCandidates = bankByAmt.get(`${dir}:${ccy}:${ob.total.amountMinor.toString()}`) ?? [];
      for (const idx of amtCandidates) {
        if (matchedLeg2BankIdx.has(idx)) continue;
        const bt = bankTxs[idx]!;
        if (
          diffIstDaysAbs(bt.txnDateIst, ob.dateIst) <= 5 &&
          hasPartyTokenOverlap(partyTokens, bt.counterpartyName || bt.narration)
        ) {
          matchedBankIdx = idx;
          matchTier = "EXACT_AMOUNT_AND_WINDOW";
          break;
        }
      }
    }

    // Tier 3: PAID_NET_OF_TDS_MATCH (O(1) hash lookup using BigInt major unit bucket +-1)
    if (matchedBankIdx === undefined && (ccy === "INR" || (ob.tdsExpected && ob.tdsExpected.amountMinor > 0n))) {
      const candidateTdsList: bigint[] = [];
      if (ob.tdsExpected && ob.tdsExpected.amountMinor > 0n) {
        candidateTdsList.push(ob.tdsExpected.amountMinor);
      } else {
        for (const rate of STATUTORY_TDS_RATES_PCT) {
          const onTaxable = mulPercentHalfUp(ob.taxable.amountMinor, rate);
          if (onTaxable > 0n) candidateTdsList.push(onTaxable);
          if (ob.total.amountMinor !== ob.taxable.amountMinor) {
            const onTotal = mulPercentHalfUp(ob.total.amountMinor, rate);
            if (onTotal > 0n) candidateTdsList.push(onTotal);
          }
        }
      }

      outerTds: for (const candTds of candidateTdsList) {
        if (candTds <= 0n || candTds >= ob.total.amountMinor) continue;
        const expectedNet = ob.total.amountMinor - candTds;
        const expMoney = createMoneyMinor(expectedNet, ccy);
        const bucket = majorUnitBucket(expMoney);

        for (const bOffset of [0n, -1n, 1n]) {
          const idxList = bankByMajorBucket.get(`${dir}:${ccy}:${(bucket + bOffset).toString()}`) ?? [];
          for (const idx of idxList) {
            if (matchedLeg2BankIdx.has(idx)) continue;
            const bt = bankTxs[idx]!;
            const diff = bt.amount.amountMinor >= expectedNet
              ? bt.amount.amountMinor - expectedNet
              : expectedNet - bt.amount.amountMinor;
            if (
              diff <= tdsTolMinor &&
              diffIstDaysAbs(bt.txnDateIst, ob.dateIst) <= 14 &&
              hasPartyTokenOverlap(partyTokens, bt.counterpartyName || bt.narration)
            ) {
              matchedBankIdx = idx;
              matchTier = "PAID_NET_OF_TDS_MATCH";
              tdsDeductedMinor = subMoneyMinor(ob.total, bt.amount);
              break outerTds;
            }
          }
        }
      }
    }

    if (matchedBankIdx !== undefined && matchTier) {
      matchedLeg2BankIdx.add(matchedBankIdx);
      const bankTx = bankTxs[matchedBankIdx]!;
      acc.matchedCleanlyCount += 1;

      if (matchTier === "PAID_NET_OF_TDS_MATCH" && tdsDeductedMinor) {
        acc.paidNetOfTdsMatched = addToBucket(acc.paidNetOfTdsMatched, bankTx.amount);
        acc.paidNetOfTdsTdsDeducted = addToBucket(acc.paidNetOfTdsTdsDeducted, tdsDeductedMinor);
        realizedTdsReceivables.push({ ob, tdsDeducted: tdsDeductedMinor, bankTxId: bankTx.id });

        const prov = makeProvenanceEnvelope({
          fileSha256: ob.provenance.fileSha256,
          fingerprintParts: ["L2_NET_TDS", ob.id, bankTx.id],
          sourceSystem: ob.provenance.sourceSystem,
          sourceFormat: ob.provenance.sourceFormat,
          lineOrNodeRef: ob.provenance.lineOrNodeRef,
          importedAtIst: nowIst,
          needsCaSignoff: true,
        });

        edges.push({
          id: `edge_${prov.recordFingerprint.slice(0, 16)}`,
          edgeKind: "INVOICE_TO_BANK_NET_TDS",
          leftRefId: ob.id,
          rightRefId: bankTx.id,
          expectedMinor: ob.total,
          actualMinor: bankTx.amount,
          varianceMinor: tdsDeductedMinor,
          status: "MATCHED_NET_OF_TDS",
          provenance: prov,
        });

        const tdsInfo = buildTdsCitationForDate(bankTx.txnDateIst);
        findings.push({
          findingId: `fnd_tds_${prov.recordFingerprint.slice(0, 14)}`,
          leg: "LEG_2_BANK_BOOKS",
          kind: "PAID_NET_OF_TDS",
          currency: ccy,
          amount: bankTx.amount,
          secondaryAmount: tdsDeductedMinor,
          dateIst: bankTx.txnDateIst,
          title: `Paid Net of TDS: ${ob.referenceNo || ob.id} (TDS ${formatMoneyMinorDisplay(tdsDeductedMinor)} deducted)`,
          counterpartyName: ob.partyName || undefined,
          referenceNo: ob.referenceNo,
          matchTier: "PAID_NET_OF_TDS_MATCH",
          suppressOutreach: true,
          suppressionReason: "PAID_NET_OF_TDS",
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          statutoryCitation: tdsInfo.citation,
          taxPeriodLabel: tdsInfo.label,
          evidenceDigestId: buildDigest(["L2_NET_TDS", ob.referenceNo, bankTx.amount.amountMinor, tdsDeductedMinor.amountMinor]),
          leftRecordId: ob.id,
          rightRecordId: bankTx.id,
        });
      } else {
        acc.bookBankMatched = addToBucket(acc.bookBankMatched, bankTx.amount);
        if (includeMatchedFindings) {
          findings.push({
            findingId: `fnd_l2_ok_${computeRecordFingerprint([ob.id, bankTx.id])}`,
            leg: "LEG_2_BANK_BOOKS",
            kind: "BOOK_BANK_MATCHED",
            currency: ccy,
            amount: bankTx.amount,
            dateIst: bankTx.txnDateIst,
            title: `Matched Bank <-> Books (${ob.referenceNo || ob.docKind})`,
            counterpartyName: ob.partyName || undefined,
            referenceNo: ob.referenceNo,
            matchTier,
            suppressOutreach: true,
            suppressionReason: "INTERNAL_TRANSFER",
            needsCaSignoff: false,
            evidenceDigestId: buildDigest(["L2_OK", ob.id, bankTx.id, bankTx.amount.amountMinor]),
            leftRecordId: ob.id,
            rightRecordId: bankTx.id,
          });
        }
      }
    } else if (ob.markPaid) {
      // Book explicitly asserts Paid / Payment / Receipt, but ZERO corresponding bank transaction exists
      acc.phantomBookEntries = addToBucket(acc.phantomBookEntries, ob.total);
      findings.push({
        findingId: `fnd_l2_phantom_${computeRecordFingerprint([ob.id, ob.referenceNo])}`,
        leg: "LEG_2_BANK_BOOKS",
        kind: "PHANTOM_BOOK_ENTRY",
        currency: ccy,
        amount: ob.total,
        dateIst: ob.dateIst,
        title: `Phantom book entry: marked paid in books (${ob.referenceNo}) but missing in bank`,
        counterpartyName: ob.partyName || undefined,
        referenceNo: ob.referenceNo,
        suppressOutreach: true,
        suppressionReason: "INTERNAL_TRANSFER",
        needsCaSignoff: false,
        evidenceDigestId: buildDigest(["L2_PHANTOM", ob.id, ob.total.amountMinor]),
        leftRecordId: ob.id,
      });
    }
  }

  // Flag Unbooked Bank Transactions (excluding transfer/reversal hints & tracking Leg 2 bank conservation)
  const leg2BankTotalByCcy = new Map<string, MoneyMinor>();
  const leg2BankMatchedAmtByCcy = new Map<string, MoneyMinor>();
  const leg2TransferIgnoredByCcy = new Map<string, MoneyMinor>();

  for (let i = 0; i < bankTxs.length; i += 1) {
    const bt = bankTxs[i]!;
    const ccy = bt.amount.currency;
    const acc = getOrCreateAccumulator(accMap, ccy);
    leg2BankTotalByCcy.set(ccy, addToBucket(leg2BankTotalByCcy.get(ccy) ?? zeroMoneyMinor(ccy), bt.amount));

    if (matchedLeg2BankIdx.has(i)) {
      leg2BankMatchedAmtByCcy.set(ccy, addToBucket(leg2BankMatchedAmtByCcy.get(ccy) ?? zeroMoneyMinor(ccy), bt.amount));
      continue;
    }

    if (bt.isTransferOrReversalHint) {
      leg2TransferIgnoredByCcy.set(ccy, addToBucket(leg2TransferIgnoredByCcy.get(ccy) ?? zeroMoneyMinor(ccy), bt.amount));
      continue;
    }

    if (bt.direction === "CREDIT") {
      acc.unbookedBankInflows = addToBucket(acc.unbookedBankInflows, bt.amount);
    } else {
      acc.unbookedBankOutflows = addToBucket(acc.unbookedBankOutflows, bt.amount);
    }

    findings.push({
      findingId: `fnd_l2_unbooked_${computeRecordFingerprint([bt.id, bt.txnDateIst, bt.amount.amountMinor])}`,
      leg: "LEG_2_BANK_BOOKS",
      kind: "UNBOOKED_BANK_TRANSACTION",
      currency: ccy,
      amount: bt.amount,
      dateIst: bt.txnDateIst,
      title: `Unbooked bank ${bt.direction === "CREDIT" ? "receipt" : "expense"} (${formatMoneyMinorDisplay(bt.amount)}) missing from books`,
      counterpartyName: bt.counterpartyName,
      referenceNo: bt.utrOrEndToEndId || bt.referenceNo,
      suppressOutreach: true,
      suppressionReason: "INTERNAL_TRANSFER",
      needsCaSignoff: false,
      evidenceDigestId: buildDigest(["L2_UNBOOKED", bt.id, bt.amount.amountMinor]),
      rightRecordId: bt.id,
    });
  }

  for (const [ccy, totalBankAmt] of leg2BankTotalByCcy.entries()) {
    const acc = getOrCreateAccumulator(accMap, ccy);
    const matchedBankAmt = leg2BankMatchedAmtByCcy.get(ccy) ?? zeroMoneyMinor(ccy);
    const xferIgnoredAmt = leg2TransferIgnoredByCcy.get(ccy) ?? zeroMoneyMinor(ccy);
    const reconciledSum = addMoneyMinor(
      addMoneyMinor(matchedBankAmt, acc.unbookedBankInflows),
      addMoneyMinor(acc.unbookedBankOutflows, xferIgnoredAmt)
    );
    conservationChecks.push(
      buildConservationCheck({
        checkId: `CONSERVE_LEG2_BANK_${ccy}`,
        label: `Leg 2 (${ccy}) Bank Ledger = Matched + Unbooked + Contra/Reversal`,
        expected: totalBankAmt,
        actual: reconciledSum,
        details: "Bank <-> Accounting Books minor-unit conservation",
      })
    );
  }

  // =========================================================================
  // LEG 3: Accounting Books <-> Tax Portals (GSTR-2B, Post-Apr 2026 IMS, Form 168 / 26AS)
  // =========================================================================
  const portalGstRecords = taxRecords.filter((t) => t.regime === "GST");
  const portalTdsRecords = taxRecords.filter((t) => t.regime === "TDS");

  // Index GST portal records by (supplierGstin:invNo) and fallback (invNo)
  const gstPortalByKey = new Map<string, CanonicalTaxRecord[]>();
  const gstPortalByInvOnly = new Map<string, CanonicalTaxRecord[]>();
  const matchedPortalGstIds = new Set<string>();

  for (const tr of portalGstRecords) {
    const invKey = normRef(tr.invoiceOrChallanNo);
    const gstinKey = normRef(tr.supplierGstin);
    if (gstinKey && invKey) {
      const k = `${gstinKey}:${invKey}`;
      const arr = gstPortalByKey.get(k);
      if (arr) arr.push(tr);
      else gstPortalByKey.set(k, [tr]);
    }
    if (invKey) {
      const arr = gstPortalByInvOnly.get(invKey);
      if (arr) arr.push(tr);
      else gstPortalByInvOnly.set(invKey, [tr]);
    }
  }

  const purchaseObligations = bookObligations.filter((o) => o.docKind === "PURCHASE");
  for (const ob of purchaseObligations) {
    const ccy = ob.total.currency;
    const acc = getOrCreateAccumulator(accMap, ccy);

    // Priority suppression checks BEFORE portal comparison
    if (ob.isBlockedSec17_5) {
      const blockedAmt = ob.tax.amountMinor > 0n ? ob.tax : ob.total;
      acc.gstSec17_5Blocked = addToBucket(acc.gstSec17_5Blocked, blockedAmt);
      findings.push({
        findingId: `fnd_l3_175_${computeRecordFingerprint([ob.id, ob.referenceNo])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "SEC_17_5_BLOCKED",
        currency: ccy,
        amount: blockedAmt,
        dateIst: ob.dateIst,
        title: `Ineligible GST ITC blocked under Sec 17(5): ${ob.partyName || ob.referenceNo}`,
        counterpartyName: ob.partyName || undefined,
        referenceNo: ob.referenceNo,
        gstinOrTan: ob.sellerGstin,
        suppressOutreach: true,
        suppressionReason: "SEC_17_5_BLOCKED",
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: STATUTORY_CITATIONS.GST_SEC_17_5,
        evidenceDigestId: buildDigest(["L3_17_5", ob.id, blockedAmt.amountMinor]),
        leftRecordId: ob.id,
      });
      continue;
    }

    if (ob.isForeignRcm) {
      const rcmTaxAmt =
        ob.tax.amountMinor > 0n
          ? ob.tax
          : createMoneyMinor(mulPercentHalfUp(ob.taxable.amountMinor, 18n), ccy);
      acc.foreignSaasRcmLiability = addToBucket(acc.foreignSaasRcmLiability, rcmTaxAmt);
      findings.push({
        findingId: `fnd_l3_rcm_${computeRecordFingerprint([ob.id, ob.referenceNo])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "FOREIGN_SAAS_RCM_UNBOOKED",
        currency: ccy,
        amount: rcmTaxAmt,
        secondaryAmount: ob.taxable,
        dateIst: ob.dateIst,
        title: `Foreign SaaS / Import of Services RCM (OUTSIDE_IMS_SCOPE): ${ob.partyName || ob.referenceNo}`,
        counterpartyName: ob.partyName || undefined,
        referenceNo: ob.referenceNo,
        suppressOutreach: true,
        suppressionReason: "IMPORT_OF_SERVICES_RCM",
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: `${STATUTORY_CITATIONS.IGST_IMPORT_RCM} (OUTSIDE_IMS_SCOPE)`,
        evidenceDigestId: buildDigest(["L3_RCM", ob.id, rcmTaxAmt.amountMinor]),
        leftRecordId: ob.id,
      });
      continue;
    }

    if (!ob.isGstB2B || ob.tax.amountMinor <= 0n) continue;

    const invKey = normRef(ob.referenceNo);
    const gstinKey = normRef(ob.sellerGstin);
    const portalHit =
      (gstinKey && invKey ? gstPortalByKey.get(`${gstinKey}:${invKey}`)?.[0] : undefined) ??
      (invKey ? gstPortalByInvOnly.get(invKey)?.[0] : undefined);

    if (portalHit) {
      matchedPortalGstIds.add(portalHit.id);
      if (portalHit.itcEligibility === "SEC_17_5_BLOCKED") {
        acc.gstSec17_5Blocked = addToBucket(acc.gstSec17_5Blocked, portalHit.totalTax);
        findings.push({
          findingId: `fnd_l3_p175_${computeRecordFingerprint([ob.id, portalHit.id])}`,
          leg: "LEG_3_BOOKS_TAX_PORTAL",
          kind: "SEC_17_5_BLOCKED",
          currency: ccy,
          amount: portalHit.totalTax,
          dateIst: ob.dateIst,
          title: `GSTR-2B / IMS marks Sec 17(5) blocked ITC on ${ob.referenceNo}`,
          counterpartyName: ob.partyName || undefined,
          referenceNo: ob.referenceNo,
          gstinOrTan: portalHit.supplierGstin || ob.sellerGstin,
          suppressOutreach: true,
          suppressionReason: "SEC_17_5_BLOCKED",
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          statutoryCitation: STATUTORY_CITATIONS.GST_SEC_17_5,
          evidenceDigestId: buildDigest(["L3_P175", ob.id, portalHit.id, portalHit.totalTax.amountMinor]),
          leftRecordId: ob.id,
          rightRecordId: portalHit.id,
        });
        continue;
      }

      if (portalHit.imsAction === "PENDING" || portalHit.imsAction === "REJECT") {
        const dayOfMonth = Number.parseInt(nowIst.slice(8, 10) || "1", 10);
        const recomputeRequired = portalHit.recomputeRequired || dayOfMonth > 14;
        acc.gstImsBlockedOrPending = addToBucket(acc.gstImsBlockedOrPending, ob.tax);
        findings.push({
          findingId: `fnd_l3_ims_${computeRecordFingerprint([ob.id, portalHit.id])}`,
          leg: "LEG_3_BOOKS_TAX_PORTAL",
          kind: "IMS_ACTION_BLOCKING_ITC",
          currency: ccy,
          amount: ob.tax,
          dateIst: ob.dateIst,
          title: `IMS status ${portalHit.imsAction} blocking ITC on ${ob.referenceNo}${recomputeRequired ? " (post-14th Recompute required)" : ""}`,
          counterpartyName: ob.partyName || undefined,
          referenceNo: ob.referenceNo,
          gstinOrTan: portalHit.supplierGstin || ob.sellerGstin,
          suppressOutreach: true,
          suppressionReason: "INTERNAL_TRANSFER",
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          recomputeRequired,
          statutoryCitation: STATUTORY_CITATIONS.GST_IMS_SCOPE,
          evidenceDigestId: buildDigest(["L3_IMS", ob.id, portalHit.id, ob.tax.amountMinor]),
          leftRecordId: ob.id,
          rightRecordId: portalHit.id,
        });
        continue;
      }

      const taxDiff = absMoneyMinor(subMoneyMinor(ob.tax, portalHit.totalTax));
      if (taxDiff.amountMinor === 0n) {
        acc.matchedCleanlyCount += 1;
        acc.gstItcMatched = addToBucket(acc.gstItcMatched, ob.tax);
        if (includeMatchedFindings) {
          findings.push({
            findingId: `fnd_l3_ok_${computeRecordFingerprint([ob.id, portalHit.id])}`,
            leg: "LEG_3_BOOKS_TAX_PORTAL",
            kind: "GST_ITC_MATCHED",
            currency: ccy,
            amount: ob.tax,
            dateIst: ob.dateIst,
            title: `GSTR-2B / IMS ITC matched exactly for ${ob.referenceNo}`,
            referenceNo: ob.referenceNo,
            gstinOrTan: portalHit.supplierGstin || ob.sellerGstin,
            suppressOutreach: true,
            suppressionReason: "INTERNAL_TRANSFER",
            needsCaSignoff: true,
            caNotice: CA_SIGNOFF_NOTICE,
            statutoryCitation: STATUTORY_CITATIONS.GST_SEC_16_2_AA,
            evidenceDigestId: buildDigest(["L3_OK", ob.id, portalHit.id, ob.tax.amountMinor]),
            leftRecordId: ob.id,
            rightRecordId: portalHit.id,
          });
        }
      } else if (taxDiff.amountMinor <= gstTolMinor) {
        acc.matchedCleanlyCount += 1;
        acc.gstItcMatched = addToBucket(acc.gstItcMatched, portalHit.totalTax);
        findings.push({
          findingId: `fnd_l3_rnd_${computeRecordFingerprint([ob.id, portalHit.id])}`,
          leg: "LEG_3_BOOKS_TAX_PORTAL",
          kind: "GST_ITC_MATCHED_WITH_ROUNDING_DIFF",
          currency: ccy,
          amount: portalHit.totalTax,
          secondaryAmount: taxDiff,
          dateIst: ob.dateIst,
          title: `GSTR-2B ITC matched within rounding diff (${formatMoneyMinorDisplay(taxDiff)}) for ${ob.referenceNo}`,
          referenceNo: ob.referenceNo,
          gstinOrTan: portalHit.supplierGstin || ob.sellerGstin,
          suppressOutreach: true,
          suppressionReason: "INTERNAL_TRANSFER",
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          statutoryCitation: STATUTORY_CITATIONS.GST_SEC_16_2_AA,
          evidenceDigestId: buildDigest(["L3_RND", ob.id, portalHit.id, taxDiff.amountMinor]),
          leftRecordId: ob.id,
          rightRecordId: portalHit.id,
        });
      } else {
        acc.gstItcAtRiskMissingGstr2b = addToBucket(acc.gstItcAtRiskMissingGstr2b, taxDiff);
        findings.push({
          findingId: `fnd_l3_gap_${computeRecordFingerprint([ob.id, portalHit.id])}`,
          leg: "LEG_3_BOOKS_TAX_PORTAL",
          kind: "BOOKS_ITC_MISSING_IN_GSTR2B",
          currency: ccy,
          amount: taxDiff,
          dateIst: ob.dateIst,
          title: `Book vs GSTR-2B ITC gap on ${ob.referenceNo}`,
          counterpartyName: ob.partyName || undefined,
          referenceNo: ob.referenceNo,
          gstinOrTan: portalHit.supplierGstin || ob.sellerGstin,
          suppressOutreach: ob.isDisputed || ob.isDoNotChase,
          ...(ob.isDisputed ? { suppressionReason: "DISPUTED" as const } : ob.isDoNotChase ? { suppressionReason: "DO_NOT_CHASE" as const } : {}),
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          statutoryCitation: STATUTORY_CITATIONS.GST_SEC_16_2_AA,
          evidenceDigestId: buildDigest(["L3_GAP", ob.id, portalHit.id, taxDiff.amountMinor]),
          leftRecordId: ob.id,
          rightRecordId: portalHit.id,
        });
      }
    } else if (portalGstRecords.length > 0) {
      // Missing from GSTR-2B / IMS when GST portal files are present
      acc.gstItcAtRiskMissingGstr2b = addToBucket(acc.gstItcAtRiskMissingGstr2b, ob.tax);
      findings.push({
        findingId: `fnd_l3_miss2b_${computeRecordFingerprint([ob.id, ob.referenceNo])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "BOOKS_ITC_MISSING_IN_GSTR2B",
        currency: ccy,
        amount: ob.tax,
        dateIst: ob.dateIst,
        title: `Books invoice ${ob.referenceNo} missing in GSTR-2B / IMS`,
        counterpartyName: ob.partyName || undefined,
        referenceNo: ob.referenceNo,
        gstinOrTan: ob.sellerGstin,
        suppressOutreach: ob.isDisputed || ob.isDoNotChase,
        ...(ob.isDisputed ? { suppressionReason: "DISPUTED" as const } : ob.isDoNotChase ? { suppressionReason: "DO_NOT_CHASE" as const } : {}),
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: STATUTORY_CITATIONS.GST_SEC_16_2_AA,
        evidenceDigestId: buildDigest(["L3_MISS2B", ob.id, ob.tax.amountMinor]),
        leftRecordId: ob.id,
      });
    }
  }

  // Handle unmatched portal GST records (e.g., standalone GSTR-2B Sec 17(5) / IMS pending / RCM outside-IMS)
  for (const tr of portalGstRecords) {
    if (matchedPortalGstIds.has(tr.id)) continue;
    const ccy = tr.totalTax.currency;
    const acc = getOrCreateAccumulator(accMap, ccy);

    if (tr.rcmApplicable || tr.itcEligibility === "OUTSIDE_IMS_SCOPE") {
      acc.foreignSaasRcmLiability = addToBucket(acc.foreignSaasRcmLiability, tr.totalTax);
      findings.push({
        findingId: `fnd_l3_pt_rcm_${computeRecordFingerprint([tr.id, tr.invoiceOrChallanNo])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "FOREIGN_SAAS_RCM_UNBOOKED",
        currency: ccy,
        amount: tr.totalTax,
        dateIst: tr.docDateIst || nowIst,
        title: `Portal RCM / Import of Services (OUTSIDE_IMS_SCOPE): ${tr.invoiceOrChallanNo || tr.id}`,
        referenceNo: tr.invoiceOrChallanNo,
        gstinOrTan: tr.supplierGstin,
        suppressOutreach: true,
        suppressionReason: "IMPORT_OF_SERVICES_RCM",
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: `${STATUTORY_CITATIONS.IGST_IMPORT_RCM} (OUTSIDE_IMS_SCOPE)`,
        evidenceDigestId: buildDigest(["L3_PT_RCM", tr.id, tr.totalTax.amountMinor]),
        rightRecordId: tr.id,
      });
    } else if (tr.itcEligibility === "SEC_17_5_BLOCKED") {
      acc.gstSec17_5Blocked = addToBucket(acc.gstSec17_5Blocked, tr.totalTax);
      findings.push({
        findingId: `fnd_l3_pt_175_${computeRecordFingerprint([tr.id, tr.invoiceOrChallanNo])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "SEC_17_5_BLOCKED",
        currency: ccy,
        amount: tr.totalTax,
        dateIst: tr.docDateIst || nowIst,
        title: `GSTR-2B blocked ITC under Sec 17(5): ${tr.invoiceOrChallanNo || tr.id}`,
        referenceNo: tr.invoiceOrChallanNo,
        gstinOrTan: tr.supplierGstin,
        suppressOutreach: true,
        suppressionReason: "SEC_17_5_BLOCKED",
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: STATUTORY_CITATIONS.GST_SEC_17_5,
        evidenceDigestId: buildDigest(["L3_PT_175", tr.id, tr.totalTax.amountMinor]),
        rightRecordId: tr.id,
      });
    } else if (tr.imsAction === "PENDING" || tr.imsAction === "REJECT") {
      acc.gstImsBlockedOrPending = addToBucket(acc.gstImsBlockedOrPending, tr.totalTax);
      findings.push({
        findingId: `fnd_l3_pt_ims_${computeRecordFingerprint([tr.id, tr.invoiceOrChallanNo])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "IMS_ACTION_BLOCKING_ITC",
        currency: ccy,
        amount: tr.totalTax,
        dateIst: tr.docDateIst || nowIst,
        title: `IMS ${tr.imsAction} holding ITC for ${tr.invoiceOrChallanNo || tr.id}`,
        referenceNo: tr.invoiceOrChallanNo,
        gstinOrTan: tr.supplierGstin,
        suppressOutreach: true,
        suppressionReason: "INTERNAL_TRANSFER",
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        recomputeRequired: tr.recomputeRequired || Number.parseInt(nowIst.slice(8, 10) || "1", 10) > 14,
        statutoryCitation: STATUTORY_CITATIONS.GST_IMS_SCOPE,
        evidenceDigestId: buildDigest(["L3_PT_IMS", tr.id, tr.totalTax.amountMinor]),
        rightRecordId: tr.id,
      });
    }
  }

  // Leg 3B: TDS Books / Net-of-TDS Realized Deductions <-> Form 168 (on/after 2026-04-01) or Form 26AS (<= 2026-03-31)
  const tdsPortalByRef = new Map<string, CanonicalTaxRecord[]>();
  const tdsPortalByAmt = new Map<string, CanonicalTaxRecord[]>();
  const consumedPortalTds = new Set<string>();

  for (const tr of portalTdsRecords) {
    const tdsMoney = tr.tdsAmount ?? tr.totalTax;
    const ccy = tdsMoney.currency;
    const invKey = normRef(tr.invoiceOrChallanNo);
    if (invKey) {
      const list = tdsPortalByRef.get(`${ccy}:${invKey}`);
      if (list) list.push(tr);
      else tdsPortalByRef.set(`${ccy}:${invKey}`, [tr]);
    }
    const amtKey = `${ccy}:${tdsMoney.amountMinor.toString()}`;
    const amtList = tdsPortalByAmt.get(amtKey);
    if (amtList) amtList.push(tr);
    else tdsPortalByAmt.set(amtKey, [tr]);
  }

  for (const item of realizedTdsReceivables) {
    const ccy = item.tdsDeducted.currency;
    const acc = getOrCreateAccumulator(accMap, ccy);
    const refK = normRef(item.ob.referenceNo);
    let portalMatch: CanonicalTaxRecord | undefined;

    if (refK) {
      const cands = tdsPortalByRef.get(`${ccy}:${refK}`) ?? [];
      portalMatch = cands.find((c) => !consumedPortalTds.has(c.id));
    }
    if (!portalMatch) {
      const amtCands = tdsPortalByAmt.get(`${ccy}:${item.tdsDeducted.amountMinor.toString()}`) ?? [];
      portalMatch = amtCands.find((c) => !consumedPortalTds.has(c.id));
    }

    const effDate = item.ob.dateIst;
    const tdsInfo = buildTdsCitationForDate(effDate);

    if (portalMatch) {
      consumedPortalTds.add(portalMatch.id);
      const portalAmt = portalMatch.tdsAmount ?? portalMatch.totalTax;
      const diff = absMoneyMinor(subMoneyMinor(item.tdsDeducted, portalAmt));
      if (diff.amountMinor <= tdsTolMinor) {
        acc.tdsMatchedAmount = addToBucket(acc.tdsMatchedAmount, item.tdsDeducted);
        findings.push({
          findingId: `fnd_tds_ok_${computeRecordFingerprint([item.ob.id, portalMatch.id])}`,
          leg: "LEG_3_BOOKS_TAX_PORTAL",
          kind: "TDS_FORM_MATCHED",
          currency: ccy,
          amount: item.tdsDeducted,
          dateIst: effDate,
          title: `TDS credit verified in ${tdsInfo.label} for ${item.ob.referenceNo}`,
          counterpartyName: item.ob.partyName || undefined,
          referenceNo: item.ob.referenceNo,
          gstinOrTan: portalMatch.deductorTan,
          suppressOutreach: true,
          suppressionReason: "PAID_NET_OF_TDS",
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          statutoryCitation: tdsInfo.citation,
          taxPeriodLabel: tdsInfo.label,
          evidenceDigestId: buildDigest(["L3_TDS_OK", item.ob.id, portalMatch.id, item.tdsDeducted.amountMinor]),
          leftRecordId: item.ob.id,
          rightRecordId: portalMatch.id,
        });
      } else {
        acc.tdsShortfallAmount = addToBucket(acc.tdsShortfallAmount, diff);
        findings.push({
          findingId: `fnd_tds_gap_${computeRecordFingerprint([item.ob.id, portalMatch.id])}`,
          leg: "LEG_3_BOOKS_TAX_PORTAL",
          kind: "TDS_PORTAL_SHORTFALL",
          currency: ccy,
          amount: diff,
          dateIst: effDate,
          title: `TDS shortfall vs ${tdsInfo.label} on ${item.ob.referenceNo}`,
          counterpartyName: item.ob.partyName || undefined,
          referenceNo: item.ob.referenceNo,
          gstinOrTan: portalMatch.deductorTan,
          suppressOutreach: false,
          needsCaSignoff: true,
          caNotice: CA_SIGNOFF_NOTICE,
          statutoryCitation: tdsInfo.citation,
          taxPeriodLabel: tdsInfo.label,
          evidenceDigestId: buildDigest(["L3_TDS_GAP", item.ob.id, portalMatch.id, diff.amountMinor]),
          leftRecordId: item.ob.id,
          rightRecordId: portalMatch.id,
        });
      }
    } else if (portalTdsRecords.length > 0) {
      acc.tdsShortfallAmount = addToBucket(acc.tdsShortfallAmount, item.tdsDeducted);
      findings.push({
        findingId: `fnd_tds_miss_${computeRecordFingerprint([item.ob.id, item.tdsDeducted.amountMinor])}`,
        leg: "LEG_3_BOOKS_TAX_PORTAL",
        kind: "TDS_PORTAL_SHORTFALL",
        currency: ccy,
        amount: item.tdsDeducted,
        dateIst: effDate,
        title: `Deducted TDS missing in ${tdsInfo.label} for ${item.ob.referenceNo}`,
        counterpartyName: item.ob.partyName || undefined,
        referenceNo: item.ob.referenceNo,
        suppressOutreach: false,
        needsCaSignoff: true,
        caNotice: CA_SIGNOFF_NOTICE,
        statutoryCitation: tdsInfo.citation,
        taxPeriodLabel: tdsInfo.label,
        evidenceDigestId: buildDigest(["L3_TDS_MISS", item.ob.id, item.tdsDeducted.amountMinor]),
        leftRecordId: item.ob.id,
      });
    }
  }

  const bucketsByCurrency: Record<string, ThreeWayCurrencyBuckets> = {};
  const currencyList = [...accMap.keys()].sort();
  for (const ccy of currencyList) {
    const a = accMap.get(ccy)!;
    bucketsByCurrency[ccy] = { ...a };
  }

  const conservationPassed = conservationChecks.every((c) => c.passed);
  const elapsedMs = Number((performance.now() - t0).toFixed(2));

  return {
    reportVersion: "1.0",
    generatedAtIst: nowIst,
    dedupedInputRecordsCount,
    totalInputRecordsCount,
    currencyList,
    bucketsByCurrency,
    edges,
    findings,
    conservationChecks,
    conservationPassed,
    elapsedMs,
    needsCaSignoff: true,
    caNotice: CA_SIGNOFF_NOTICE,
    antiInflationNotice:
      "Each exception bucket and ISO-4217 currency is mathematically separated and never combined into an artificial total.",
  };
}
