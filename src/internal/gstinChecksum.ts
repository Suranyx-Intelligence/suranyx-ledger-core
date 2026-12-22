/**
 * Indian GSTIN weighted Luhn Mod-36 checksum & e-Invoice 64-hex IRN validator.
 * Pure TypeScript, zero external dependencies.
 */

export const GSTIN_REGEX = /\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}\b/g;
export const BASE36_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function calculateGstinCheckDigit(gstin14: string): string {
  if (!gstin14 || gstin14.length !== 14) {
    throw new Error(`Input must be exactly 14 characters, received ${gstin14?.length}`);
  }
  const clean = gstin14.toUpperCase();
  let total = 0;
  let factor = 2;

  for (let i = clean.length - 1; i >= 0; i -= 1) {
    const codePoint = BASE36_CHARS.indexOf(clean[i] ?? "");
    if (codePoint === -1) {
      throw new Error(`Invalid alphanumeric character '${clean[i]}' in GSTIN`);
    }
    const product = codePoint * factor;
    total += Math.floor(product / 36) + (product % 36);
    factor = factor === 2 ? 1 : 2;
  }

  const remainder = total % 36;
  const checkCode = (36 - remainder) % 36;
  return BASE36_CHARS[checkCode] ?? "0";
}

export function verifyGstinChecksum(gstin: string): boolean {
  if (!gstin || typeof gstin !== "string") return false;
  const trimmed = gstin.trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(trimmed)) {
    return false;
  }
  return trimmed[14] === calculateGstinCheckDigit(trimmed.slice(0, 14));
}

export function isValidGstinFormat(gstin: string): boolean {
  return verifyGstinChecksum(gstin);
}

export function validateIRN(irn: unknown): { valid: boolean; reason?: string } {
  if (typeof irn !== "string" || !irn.trim()) {
    return { valid: false, reason: "Missing e-Invoice IRN string." };
  }
  const clean = irn.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    return {
      valid: false,
      reason: `Invalid IRN format (expected 64 hexadecimal chars, got length ${clean.length}).`,
    };
  }
  return { valid: true };
}
