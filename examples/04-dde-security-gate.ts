import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseCsvRowsLinear,
  sanitizeCsvTextCell,
  serializeRfc4180Csv,
} from "../src/index.js";

const samplesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "samples");
const rawCsv = fs.readFileSync(path.join(samplesDir, "hostile-dde.csv"), "utf8");
const grid = parseCsvRowsLinear(rawCsv);
const safeRows = grid.map((row) => row.map((cell) => sanitizeCsvTextCell(cell)));
console.log(serializeRfc4180Csv(null, safeRows, { includeBom: false, lineEnding: "\n" }));
