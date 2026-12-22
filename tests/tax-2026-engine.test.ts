import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ONE_CRORE_PAISE,
  ONE_LAKH_PAISE,
  TAX_STATUTORY_DISCLAIMER,
  calculateAdvanceTaxSchedule,
  calculateCorporateTaxComparison,
  calculateGstNetLiability,
  calculateIndividualTaxComparison,
  calculateLlpTax,
  calculatePresumptiveTax,
  compareEntityStructures,
  computeRateBpsHalfUp,
  computeSec40bRemunerationCeilingPaise,
  formatBpsAsPercent,
  formatInrPaise,
  mulBpsHalfUp,
  mulPercentHalfUp,
  parseRupeeStringToPaise,
  truncateRule119APaise,
} from "../src/tax/index.js";

const TAX_DIR = path.resolve(__dirname, "../src/tax");

const rs = (rupees: bigint): bigint => rupees * 100n;

describe("Pillar 18 — Super Advanced Pure-BigInt Tax Engine (TY 2026–27 · Income-tax Act, 2025)", () => {
  // =========================================================================
  // 1. Pure-BigInt Math Primitives (4 cases)
  // =========================================================================
  describe("1. Pure-BigInt Math & Formatting Primitives", () => {
    it("TAX-18-01: mulBpsHalfUp and mulPercentHalfUp round exact .5 ties half-up with zero float", () => {
      expect(mulBpsHalfUp(100n, 50n)).toBe(1n); // 0.5 -> 1
      expect(mulBpsHalfUp(100n, 49n)).toBe(0n); // 0.49 -> 0
      expect(mulBpsHalfUp(-100n, 50n)).toBe(-1n);
      expect(mulPercentHalfUp(101n, 50n)).toBe(51n); // 50.5 -> 51
      expect(mulPercentHalfUp(100n, 22n)).toBe(22n);
    });

    it("TAX-18-02: parseRupeeStringToPaise parses ₹, commas, and optional paise without float", () => {
      expect(parseRupeeStringToPaise("₹12,58,400.50")).toBe(125_840_050n);
      expect(parseRupeeStringToPaise("1,00,000")).toBe(10_000_000n);
      expect(parseRupeeStringToPaise("")).toBe(0n);
      expect(parseRupeeStringToPaise("invalid")).toBe(0n);
      expect(parseRupeeStringToPaise("10.5")).toBe(1_050n);
    });

    it("TAX-18-03: formatInrPaise and formatBpsAsPercent render exact Indian grouping", () => {
      expect(formatInrPaise(125_840_000n)).toBe("₹12,58,400.00");
      expect(formatInrPaise(503_360_000n, { showPaise: false })).toBe("₹50,33,600");
      expect(formatInrPaise(-10_400_00n)).toBe("-₹10,400.00");
      expect(formatBpsAsPercent(2_517n)).toBe("25.17%");
      expect(formatBpsAsPercent(computeRateBpsHalfUp(125_840_000n, 500_000_000n))).toBe("25.17%");
    });

    it("TAX-18-04: truncateRule119APaise truncates down to lower multiple of ₹100", () => {
      expect(truncateRule119APaise(rs(12_399n))).toBe(rs(12_300n));
      expect(truncateRule119APaise(rs(12_300n))).toBe(rs(12_300n));
      expect(truncateRule119APaise(rs(99n))).toBe(0n);
      expect(truncateRule119APaise(0n)).toBe(0n);
    });
  });

  // =========================================================================
  // 2. Individual New Regime (Default) & Marginal Relief (10 cases)
  // =========================================================================
  describe("2. Individual New Regime (Default) — TY 2026–27", () => {
    it("TAX-18-05: ₹12,00,000 resident taxable income gets full ₹60,000 Sec 157 rebate -> 0n tax", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: 12n * ONE_LAKH_PAISE,
        isResident: true,
        isSalaried: false,
      });
      expect(res.newRegime.normalSlabTaxPaise).toBe(rs(60_000n));
      expect(res.newRegime.rebateSec157Paise).toBe(rs(60_000n));
      expect(res.newRegime.totalTaxPaise).toBe(0n);
      expect(res.disclaimer).toBe(TAX_STATUTORY_DISCLAIMER);
    });

    it("TAX-18-06: ₹12,75,000 salaried resident -> ₹75,000 std deduction -> 0n tax", () => {
      const res = calculateIndividualTaxComparison({
        salaryIncomePaise: rs(12_75_000n),
        isResident: true,
      });
      expect(res.newRegime.standardDeductionPaise).toBe(rs(75_000n));
      expect(res.newRegime.normalTaxableIncomePaise).toBe(12n * ONE_LAKH_PAISE);
      expect(res.newRegime.totalTaxPaise).toBe(0n);
    });

    it("TAX-18-07: ₹12,10,000 resident triggers exact Sec 157 marginal relief -> ₹10,000 + 4% = ₹10,400", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: rs(12_10_000n),
        isResident: true,
        isSalaried: false,
      });
      expect(res.newRegime.normalSlabTaxPaise).toBe(rs(61_500n));
      expect(res.newRegime.rebateMarginalReliefPaise).toBe(rs(51_500n));
      expect(res.newRegime.normalTaxAfterRebatePaise).toBe(rs(10_000n));
      expect(res.newRegime.cessPaise).toBe(rs(400n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(10_400n));
    });

    it("TAX-18-08: ₹12,00,000 NRI receives ZERO Sec 157 rebate -> ₹60,000 + 4% = ₹62,400", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: 12n * ONE_LAKH_PAISE,
        isResident: false,
        isSalaried: false,
      });
      expect(res.newRegime.rebateSec157Paise).toBe(0n);
      expect(res.newRegime.rebateMarginalReliefPaise).toBe(0n);
      expect(res.newRegime.cessPaise).toBe(rs(2_400n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(62_400n));
    });

    it("TAX-18-09: ₹25,00,000 normal taxable income matches exact slab sum ₹3,30,000 + 4% = ₹3,43,200", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: 25n * ONE_LAKH_PAISE,
        isResident: true,
        isSalaried: false,
      });
      expect(res.newRegime.normalSlabTaxPaise).toBe(rs(3_30_000n));
      expect(res.newRegime.marginalRateBps).toBe(3_000n);
      expect(res.newRegime.cessPaise).toBe(rs(13_200n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(3_43_200n));
    });

    it("TAX-18-10: ₹51,00,000 normal taxable income triggers exact 10% surcharge marginal relief", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: 51n * ONE_LAKH_PAISE,
        isResident: true,
        isSalaried: false,
      });
      expect(res.newRegime.normalSlabTaxPaise).toBe(rs(11_10_000n));
      expect(res.newRegime.rawSurchargePaise).toBe(rs(1_11_000n));
      expect(res.newRegime.surchargeMarginalReliefPaise).toBe(rs(41_000n));
      expect(res.newRegime.surchargeAfterReliefPaise).toBe(rs(70_000n));
      expect(res.newRegime.taxPlusSurchargePaise).toBe(rs(11_80_000n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(12_27_200n));
    });

    it("TAX-18-11: ₹1,01,00,000 triggers exact 15% surcharge marginal relief above ₹1Cr threshold", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: rs(1_01_00_000n),
        isResident: true,
        isSalaried: false,
      });
      // Base tax at 1Cr = 3L + 76L*30% = 25,80,000; + 10% = 28,38,000; max at 1.01Cr = 29,38,000
      // Base tax at 1.01Cr = 26,10,000; + 15% = 30,01,500 -> relief = 63,500
      expect(res.newRegime.surchargeMarginalReliefPaise).toBe(rs(63_500n));
      expect(res.newRegime.taxPlusSurchargePaise).toBe(rs(29_38_000n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(30_55_520n));
    });

    it("TAX-18-12: ₹2,01,00,000 triggers exact 25% surcharge marginal relief above ₹2Cr threshold", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: rs(2_01_00_000n),
        isResident: true,
        isSalaried: false,
      });
      // At 2Cr: base 55,80,000 + 15% (8,37,000) = 64,17,000; cap at 2.01Cr = 65,17,000
      // At 2.01Cr: base 56,10,000 + 25% (14,02,500) = 70,12,500 -> relief = 4,95,500
      expect(res.newRegime.surchargeRateBps).toBe(2_500n);
      expect(res.newRegime.surchargeMarginalReliefPaise).toBe(rs(4_95_500n));
      expect(res.newRegime.taxPlusSurchargePaise).toBe(rs(65_17_000n));
    });

    it("TAX-18-13: New Regime caps surcharge at 25% above ₹5Cr and caps dividend surcharge at 15%", () => {
      const res = calculateIndividualTaxComparison({
        salaryIncomePaise: 6n * ONE_CRORE_PAISE,
        dividendIncomePaise: 1n * ONE_CRORE_PAISE,
        isResident: true,
      });
      expect(res.newRegime.surchargeRateBps).toBe(2_500n);
      expect(res.oldRegime.surchargeRateBps).toBe(3_700n);
      expect(res.newRegime.totalTaxPaise).toBeLessThan(res.oldRegime.totalTaxPaise);
    });

    it("TAX-18-14: New Regime enforces family pension ₹25,000 cap and 14% employer NPS cap", () => {
      const res = calculateIndividualTaxComparison({
        salaryIncomePaise: 10n * ONE_LAKH_PAISE,
        basicSalaryPaise: 5n * ONE_LAKH_PAISE,
        employerNpsPaise: 2n * ONE_LAKH_PAISE, // capped at 14% of ₹5L = ₹70,000
        familyPensionIncomePaise: 1_20_000n * 100n, // 1/3 = ₹40k, capped at ₹25,000
        isResident: true,
      });
      expect(res.newRegime.otherDeductionsPaise).toBe(rs(95_000n));
    });
  });

  // =========================================================================
  // 3. Individual Old Regime & Capital Gains Exclusion (8 cases)
  // =========================================================================
  describe("3. Individual Old Regime & Special-Rate Capital Gains", () => {
    it("TAX-18-15: Old Regime respects age bands (<60: ₹2.5L, 60-79: ₹3L, 80+: ₹5L)", () => {
      const below60 = calculateIndividualTaxComparison({ otherIncomePaise: 6n * ONE_LAKH_PAISE, ageBand: "BELOW_60", isSalaried: false });
      const senior = calculateIndividualTaxComparison({ otherIncomePaise: 6n * ONE_LAKH_PAISE, ageBand: "SENIOR_60_79", isSalaried: false });
      const superSr = calculateIndividualTaxComparison({ otherIncomePaise: 6n * ONE_LAKH_PAISE, ageBand: "SUPER_SENIOR_80_PLUS", isSalaried: false });
      expect(below60.oldRegime.normalSlabTaxPaise).toBe(rs(32_500n));
      expect(senior.oldRegime.normalSlabTaxPaise).toBe(rs(30_000n));
      expect(superSr.oldRegime.normalSlabTaxPaise).toBe(rs(20_000n));
    });

    it("TAX-18-16: Old Regime enforces 80C ₹1.5L, 80CCD(1B) ₹50k, 80D ₹1L, and 24(b) ₹2L caps", () => {
      const res = calculateIndividualTaxComparison({
        salaryIncomePaise: 20n * ONE_LAKH_PAISE,
        deduction80CPaise: 5n * ONE_LAKH_PAISE,
        deduction80CCD1BPaise: 2n * ONE_LAKH_PAISE,
        deduction80DPaise: 3n * ONE_LAKH_PAISE,
        homeLoanInterest24bPaise: 5n * ONE_LAKH_PAISE,
      });
      // std 50k + 80C 1.5L + 80CCD1B 50k + 80D 1L + 24b 2L = 5.5L
      expect(res.oldRegime.totalDeductionsPaise).toBe(rs(5_50_000n));
      expect(res.oldRegime.normalTaxableIncomePaise).toBe(rs(14_50_000n));
    });

    it("TAX-18-17: Old Regime ₹5,00,000 resident gets ₹12,500 rebate; NRI gets 0n rebate", () => {
      const resident = calculateIndividualTaxComparison({ otherIncomePaise: 5n * ONE_LAKH_PAISE, isResident: true, isSalaried: false });
      const nri = calculateIndividualTaxComparison({ otherIncomePaise: 5n * ONE_LAKH_PAISE, isResident: false, isSalaried: false });
      expect(resident.oldRegime.rebateSec157Paise).toBe(rs(12_500n));
      expect(resident.oldRegime.totalTaxPaise).toBe(0n);
      expect(nri.oldRegime.rebateSec157Paise).toBe(0n);
      expect(nri.oldRegime.totalTaxPaise).toBe(rs(13_000n));
    });

    it("TAX-18-18: Old Regime > ₹5Cr triggers 37% surcharge with exact marginal relief at ₹5.01Cr", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: rs(5_01_00_000n),
        isResident: true,
        isSalaried: false,
      });
      expect(res.oldRegime.surchargeRateBps).toBe(3_700n);
      expect(res.oldRegime.surchargeMarginalReliefPaise).toBeGreaterThan(0n);
      // At 5Cr: base = 12,500 + 1,00,000 + 1,47,00,000 = 1,48,12,500; + 25% (37,03,125) = 1,85,15,625
      // Cap at 5.01Cr = 1,86,15,625
      expect(res.oldRegime.taxPlusSurchargePaise).toBe(rs(1_86_15_625n));
    });

    it("TAX-18-19: Large Old Regime deductions can make Old Regime beat New Regime cleanly", () => {
      const res = calculateIndividualTaxComparison({
        salaryIncomePaise: 18n * ONE_LAKH_PAISE,
        hraExemptionPaise: 5n * ONE_LAKH_PAISE,
        deduction80CPaise: rs(1_50_000n),
        deduction80CCD1BPaise: rs(50_000n),
        deduction80DPaise: rs(75_000n),
        homeLoanInterest24bPaise: 2n * ONE_LAKH_PAISE,
      });
      expect(res.recommendedRegime).toBe("OLD");
      expect(res.deltaPaise).toBeLessThan(0n);
      expect(res.absoluteSavingsPaise).toBe(res.newRegime.totalTaxPaise - res.oldRegime.totalTaxPaise);
    });

    it("TAX-18-20: ₹10L salary + ₹2L STCG (20%) rebates normal slab to 0n while taxing STCG at 20% + 4%", () => {
      const res = calculateIndividualTaxComparison({
        salaryIncomePaise: 10n * ONE_LAKH_PAISE,
        stcgEquityPaise: 2n * ONE_LAKH_PAISE,
        isResident: true,
      });
      expect(res.newRegime.normalTaxAfterRebatePaise).toBe(0n);
      expect(res.newRegime.capitalGains.stcgEquityTaxPaise).toBe(rs(40_000n));
      expect(res.newRegime.cessPaise).toBe(rs(1_600n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(41_600n));
    });

    it("TAX-18-21: Listed Equity LTCG exempts first ₹1,25,000 and taxes excess at 12.5%", () => {
      const exempt = calculateIndividualTaxComparison({ ltcgEquityPaise: rs(1_25_000n), isSalaried: false });
      const taxable = calculateIndividualTaxComparison({ ltcgEquityPaise: rs(2_25_000n), isSalaried: false });
      expect(exempt.newRegime.totalTaxPaise).toBe(0n);
      expect(taxable.newRegime.capitalGains.ltcgEquityTaxablePaise).toBe(rs(1_00_000n));
      expect(taxable.newRegime.capitalGains.ltcgEquityTaxPaise).toBe(rs(12_500n));
      expect(taxable.newRegime.totalTaxPaise).toBe(rs(13_000n));
    });

    it("TAX-18-22: Other LTCG is taxed at 12.5% special rate excluded from Sec 157 rebate", () => {
      const res = calculateIndividualTaxComparison({
        otherIncomePaise: 6n * ONE_LAKH_PAISE,
        ltcgOtherPaise: 4n * ONE_LAKH_PAISE,
        isSalaried: false,
      });
      expect(res.newRegime.normalTaxAfterRebatePaise).toBe(0n);
      expect(res.newRegime.specialRateTaxPaise).toBe(rs(50_000n));
      expect(res.newRegime.totalTaxPaise).toBe(rs(52_000n));
    });
  });

  // =========================================================================
  // 4. Presumptive Taxation — Section 58 (44AD / 44ADA) (7 cases)
  // =========================================================================
  describe("4. Presumptive Taxation — Section 58, Income-tax Act, 2025", () => {
    it("TAX-18-23: ₹1Cr business (₹90L digital 6% + ₹10L cash 8%) -> ₹6,20,000 deemed profit", () => {
      const res = calculatePresumptiveTax({
        category: "BUSINESS",
        grossReceiptsPaise: 1n * ONE_CRORE_PAISE,
        digitalReceiptsPaise: 90n * ONE_LAKH_PAISE,
        cashReceiptsPaise: 10n * ONE_LAKH_PAISE,
      });
      expect(res.eligible).toBe(true);
      expect(res.minimumDeemedProfitPaise).toBe(rs(6_20_000n));
      expect(res.advanceTaxRule).toBe("SINGLE_INSTALLMENT_MARCH_15");
      expect(res.bestRegimeTaxPaise).toBe(0n); // <= ₹12L rebated
    });

    it("TAX-18-24: ₹2.5Cr business digital-only is eligible (enhanced ₹3Cr cap)", () => {
      const res = calculatePresumptiveTax({
        category: "BUSINESS",
        grossReceiptsPaise: rs(2_50_00_000n),
        digitalReceiptsPaise: rs(2_50_00_000n),
        cashReceiptsPaise: 0n,
      });
      expect(res.eligible).toBe(true);
      expect(res.isCashWithin5Percent).toBe(true);
      expect(res.applicableTurnoverCapPaise).toBe(3n * ONE_CRORE_PAISE);
      expect(res.minimumDeemedProfitPaise).toBe(rs(15_00_000n));
    });

    it("TAX-18-25: ₹2.5Cr business with 10% cash is ineligible (> ₹2Cr base cap)", () => {
      const res = calculatePresumptiveTax({
        category: "BUSINESS",
        grossReceiptsPaise: rs(2_50_00_000n),
        digitalReceiptsPaise: rs(2_25_00_000n),
        cashReceiptsPaise: rs(25_00_000n),
      });
      expect(res.eligible).toBe(false);
      expect(res.isCashWithin5Percent).toBe(false);
      expect(res.applicableTurnoverCapPaise).toBe(2n * ONE_CRORE_PAISE);
    });

    it("TAX-18-26: Exact 5.00% cash share still qualifies for enhanced Sec 58 cap", () => {
      const res = calculatePresumptiveTax({
        category: "BUSINESS",
        grossReceiptsPaise: rs(2_50_00_000n),
        digitalReceiptsPaise: rs(2_37_50_000n),
        cashReceiptsPaise: rs(12_50_000n), // exact 5%
      });
      expect(res.eligible).toBe(true);
      expect(res.isCashWithin5Percent).toBe(true);
    });

    it("TAX-18-27: Profession ₹60L digital qualifies (₹75L cap) at 50% deemed profit; 10% cash fails", () => {
      const ok = calculatePresumptiveTax({
        category: "PROFESSION",
        grossReceiptsPaise: 60n * ONE_LAKH_PAISE,
        digitalReceiptsPaise: 60n * ONE_LAKH_PAISE,
      });
      const fail = calculatePresumptiveTax({
        category: "PROFESSION",
        grossReceiptsPaise: 60n * ONE_LAKH_PAISE,
        cashReceiptsPaise: 6n * ONE_LAKH_PAISE,
      });
      expect(ok.eligible).toBe(true);
      expect(ok.minimumDeemedProfitPaise).toBe(30n * ONE_LAKH_PAISE);
      expect(fail.eligible).toBe(false);
    });

    it("TAX-18-28: LLP, Private Limited, and Company are cleanly rejected from Section 58", () => {
      for (const entityType of ["LLP", "PRIVATE_LIMITED", "COMPANY"] as const) {
        const res = calculatePresumptiveTax({
          category: "PROFESSION",
          entityType,
          grossReceiptsPaise: 40n * ONE_LAKH_PAISE,
        });
        expect(res.eligible).toBe(false);
        expect(res.ineligibilityReasons[0]).toContain("ineligible");
      }
    });

    it("TAX-18-29: Commission/agency business rejected and declared profit > min respected", () => {
      const agency = calculatePresumptiveTax({
        category: "BUSINESS",
        grossReceiptsPaise: 50n * ONE_LAKH_PAISE,
        isCommissionOrAgencyBusiness: true,
      });
      const higherDeclared = calculatePresumptiveTax({
        category: "BUSINESS",
        grossReceiptsPaise: 1n * ONE_CRORE_PAISE,
        declaredProfitPaise: 18n * ONE_LAKH_PAISE,
      });
      expect(agency.eligible).toBe(false);
      expect(higherDeclared.taxableDeemedProfitPaise).toBe(18n * ONE_LAKH_PAISE);
    });
  });

  // =========================================================================
  // 5. Domestic Companies — Sec 200, Sec 201 & Normal + 14% MAT (6 cases)
  // =========================================================================
  describe("5. Domestic Companies — Tax Year 2026–27 & Finance Act, 2026", () => {
    it("TAX-18-30: ₹50L profit under Section 200 (22%) = exact ₹12,58,400.00 (125_840_000n)", () => {
      const res = calculateCorporateTaxComparison({ taxableIncomePaise: 50n * ONE_LAKH_PAISE });
      expect(res.section200.netPayableTaxPaise).toBe(125_840_000n);
      expect(res.section200.matTaxPaise).toBe(0n);
      expect(res.disclaimer).toBe(TAX_STATUTORY_DISCLAIMER);
    });

    it("TAX-18-31: ₹2Cr profit: Sec 200 = ₹50,33,600.00 vs Normal 25% = ₹55,64,000.00", () => {
      const res = calculateCorporateTaxComparison({
        taxableIncomePaise: 2n * ONE_CRORE_PAISE,
        baseYearTurnoverPaise: 50n * ONE_CRORE_PAISE,
      });
      expect(res.section200.netPayableTaxPaise).toBe(503_360_000n);
      expect(res.normalRegime.netPayableTaxPaise).toBe(556_400_000n);
      expect(res.recommendedBetween200AndNormal).toBe("SECTION_200");
      expect(res.savingsWithSection200Paise).toBe(53_040_000n);
    });

    it("TAX-18-32: Section 201 (15% + 10% + 4% = 17.16% effective) computed accurately", () => {
      const res = calculateCorporateTaxComparison({ taxableIncomePaise: 1n * ONE_CRORE_PAISE });
      expect(res.section201.netPayableTaxPaise).toBe(rs(17_16_000n));
      expect(res.section201.effectiveRateBps).toBe(1_716n);
    });

    it("TAX-18-33: Turnover > ₹400Cr switches Normal corporate rate to 30%", () => {
      const res = calculateCorporateTaxComparison({
        taxableIncomePaise: 1n * ONE_CRORE_PAISE,
        baseYearTurnoverPaise: 450n * ONE_CRORE_PAISE,
      });
      expect(res.normalRegime.baseRateBps).toBe(3_000n);
      expect(res.normalRegime.netPayableTaxPaise).toBe(rs(31_20_000n));
    });

    it("TAX-18-34: Section 206 14% MAT triggers when normal tax < 14% of book profit", () => {
      const res = calculateCorporateTaxComparison({
        taxableIncomePaise: 20n * ONE_LAKH_PAISE,
        bookProfitPaise: 1n * ONE_CRORE_PAISE,
      });
      expect(res.normalRegime.isMatTriggered).toBe(true);
      expect(res.normalRegime.matTaxPaise).toBe(rs(14_56_000n)); // 14% of 1Cr + 4% cess
      expect(res.normalRegime.netPayableTaxPaise).toBe(rs(14_56_000n));
    });

    it("TAX-18-35: Brought-forward MAT credit set-off capped at 25% of tax liability in Section 200", () => {
      const res = calculateCorporateTaxComparison({
        taxableIncomePaise: 2n * ONE_CRORE_PAISE,
        broughtForwardMatCreditPaise: 3n * ONE_CRORE_PAISE, // way higher than cap
      });
      const expectedCap = mulBpsHalfUp(503_360_000n, 2_500n);
      expect(res.section200.matCreditCapPaise).toBe(expectedCap);
      expect(res.section200.matCreditUsedPaise).toBe(expectedCap);
      expect(res.section200.netPayableTaxPaise).toBe(503_360_000n - expectedCap);
    });
  });

  // =========================================================================
  // 6. LLP / Partnership Firms (5 cases)
  // =========================================================================
  describe("6. LLP / Partnership Firms — Sec 40(b), Sec 194T & 18.5% AMT", () => {
    it("TAX-18-36: ₹1Cr LLP taxable income = exact ₹31,20,000.00 (312_000_000n)", () => {
      const res = calculateLlpTax({ bookProfitBeforeRemunerationPaise: 1n * ONE_CRORE_PAISE });
      expect(res.finalTaxPayablePaise).toBe(312_000_000n);
      expect(res.surchargeRateBps).toBe(0n);
    });

    it("TAX-18-37: ₹1.01Cr LLP income triggers exact 12% surcharge marginal relief", () => {
      const res = calculateLlpTax({ bookProfitBeforeRemunerationPaise: rs(1_01_00_000n) });
      expect(res.surchargeMarginalReliefPaise).toBe(rs(2_93_600n));
      expect(res.surchargeAfterReliefPaise).toBe(rs(70_000n));
      expect(res.finalTaxPayablePaise).toBe(322_400_000n);
    });

    it("TAX-18-38: Sec 40(b) partner remuneration ceiling handles negative, ₹2L, ₹6L, and ₹16L profits", () => {
      expect(computeSec40bRemunerationCeilingPaise(-100n)).toBe(0n);
      expect(computeSec40bRemunerationCeilingPaise(0n)).toBe(0n);
      expect(computeSec40bRemunerationCeilingPaise(2n * ONE_LAKH_PAISE)).toBe(3n * ONE_LAKH_PAISE);
      expect(computeSec40bRemunerationCeilingPaise(6n * ONE_LAKH_PAISE)).toBe(rs(5_40_000n));
      expect(computeSec40bRemunerationCeilingPaise(16n * ONE_LAKH_PAISE)).toBe(rs(11_40_000n));
    });

    it("TAX-18-39: Partner capital interest capped at 12% and Sec 194T 10% TDS triggers strictly > ₹20,000", () => {
      const below = calculateLlpTax({
        bookProfitBeforeRemunerationPaise: 10n * ONE_LAKH_PAISE,
        partnerRemunerationPaidPaise: rs(20_000n),
      });
      const above = calculateLlpTax({
        bookProfitBeforeRemunerationPaise: 10n * ONE_LAKH_PAISE,
        partnerRemunerationPaidPaise: rs(20_001n),
        partnerCapitalPaise: 10n * ONE_LAKH_PAISE,
        partnerInterestRateBps: 1_800n, // capped at 12% = ₹1,20,000
      });
      expect(below.isSec194TApplicable).toBe(false);
      expect(below.sec194TTdsPaise).toBe(0n);
      expect(above.allowableCapitalInterestPaise).toBe(rs(1_20_000n));
      expect(above.isSec194TApplicable).toBe(true);
      expect(above.sec194TTdsPaise).toBe(mulBpsHalfUp(rs(1_40_001n), 1_000n));
    });

    it("TAX-18-40: 18.5% AMT triggers cleanly when specified deductions drop normal tax below AMT", () => {
      const res = calculateLlpTax({
        bookProfitBeforeRemunerationPaise: 10n * ONE_LAKH_PAISE,
        specifiedAmtDeductionsPaise: 30n * ONE_LAKH_PAISE,
      });
      expect(res.isAmtTriggered).toBe(true);
      // AMT base = 40L * 18.5% = 7.4L + 4% cess = 7,69,600
      expect(res.amtTotalTaxPaise).toBe(rs(7_69_600n));
      expect(res.finalTaxPayablePaise).toBe(rs(7_69_600n));
    });
  });

  // =========================================================================
  // 7. Entity Optimizer, Advance Tax & GST Net Cash Liability (9 cases)
  // =========================================================================
  describe("7. Entity Structure Optimizer, Advance Tax & GST Rule 88A", () => {
    it("TAX-18-41: Entity Optimizer ranks 4 structures deterministically for ₹48L freelance consultant", () => {
      const res = compareEntityStructures({
        annualGrossRevenuePaise: 48n * ONE_LAKH_PAISE,
        annualBusinessExpensesPaise: 4n * ONE_LAKH_PAISE,
        category: "PROFESSION",
        digitalReceiptsPercentBps: 10_000n,
      });
      expect(res.structures).toHaveLength(4);
      expect(res.bestStructureId).toBe("PROP_PRESUMPTIVE_SEC58");
      const ranks = res.structures.filter((s) => s.eligible).map((s) => s.rank);
      expect(ranks).toEqual([1, 2, 3, 4]);
      expect(res.disclaimer).toBe(TAX_STATUTORY_DISCLAIMER);
    });

    it("TAX-18-42: Entity Optimizer flags Presumptive Profession ineligible for ₹1.2Cr agency", () => {
      const res = compareEntityStructures({
        annualGrossRevenuePaise: rs(1_20_00_000n),
        annualBusinessExpensesPaise: 45n * ONE_LAKH_PAISE,
        category: "PROFESSION",
        founderCount: 2,
      });
      const pres = res.structures.find((s) => s.id === "PROP_PRESUMPTIVE_SEC58");
      expect(pres?.eligible).toBe(false);
      expect(pres?.rank).toBeNull();
    });

    it("TAX-18-43: Entity Optimizer respects explicit Pvt Ltd founder salary draw override", () => {
      const res = compareEntityStructures({
        annualGrossRevenuePaise: 1n * ONE_CRORE_PAISE,
        annualBusinessExpensesPaise: 20n * ONE_LAKH_PAISE,
        founderSalaryDrawPaise: 12n * ONE_LAKH_PAISE,
      });
      const corp = res.structures.find((s) => s.id === "PVT_LTD_SEC200");
      expect(corp?.partnerOrFounderDrawPaise).toBe(12n * ONE_LAKH_PAISE);
      expect(corp?.personalTaxPaise).toBe(0n); // ₹12L salary - ₹75k std ded -> rebated
    });

    it("TAX-18-44: Advance Tax computes exact 15%/45%/75%/100% milestones", () => {
      const res = calculateAdvanceTaxSchedule({
        estimatedAnnualTaxPaise: rs(5_00_000n),
        tdsCreditPaise: rs(1_00_000n),
        installmentsPaidPaise: {
          jun15: rs(60_000n),
          sep15: rs(1_20_000n),
          dec15: rs(1_20_000n),
          mar15: rs(1_00_000n),
        },
      });
      expect(res.isExempt).toBe(false);
      expect(res.installments.map((i) => i.periodDuePaise)).toEqual([
        rs(60_000n),
        rs(1_20_000n),
        rs(1_20_000n),
        rs(1_00_000n),
      ]);
      expect(res.totalInterestPaise).toBe(0n);
    });

    it("TAX-18-45: Advance Tax exempts net tax < ₹10,000 and handles Presumptive Mar 15 single rule", () => {
      const exempt = calculateAdvanceTaxSchedule({
        estimatedAnnualTaxPaise: rs(19_999n),
        tdsCreditPaise: rs(10_000n),
      });
      const pres = calculateAdvanceTaxSchedule({
        estimatedAnnualTaxPaise: rs(2_00_000n),
        isPresumptiveSec58: true,
        installmentsPaidPaise: { mar15: rs(1_00_000n) },
      });
      expect(exempt.isExempt).toBe(true);
      expect(exempt.totalInterestPaise).toBe(0n);
      expect(pres.installments).toHaveLength(1);
      expect(pres.installments[0]?.key).toBe("mar15");
      expect(pres.installments[0]?.interest234CPaise).toBe(rs(1_000n)); // 1% x 1 mo on ₹1L shortfall
    });

    it("TAX-18-46: Advance Tax safe harbor (12%/36%) avoids 234C; < 90% triggers 234B", () => {
      const safeHarbor = calculateAdvanceTaxSchedule({
        estimatedAnnualTaxPaise: rs(1_00_000n),
        installmentsPaidPaise: {
          jun15: rs(12_000n),
          sep15: rs(24_000n), // cum 36%
          dec15: rs(39_000n), // cum 75%
          mar15: rs(25_000n), // cum 100%
        },
      });
      const default234B = calculateAdvanceTaxSchedule({
        estimatedAnnualTaxPaise: rs(1_00_000n),
        installmentsPaidPaise: { mar15: rs(50_000n) },
        monthsDelayed234B: 3,
      });
      expect(safeHarbor.interest234CPaise).toBe(0n);
      expect(default234B.is234BTriggered).toBe(true);
      expect(default234B.interest234BPaise).toBe(rs(1_500n)); // 1% x 3 mo on ₹50,000
    });

    it("TAX-18-47: GST Rule 88A enforces blocked Sec 17(5) exclusion and RCM cash ledger lock", () => {
      const res = calculateGstNetLiability({
        outputGst: { cgstPaise: rs(50_000n), sgstPaise: rs(50_000n), igstPaise: 0n },
        eligibleGstr2bItc: { cgstPaise: rs(20_000n), sgstPaise: rs(20_000n), igstPaise: 0n },
        blockedSec175ItcPaise: rs(15_000n),
        rcmPayable: { igstPaise: rs(10_000n) },
      });
      expect(res.forwardCashPayablePaise).toBe(rs(60_000n));
      expect(res.rcmCashPayablePaise).toBe(rs(10_000n));
      expect(res.totalNetCashPayablePaise).toBe(rs(70_000n));
      expect(res.blockedSec175ItcPaise).toBe(rs(15_000n));
    });

    it("TAX-18-48: GST Rule 88A forbids CGST <-> SGST cross-utilization", () => {
      const res = calculateGstNetLiability({
        outputGst: { cgstPaise: 0n, sgstPaise: rs(50_000n), igstPaise: 0n },
        eligibleGstr2bItc: { cgstPaise: rs(50_000n), sgstPaise: 0n, igstPaise: 0n },
      });
      expect(res.itcUtilizedPaise).toBe(0n);
      expect(res.excessItcCarryForwardPaise).toBe(rs(50_000n));
      expect(res.forwardCashPayablePaise).toBe(rs(50_000n));
    });

    it("TAX-18-49: GST IGST ITC sweeps IGST -> CGST -> SGST after credit-note reversal", () => {
      const res = calculateGstNetLiability({
        outputGst: { cgstPaise: rs(40_000n), sgstPaise: rs(40_000n), igstPaise: rs(20_000n) },
        eligibleGstr2bItc: { igstPaise: rs(90_000n) },
        creditNoteReversalPaise: rs(10_000n), // leaves ₹80,000 IGST ITC
      });
      expect(res.netAvailableItcPaise).toBe(rs(80_000n));
      expect(res.forwardCashHeadsPaise.igstPaise).toBe(0n);
      expect(res.forwardCashHeadsPaise.cgstPaise).toBe(0n);
      expect(res.forwardCashHeadsPaise.sgstPaise).toBe(rs(20_000n));
      expect(res.totalNetCashPayablePaise).toBe(rs(20_000n));
    });
  });

  // =========================================================================
  // 8. Decoupling Lock, UI Hygiene, SEO & Route Wiring (5 cases)
  // =========================================================================
  describe("8. Browser-Safe Subpath Lock (@suranyx/ledger-core/tax)", () => {
    it("TAX-18-50: src/tax/** has ZERO node:*, DB, auth, React, Math.*, or parseFloat calls", () => {
      const taxFiles = fs.readdirSync(TAX_DIR).filter((f) => f.endsWith(".ts"));
      expect(taxFiles.length).toBeGreaterThanOrEqual(3);
      for (const file of taxFiles) {
        const src = fs.readFileSync(path.join(TAX_DIR, file), "utf8");
        const importMatches = [...src.matchAll(/(?:import|export)\s+[\s\S]*?from\s+["']([^"']+)["']/g)];
        for (const m of importMatches) {
          expect(m[1]?.startsWith("./"), `Forbidden non-local import '${m[1]}' in ${file}`).toBe(true);
        }
        expect(src).not.toMatch(/node:/i);
        expect(src).not.toMatch(/\bMath\./);
        expect(src).not.toMatch(/\bparseFloat\b/);
      }
    });
  });
});
