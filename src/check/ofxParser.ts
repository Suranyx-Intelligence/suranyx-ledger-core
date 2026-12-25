/**
 * @suranyx/ledger-core/check — Browser-Safe OFX/QFX Parser (v1 SGML & v2 XML)
 *
 * Strictly zero `node:*` imports, zero `Math.*` calls, zero wall-clock reads,
 * and zero catastrophic-backtracking regexes. Hard-rejects XXE / DOCTYPE / ENTITY payloads.
 */

import { parseDecimalToMinorUnits } from "../cfir/moneyMinor.js";
import type { GlobalCurrencyCode } from "../global/currencyRegistry.js";
import { GLOBAL_CURRENCY_REGISTRY } from "../global/currencyRegistry.js";

const MAX_OFX_BYTES = 10 * 1024 * 1024;
const UTF8_ENCODER = new TextEncoder();

export class OfxSecurityError extends Error {
  readonly code: "OFX_XXE_BLOCKED" | "OFX_SIZE_LIMIT_EXCEEDED" | "OFX_PARSE_ERROR";
  constructor(
    code: "OFX_XXE_BLOCKED" | "OFX_SIZE_LIMIT_EXCEEDED" | "OFX_PARSE_ERROR",
    message: string
  ) {
    super(message);
    this.name = "OfxSecurityError";
    this.code = code;
  }
}

export interface ParsedOfxTransaction {
  readonly index: number;
  readonly trnType: string;
  readonly dateIso: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly fitId: string;
  readonly name: string;
  readonly memo: string;
  readonly description: string;
}

export interface ParsedOfxStatement {
  readonly version: "OFX_1_SGML" | "OFX_2_XML";
  readonly currency: string;
  readonly maskedAccountId: string;
  readonly openingBalanceMinor?: bigint;
  readonly closingBalanceMinor?: bigint;
  readonly transactions: readonly ParsedOfxTransaction[];
}

function decodeBasicXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractLinearBlocks(text: string, tag: string): string[] {
  const upper = text.toUpperCase();
  const openToken = `<${tag.toUpperCase()}>`;
  const closeToken = `</${tag.toUpperCase()}>`;
  const blocks: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const start = upper.indexOf(openToken, cursor);
    if (start < 0) break;
    const bodyStart = start + openToken.length;
    const closeIdx = upper.indexOf(closeToken, bodyStart);
    if (closeIdx >= 0) {
      blocks.push(text.slice(bodyStart, closeIdx));
      cursor = closeIdx + closeToken.length;
    } else {
      // SGML v1 fallback: block ends at next opening of the same tag or closing container tag
      const nextSame = upper.indexOf(openToken, bodyStart);
      const bankListEnd = upper.indexOf("</BANKTRANLIST>", bodyStart);
      let end = text.length;
      if (nextSame >= 0 && nextSame < end) end = nextSame;
      if (bankListEnd >= 0 && bankListEnd < end) end = bankListEnd;
      blocks.push(text.slice(bodyStart, end));
      cursor = end;
    }
  }
  return blocks;
}

function extractLeafValue(block: string, tag: string): string | undefined {
  const upper = block.toUpperCase();
  const openToken = `<${tag.toUpperCase()}>`;
  const idx = upper.indexOf(openToken);
  if (idx < 0) return undefined;
  const valStart = idx + openToken.length;
  const closeToken = `</${tag.toUpperCase()}>`;
  const closeIdx = upper.indexOf(closeToken, valStart);
  if (closeIdx >= 0) {
    return decodeBasicXmlEntities(block.slice(valStart, closeIdx).trim());
  }
  // SGML v1 unclosed leaf: read until '<', '\r', or '\n'
  let end = valStart;
  while (end < block.length) {
    const ch = block[end]!;
    if (ch === "<" || ch === "\r" || ch === "\n") break;
    end += 1;
  }
  const value = block.slice(valStart, end).trim();
  return value ? decodeBasicXmlEntities(value) : undefined;
}

function normalizeOfxDate(raw?: string): string {
  if (!raw) return "0000-00-00";
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length >= 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return raw.trim();
}

function maskAccountId(raw?: string): string {
  if (!raw) return "****";
  const cleaned = raw.replace(/\s+/g, "");
  return cleaned.length <= 4 ? `****${cleaned}` : `****${cleaned.slice(-4)}`;
}

/**
 * Checks whether raw text looks like an OFX/QFX statement (v1 SGML or v2 XML).
 */
export function looksLikeOfxDocument(content: string): boolean {
  const head = content.slice(0, 4096).toUpperCase();
  return (
    head.includes("OFXHEADER:") ||
    (head.includes("<OFX") && (head.includes("<STMTTRN>") || head.includes("<BANKMSGSRSV1>") || head.includes("<CCMSGSRSV1>")))
  );
}

/**
 * Pure zero-dependency OFX/QFX 1.x SGML & 2.x XML parser with hard XXE rejection.
 */
export function parseOfxBrowserSafe(content: string): ParsedOfxStatement {
  const byteLength = UTF8_ENCODER.encode(content).byteLength;
  if (byteLength > MAX_OFX_BYTES) {
    throw new OfxSecurityError(
      "OFX_SIZE_LIMIT_EXCEEDED",
      `OFX/QFX payload exceeds ${MAX_OFX_BYTES} byte limit (${byteLength} bytes).`
    );
  }

  // Hard-reject DOCTYPE / ENTITY (XXE / Billion Laughs) on BOTH SGML v1 and XML v2.
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(content)) {
    throw new OfxSecurityError(
      "OFX_XXE_BLOCKED",
      "Security violation: DOCTYPE and ENTITY declarations are strictly forbidden in OFX/QFX statements."
    );
  }

  const trimmed = content.trim();
  const isXml = trimmed.startsWith("<?xml") || trimmed.toUpperCase().includes("</TRNTYPE>");
  const rawCurrency = (extractLeafValue(trimmed, "CURDEF") ?? "USD").toUpperCase();
  const currency =
    rawCurrency in GLOBAL_CURRENCY_REGISTRY ? (rawCurrency as GlobalCurrencyCode) : rawCurrency;

  const acctId = extractLeafValue(trimmed, "ACCTID");
  const maskedAccountId = maskAccountId(acctId);

  const openBalBlock = extractLinearBlocks(trimmed, "OPENINGBAL")[0];
  const openRaw = openBalBlock ? extractLeafValue(openBalBlock, "BALAMT") : undefined;
  const openingBalanceMinor =
    openRaw !== undefined ? parseDecimalToMinorUnits(openRaw, currency).amountMinor : undefined;

  const ledgerBalBlock = extractLinearBlocks(trimmed, "LEDGERBAL")[0];
  const closeRaw = ledgerBalBlock ? extractLeafValue(ledgerBalBlock, "BALAMT") : undefined;
  const closingBalanceMinor =
    closeRaw !== undefined ? parseDecimalToMinorUnits(closeRaw, currency).amountMinor : undefined;

  const blocks = extractLinearBlocks(trimmed, "STMTTRN");
  if (blocks.length === 0) {
    throw new OfxSecurityError(
      "OFX_PARSE_ERROR",
      "No <STMTTRN> transaction blocks found in OFX/QFX document."
    );
  }

  const transactions: ParsedOfxTransaction[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    const rawAmt = extractLeafValue(block, "TRNAMT");
    if (!rawAmt) continue;
    const amountMinor = parseDecimalToMinorUnits(rawAmt, currency).amountMinor;
    const trnType = (extractLeafValue(block, "TRNTYPE") ?? "OTHER").toUpperCase();
    const dateIso = normalizeOfxDate(extractLeafValue(block, "DTPOSTED"));
    const fitId = extractLeafValue(block, "FITID") ?? "";
    const name = extractLeafValue(block, "NAME") ?? "";
    const memo = extractLeafValue(block, "MEMO") ?? "";
    const description = [name, memo].filter(Boolean).join(" - ") || trnType;
    transactions.push({
      index: i + 1,
      trnType,
      dateIso,
      amountMinor,
      currency,
      fitId,
      name,
      memo,
      description,
    });
  }

  return {
    version: isXml ? "OFX_2_XML" : "OFX_1_SGML",
    currency,
    maskedAccountId,
    ...(openingBalanceMinor !== undefined ? { openingBalanceMinor } : {}),
    ...(closingBalanceMinor !== undefined ? { closingBalanceMinor } : {}),
    transactions,
  };
}
