import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ingestFinancialDocument, reconcileThreeWay } from "../src/index.js";

const samplesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "samples");
const bank = ingestFinancialDocument(fs.readFileSync(path.join(samplesDir, "indian-bank-hdfc.csv")), {
  fileName: "indian-bank-hdfc.csv",
});
const books = ingestFinancialDocument(fs.readFileSync(path.join(samplesDir, "tally-daybook.xml")), {
  fileName: "tally-daybook.xml",
});
const gst = ingestFinancialDocument(fs.readFileSync(path.join(samplesDir, "gstr2b-sample.json")), {
  fileName: "gstr2b-sample.json",
});

const report = reconcileThreeWay({ bundles: [bank, books, gst], includeMatchedFindings: true });
console.log("Currencies       :", report.currencyList);
console.log("Conservation OK  :", report.conservationPassed);
console.log("Total findings   :", report.findings.length);
console.log("Matched clean    :", report.bucketsByCurrency.INR?.matchedCleanlyCount ?? 0);
