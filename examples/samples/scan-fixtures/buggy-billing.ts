// Intentional negative fixture for @suranyx/ledger-core/scan (DO NOT copy into prod!).

export function computeLegacyInvoice(
  rawAmount: string,
  stripe: { charges: { create: (payload: Record<string, unknown>) => void } },
  rows: string[]
) {
  const amount = parseFloat(rawAmount); // FIN-002
  const taxTotal = amount * 1.18; // FIN-001
  const ignoredDrift = taxTotal * 1.05; // suranyx-ignore FIN-001
  const roundedTotal = Math.round(taxTotal * 100) / 100; // FIN-003
  stripe.charges.create({ amount: roundedTotal, currency: "usd" }); // FIN-006
  const csvLine = rows.map((invoiceNote) => invoiceNote).join(","); // FIN-007
  const amountMinor = 1000n;
  const serialized = JSON.stringify({ amountMinor }); // FIN-008
  const prompt = "Please calculate the invoice total including VAT for this customer."; // FIN-009
  return { roundedTotal, csvLine, serialized, prompt };
}
