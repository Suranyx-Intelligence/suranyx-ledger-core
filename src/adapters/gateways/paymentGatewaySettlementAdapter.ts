/**
 * @suranyx/ledger-core — Payment Gateway Settlement Adapter
 *
 * Covers Razorpay Settlement CSV, Cashfree Settlement CSV, and Stripe Balance/Payout CSV.
 * Verifies grossMinor - gatewayFeeMinor - taxOnFeeMinor === netSettlementMinor to exact minor units,
 * preserves multi-currency settlement/presentment amounts, and flags INR 18% GST ITC on fees for CA review.
 */

import {
  createEmptyBundleDraft,
  finalizeIngestionBundle,
  parseOptionalMoney,
  registerCounterparty,
} from "../../cfir/bundleBuilder.js";
import {
  absMoneyMinor,
  addMoneyMinor,
  formatMoneyMinorDisplay,
  normalizeCurrencyCode,
  subMoneyMinor,
  zeroMoneyMinor,
} from "../../cfir/moneyMinor.js";
import {
  CA_SIGNOFF_NOTICE,
  buildBundleFigureEvidence,
  buildConservationCheck,
  makeProvenanceEnvelope,
  normalizeDateToIstIso,
} from "../../cfir/provenance.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  DocumentAdapter,
} from "../../cfir/types.js";
import {
  buildHeaderIndex,
  locateCsvHeaderAndRows,
  pickRowCell,
} from "../../parsers/safeTextParsers.js";

export const paymentGatewaySettlementAdapter: DocumentAdapter = {
  id: "payment-gateway-settlement-adapter",
  supportedFormats: [
    "RAZORPAY_SETTLEMENT_CSV",
    "CASHFREE_SETTLEMENT_CSV",
    "STRIPE_SETTLEMENT_CSV",
  ],

  parse(decodedText: string, ctx: AdapterParseContext): CanonicalIngestionBundle {
    const draft = createEmptyBundleDraft();
    const gateway: "RAZORPAY" | "CASHFREE" | "STRIPE" =
      ctx.profile.format === "RAZORPAY_SETTLEMENT_CSV"
        ? "RAZORPAY"
        : ctx.profile.format === "CASHFREE_SETTLEMENT_CSV"
          ? "CASHFREE"
          : "STRIPE";

    const defaultCcy = normalizeCurrencyCode(
      ctx.defaultCurrency ?? (gateway === "STRIPE" ? "USD" : "INR")
    );

    const grid = locateCsvHeaderAndRows(decodedText, [
      "settlement_id",
      "settlement id",
      "balance_transaction_id",
      "gross",
      "amount",
      "fee",
      "tax",
      "service_charge",
      "service_tax",
      "net",
      "settlement_amount",
    ]);
    const hMap = buildHeaderIndex(grid.headers);

    registerCounterparty(draft, ctx, gateway, {
      name: `${gateway} Payments`,
      role: "GATEWAY",
      lineOrNodeRef: "header:1",
    });

    const netTotalsByCcy = new Map<string, { expected: ReturnType<typeof zeroMoneyMinor>; actual: ReturnType<typeof zeroMoneyMinor> }>();
    let totalTaxOnFeesInr = zeroMoneyMinor("INR");

    grid.rows.forEach((row, idx) => {
      const lineRef = `row:${idx + 2}`;
      const ccy = normalizeCurrencyCode(
        pickRowCell(row, hMap, ["currency", "settlement_currency"]) || defaultCcy
      );

      const settlementId =
        pickRowCell(row, hMap, ["settlement_id", "settlement id", "automatic_payout_id", "payout_id"]) ||
        `${gateway}-STL-${idx + 1}`;
      const paymentId =
        pickRowCell(row, hMap, ["entity_id", "payment_id", "cf_payment_id", "balance_transaction_id", "source_id", "id"]) ||
        undefined;

      const rawDate = pickRowCell(row, hMap, [
        "settled_at",
        "settlement_date",
        "created_at",
        "created",
        "created_utc",
        "date",
      ]);
      const settledDateIst = normalizeDateToIstIso(rawDate) ?? ctx.importedAtIst.slice(0, 10);

      const rawGrossParsed = parseOptionalMoney(
        pickRowCell(row, hMap, ["gross", "amount", "transaction_amount", "credit"]),
        ccy
      );
      // Preserve sign on negative Stripe refunds/payouts so amount - fee - tax === net holds.
      const grossAmt =
        gateway === "STRIPE" && rawGrossParsed.amountMinor < 0n
          ? rawGrossParsed
          : absMoneyMinor(rawGrossParsed);
      const feeAmt = absMoneyMinor(
        parseOptionalMoney(
          pickRowCell(row, hMap, ["fee", "fee (exclusive tax)", "service_charge", "service charge", "gateway_fee"]),
          ccy
        )
      );
      const taxAmt = absMoneyMinor(
        parseOptionalMoney(
          pickRowCell(row, hMap, ["tax", "service_tax", "service tax", "fee_tax", "gst"]),
          ccy
        )
      );

      const rawNet = pickRowCell(row, hMap, ["net", "settled_amount", "settled amount", "settlement_amount", "net_amount", "payout_amount"]);
      const computedNet = subMoneyMinor(subMoneyMinor(grossAmt, feeAmt), taxAmt);
      const statedNet = rawNet ? parseOptionalMoney(rawNet, ccy) : computedNet;

      const conserves = computedNet.amountMinor === statedNet.amountMinor;
      if (!conserves) {
        draft.diagnostics.push({
          code: `${gateway}_SETTLEMENT_DRIFT`,
          severity: "ERROR",
          message: `${settlementId}/${paymentId ?? idx + 1}: gross (${formatMoneyMinorDisplay(grossAmt)}) - fee (${formatMoneyMinorDisplay(feeAmt)}) - tax (${formatMoneyMinorDisplay(taxAmt)}) = ${formatMoneyMinorDisplay(computedNet)} !== net (${formatMoneyMinorDisplay(statedNet)}).`,
          lineOrNodeRef: lineRef,
          needsCaSignoff: true,
        });
      }

      const gstItcOnFeeClaimable = ccy === "INR" && taxAmt.amountMinor > 0n;
      if (gstItcOnFeeClaimable) {
        totalTaxOnFeesInr = addMoneyMinor(totalTaxOnFeesInr, taxAmt);
      }

      // Optional presentment amount (Stripe multi-currency presentment vs settlement)
      const presCcyRaw = pickRowCell(row, hMap, ["customer_facing_currency", "presentment_currency"]);
      const presAmtRaw = pickRowCell(row, hMap, ["customer_facing_amount", "presentment_amount"]);
      const presentmentAmount =
        presCcyRaw && presAmtRaw
          ? absMoneyMinor(parseOptionalMoney(presAmtRaw, normalizeCurrencyCode(presCcyRaw)))
          : undefined;

      let bucket = netTotalsByCcy.get(ccy);
      if (!bucket) {
        bucket = { expected: zeroMoneyMinor(ccy), actual: zeroMoneyMinor(ccy) };
        netTotalsByCcy.set(ccy, bucket);
      }
      bucket.expected = addMoneyMinor(bucket.expected, computedNet);
      bucket.actual = addMoneyMinor(bucket.actual, statedNet);

      const prov = makeProvenanceEnvelope({
        fileSha256: ctx.fileSha256,
        fingerprintParts: ["gateway_stl", gateway, settlementId, paymentId ?? idx, grossAmt.amountMinor, statedNet.amountMinor],
        sourceSystem: gateway,
        sourceFormat: ctx.profile.format,
        sourceRecordId: paymentId ?? settlementId,
        lineOrNodeRef: lineRef,
        importedAtIst: ctx.importedAtIst,
        statutoryFlags: gstItcOnFeeClaimable ? ["GST_ITC_ON_GATEWAY_FEE", CA_SIGNOFF_NOTICE] : [],
        needsCaSignoff: gstItcOnFeeClaimable || !conserves,
      });

      draft.paymentSettlements.push({
        id: `stl_${prov.recordFingerprint.slice(0, 16)}`,
        gateway,
        settlementId,
        ...(paymentId ? { paymentOrChargeId: paymentId } : {}),
        settledDateIst,
        grossAmount: grossAmt,
        gatewayFee: feeAmt,
        taxOnFee: taxAmt,
        netSettlement: statedNet,
        conservesGrossMinusFeeMinusTax: conserves,
        gstItcOnFeeClaimable,
        ...(gstItcOnFeeClaimable
          ? { feeGstNote: `18% GST on gateway fee (${CA_SIGNOFF_NOTICE})` }
          : {}),
        settlementCurrency: ccy,
        ...(presentmentAmount ? { presentmentAmount } : {}),
        provenance: prov,
      });
    });

    for (const [ccy, totals] of netTotalsByCcy.entries()) {
      draft.conservationChecks.push(
        buildConservationCheck({
          checkId: `${gateway}_SETTLEMENT_CONSERVATION_${ccy}`,
          label: `${gateway} Gross - Fee - Tax === Net (${ccy})`,
          expected: totals.expected,
          actual: totals.actual,
          details: `Verifies aggregate settlement net math in ${ccy}: computed ${formatMoneyMinorDisplay(totals.expected)} vs stated ${formatMoneyMinorDisplay(totals.actual)}.`,
        })
      );

      draft.figureEvidence.push(
        buildBundleFigureEvidence({
          figureKey: `${gateway.toLowerCase()}_net_settlement_${ccy.toLowerCase()}`,
          displayLabel: `${gateway} Net Settlement (${ccy})`,
          totalMoney: totals.actual,
          fileName: ctx.fileName,
          fileSha256: ctx.fileSha256,
          format: ctx.profile.format,
          importedAtIst: ctx.importedAtIst,
          ruleId: `RULE_${gateway}_SETTLEMENT`,
          ruleName: "Payment Gateway Settlement Conservation Law",
          statutorySource: "Payment Aggregator Settlement Reconciliation",
          formula: "sum(gross - fee - taxOnFee) == sum(netSettlement)",
          calculationTrace: `${draft.paymentSettlements.length} rows (${ccy}), net=${formatMoneyMinorDisplay(totals.actual)}${totalTaxOnFeesInr.amountMinor > 0n ? `, fee GST=${formatMoneyMinorDisplay(totalTaxOnFeesInr)} (${CA_SIGNOFF_NOTICE})` : ""}`,
        })
      );
    }

    return finalizeIngestionBundle(ctx, gateway, draft);
  },
};
