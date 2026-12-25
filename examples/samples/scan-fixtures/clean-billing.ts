// Clean idiomatic @suranyx/ledger-core billing & layout module (strictly 0 findings!).

import { sanitizeCsvTextCell } from "../../../src/export/csvFormulaGuard.js";
import { money } from "../../../src/money/index.js";

export function buildCleanInvoice(rawPrice: string, note: string) {
  const base = money(rawPrice, "USD");
  const tax = base.percentage(18);
  const grand = base.add(tax);
  const safeCsvCell = sanitizeCsvTextCell(note);

  // Non-financial UI geometry math must NEVER trigger FIN-001 or FIN-003.
  const viewportWidth = 1440 * 1.5;
  const snappedPx = Math.round(viewportWidth);

  return {
    total: grand.toJSON(),
    safeCsvCell,
    snappedPx,
  };
}
