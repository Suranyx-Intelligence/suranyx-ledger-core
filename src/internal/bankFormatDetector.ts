/**
 * Lightweight header-based bank format detector for Indian & global bank CSV exports.
 */

export type DetectedBankCode =
  | "HDFC"
  | "ICICI"
  | "SBI"
  | "KOTAK"
  | "AXIS"
  | "PNB"
  | "BOB"
  | "INDUSIND"
  | "IDFC"
  | "MERCURY"
  | "WISE"
  | "REVOLUT"
  | "CHASE"
  | "BREX"
  | "OTHER";

export function detectBankFormat(headerRow: readonly string[]): DetectedBankCode {
  const joined = headerRow.map((c) => c.toLowerCase().trim()).join("|");
  if (joined.includes("chq./ref.no.") && joined.includes("withdrawal amt.") && joined.includes("deposit amt.")) {
    return "HDFC";
  }
  if (joined.includes("transaction remarks") && joined.includes("withdrawal amount (inr)")) {
    return "ICICI";
  }
  if (joined.includes("txn date") && joined.includes("value date") && joined.includes("ref no./cheque no.")) {
    return "SBI";
  }
  if (joined.includes("sl. no.") && joined.includes("chq / ref number")) {
    return "KOTAK";
  }
  if (joined.includes("tran date") && joined.includes("chqno") && joined.includes("particulars")) {
    return "AXIS";
  }
  if (
    joined.includes("mercury") ||
    (joined.includes("date (utc)") && joined.includes("source account")) ||
    (joined.includes("bank description") && joined.includes("mercury category")) ||
    (joined.includes("bank description") && joined.includes("status") && joined.includes("amount"))
  ) {
    return "MERCURY";
  }
  if (
    joined.includes("transferwise id") ||
    (joined.includes("currency") && joined.includes("payment reference") && joined.includes("running balance")) ||
    (joined.includes("running balance") && joined.includes("exchange from"))
  ) {
    return "WISE";
  }
  if (
    joined.includes("date completed (utc)") &&
    joined.includes("state") &&
    joined.includes("amount") &&
    joined.includes("currency")
  ) {
    return "REVOLUT";
  }
  if (
    (joined.includes("details") && joined.includes("posting date") && joined.includes("check or slip #")) ||
    (joined.includes("posting date") && joined.includes("description") && joined.includes("amount") && joined.includes("balance") && joined.includes("type"))
  ) {
    return "CHASE";
  }
  return "OTHER";
}
