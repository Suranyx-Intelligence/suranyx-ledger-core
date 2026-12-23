import {
  TAX_STATUTORY_DISCLAIMER,
  compareEntityStructures,
  formatBpsAsPercent,
  formatInrPaise,
} from "../src/tax/index.js";

const result = compareEntityStructures({
  annualGrossRevenuePaise: 45_00_000_00n,
  annualBusinessExpensesPaise: 8_00_000_00n,
  category: "PROFESSION",
  digitalReceiptsPercentBps: 10_000n,
});

console.log(TAX_STATUTORY_DISCLAIMER);
for (const s of result.structures) {
  console.log(
    `#${s.rank} ${s.label} — Tax ${formatInrPaise(s.totalCombinedTaxPaise, { showPaise: false })} | Net ${formatInrPaise(s.netTakeHomeCashPaise, { showPaise: false })} (${formatBpsAsPercent(s.effectiveRateBps)})`
  );
}
console.log("Best structure:", result.bestStructureId);
