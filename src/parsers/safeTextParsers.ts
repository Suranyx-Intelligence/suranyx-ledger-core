/**
 * @suranyx/ledger-core — Shared Bomb-Hardened Parsers (CSV, XML, JSON, ZIP/PDF Gates)
 *
 * Reuses internal parserBombGuards so zero duplicate limits exist.
 * All CSV and XML scanners operate strictly in O(N) linear time (zero ReDoS backtracking).
 */

import {
  PARSER_BOMB_LIMITS,
  ParserBombError,
  assertSafeCsvStructure,
  assertSafePdfUpload,
  assertSafeTallyXml,
  assertSafeZipArchiveEntries,
  type ZipArchiveEntryMeta,
} from "../internal/parserBombGuards.js";

export { PARSER_BOMB_LIMITS, ParserBombError };

export class IngestionValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "IngestionValidationError";
  }
}

export interface DecodedUploadPayload {
  readonly text: string;
  readonly encoding: "utf-8" | "utf-16le" | "utf-16be";
  readonly bomStripped: boolean;
  readonly sanitizedFileName: string;
  readonly byteLength: number;
}

export function sanitizeUploadFileName(fileName: string): string {
  const normalized = fileName.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? "upload.dat";
  const cleaned = base.replace(/[\x00-\x1f\x7f<>:"|?*]/g, "_").trim();
  return (cleaned || "upload.dat").slice(0, 180);
}

export function assertSafeZipXlsxArchive(entries: readonly ZipArchiveEntryMeta[]): void {
  assertSafeZipArchiveEntries([...entries]);
}

const UTF8_ENCODER = new TextEncoder();
const LATIN1_DECODER = new TextDecoder("latin1");

export function decodeSafeUploadBytes(
  input: Uint8Array | string,
  fileName: string
): DecodedUploadPayload {
  const sanitizedFileName = sanitizeUploadFileName(fileName);

  if (typeof input === "string") {
    const byteLength = UTF8_ENCODER.encode(input).byteLength;
    if (byteLength > PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES) {
      throw new ParserBombError(
        "UPLOAD_BYTES_LIMIT_EXCEEDED",
        413,
        `Upload exceeds ${PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES} byte limit (${byteLength} bytes).`
      );
    }
    if (input.includes("\x00")) {
      throw new IngestionValidationError(
        "BINARY_NULL_BYTE_REJECTED",
        "Text document contains embedded NUL bytes."
      );
    }
    const bomStripped = input.startsWith("\uFEFF");
    const text = bomStripped ? input.slice(1) : input;
    if (!text.trim()) {
      throw new IngestionValidationError("EMPTY_DOCUMENT", "Uploaded document contains no data.");
    }
    if (text.trimStart().startsWith("%PDF-")) {
      const isPasswordProtected = /\/Encrypt\b/.test(text);
      const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
      const pageCount = pageMatches ? pageMatches.length : undefined;
      assertSafePdfUpload({ byteLength, pageCount, isPasswordProtected });
    }
    return {
      text,
      encoding: "utf-8",
      bomStripped,
      sanitizedFileName,
      byteLength,
    };
  }

  const byteLength = input.byteLength;
  if (byteLength === 0) {
    throw new IngestionValidationError("EMPTY_DOCUMENT", "Uploaded file is empty (0 bytes).");
  }
  if (byteLength > PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES) {
    throw new ParserBombError(
      "UPLOAD_BYTES_LIMIT_EXCEEDED",
      413,
      `Upload exceeds ${PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES} byte limit (${byteLength} bytes).`
    );
  }

  // Reject un-inflated ZIP/XLSX binary containers directly at the text ingress gate
  if (
    byteLength >= 4 &&
    input[0] === 0x50 &&
    input[1] === 0x4b &&
    (input[2] === 0x03 || input[2] === 0x05) &&
    (input[3] === 0x04 || input[3] === 0x06)
  ) {
    throw new ParserBombError(
      "UPLOAD_ARCHIVE_BOMB_BLOCKED",
      413,
      "XLSX/ZIP archive must pass zip-bomb entry inspection via assertSafeZipXlsxArchive() before sheet extraction."
    );
  }

  // Reject executable binaries (ELF / MZ)
  if (
    (byteLength >= 4 && input[0] === 0x7f && input[1] === 0x45 && input[2] === 0x4c && input[3] === 0x46) ||
    (byteLength >= 2 && input[0] === 0x4d && input[1] === 0x5a)
  ) {
    throw new IngestionValidationError(
      "BINARY_EXECUTABLE_REJECTED",
      "Executable binary payload rejected."
    );
  }

  // PDF header bomb inspection before falling through
  if (
    byteLength >= 5 &&
    input[0] === 0x25 &&
    input[1] === 0x50 &&
    input[2] === 0x44 &&
    input[3] === 0x46 &&
    input[4] === 0x2d
  ) {
    const pdfLatin = LATIN1_DECODER.decode(input);
    const isPasswordProtected = /\/Encrypt\b/.test(pdfLatin);
    const pageMatches = pdfLatin.match(/\/Type\s*\/Page\b(?!s)/g);
    const pageCount = pageMatches ? pageMatches.length : undefined;
    assertSafePdfUpload({ byteLength, pageCount, isPasswordProtected });
    return {
      text: pdfLatin,
      encoding: "utf-8",
      bomStripped: false,
      sanitizedFileName,
      byteLength,
    };
  }

  // Detect UTF-16LE / UTF-16BE BOM (common in TallyPrime Windows exports)
  let encoding: "utf-8" | "utf-16le" | "utf-16be" = "utf-8";
  let bomStripped = false;
  let text = "";

  if (byteLength >= 2 && input[0] === 0xff && input[1] === 0xfe) {
    encoding = "utf-16le";
    bomStripped = true;
    text = new TextDecoder("utf-16le", { fatal: true }).decode(input.subarray(2));
  } else if (byteLength >= 2 && input[0] === 0xfe && input[1] === 0xff) {
    encoding = "utf-16be";
    bomStripped = true;
    text = new TextDecoder("utf-16be", { fatal: true }).decode(input.subarray(2));
  } else if (byteLength >= 3 && input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) {
    encoding = "utf-8";
    bomStripped = true;
    text = new TextDecoder("utf-8", { fatal: true }).decode(input.subarray(3));
  } else {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input);
  }

  if (text.includes("\x00")) {
    throw new IngestionValidationError(
      "BINARY_NULL_BYTE_REJECTED",
      "Decoded text contains unexpected NUL bytes."
    );
  }
  if (!text.trim()) {
    throw new IngestionValidationError("EMPTY_DOCUMENT", "Uploaded document contains only whitespace.");
  }

  return {
    text,
    encoding,
    bomStripped,
    sanitizedFileName,
    byteLength,
  };
}

export interface ParsedCsvGrid {
  readonly delimiter: "," | "\t" | ";";
  readonly headers: readonly string[];
  readonly headerRowIndex: number;
  readonly rows: readonly (readonly string[])[];
}

export function detectCsvDelimiter(text: string): "," | "\t" | ";" {
  const sampleLines = text.split(/\r?\n/, 12).filter((l) => l.trim().length > 0);
  let commaScore = 0;
  let tabScore = 0;
  let semiScore = 0;
  for (const line of sampleLines) {
    commaScore += countUnquotedChar(line, ",");
    tabScore += countUnquotedChar(line, "\t");
    semiScore += countUnquotedChar(line, ";");
  }
  if (tabScore > commaScore && tabScore >= semiScore && tabScore > 0) return "\t";
  if (semiScore > commaScore && semiScore > tabScore && semiScore > 0) return ";";
  return ",";
}

function countUnquotedChar(line: string, target: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && ch === target) {
      count += 1;
    }
  }
  return count;
}

export function parseCsvRowsLinear(
  text: string,
  delimiter?: "," | "\t" | ";"
): string[][] {
  assertSafeCsvStructure(text);

  const delim = delimiter ?? detectCsvDelimiter(text);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";

    if (inQuotes) {
      if (ch === '"') {
        const next = text[i + 1];
        if (next === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      if (currentCell.length > PARSER_BOMB_LIMITS.MAX_CSV_CELL_CHARS) {
        throw new ParserBombError(
          "UPLOAD_CELL_LIMIT_EXCEEDED",
          400,
          `CSV cell exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_CELL_CHARS} characters.`
        );
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delim) {
      currentRow.push(currentCell.trim());
      if (currentRow.length >= PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS) {
        throw new ParserBombError(
          "UPLOAD_COLUMN_LIMIT_EXCEEDED",
          400,
          `CSV row exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS} columns.`
        );
      }
      currentCell = "";
      continue;
    }

    if (ch === "\r") {
      continue;
    }

    if (ch === "\n") {
      currentRow.push(currentCell.trim());
      if (currentRow.length > PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS) {
        throw new ParserBombError(
          "UPLOAD_COLUMN_LIMIT_EXCEEDED",
          400,
          `CSV row exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS} columns.`
        );
      }
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
      if (rows.length > PARSER_BOMB_LIMITS.MAX_CSV_ROWS) {
        throw new ParserBombError(
          "UPLOAD_ROW_LIMIT_EXCEEDED",
          413,
          `CSV row count exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_ROWS} limit.`
        );
      }
      currentRow = [];
      currentCell = "";
      continue;
    }

    currentCell += ch;
    if (currentCell.length > PARSER_BOMB_LIMITS.MAX_CSV_CELL_CHARS) {
      throw new ParserBombError(
        "UPLOAD_CELL_LIMIT_EXCEEDED",
        400,
        `CSV cell exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_CELL_CHARS} characters.`
      );
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.length > PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS) {
      throw new ParserBombError(
        "UPLOAD_COLUMN_LIMIT_EXCEEDED",
        400,
        `CSV row exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS} columns.`
      );
    }
    if (currentRow.some((c) => c.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length > PARSER_BOMB_LIMITS.MAX_CSV_ROWS) {
    throw new ParserBombError(
      "UPLOAD_ROW_LIMIT_EXCEEDED",
      413,
      `CSV row count exceeded ${PARSER_BOMB_LIMITS.MAX_CSV_ROWS} limit.`
    );
  }

  return rows;
}

export function locateCsvHeaderAndRows(
  text: string,
  headerHints: readonly string[],
  delimiter?: "," | "\t" | ";"
): ParsedCsvGrid {
  const usedDelim = delimiter ?? detectCsvDelimiter(text);
  const allRows = parseCsvRowsLinear(text, usedDelim);
  if (allRows.length < 2) {
    throw new IngestionValidationError(
      "CSV_INSUFFICIENT_ROWS",
      "CSV document must include at least a header row and one data row."
    );
  }

  const normalizedHints = headerHints.map((h) => h.toLowerCase());
  let headerRowIndex = 0;
  let bestScore = -1;

  const scanLimit = allRows.length < 35 ? allRows.length : 35;
  for (let i = 0; i < scanLimit; i++) {
    const row = allRows[i] ?? [];
    if (row.length < 2) continue;
    const lowered = row.map((c) => c.toLowerCase());
    let score = 0;
    for (const hint of normalizedHints) {
      if (lowered.some((cell) => cell === hint || cell.includes(hint))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = i;
    }
  }

  const headers = (allRows[headerRowIndex] ?? []).map((h) => h.trim());
  const rows = allRows.slice(headerRowIndex + 1);
  return {
    delimiter: usedDelim,
    headers,
    headerRowIndex,
    rows,
  };
}

export function buildHeaderIndex(headers: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  headers.forEach((header, idx) => {
    const key = header.trim().toLowerCase().replace(/^\*/, "");
    if (key && !map.has(key)) {
      map.set(key, idx);
    }
  });
  return map;
}

export function pickRowCell(
  row: readonly string[],
  headerIndex: ReadonlyMap<string, number>,
  aliases: readonly string[]
): string {
  for (const alias of aliases) {
    const exactIdx = headerIndex.get(alias.toLowerCase());
    if (exactIdx !== undefined) {
      return (row[exactIdx] ?? "").trim();
    }
  }
  for (const alias of aliases) {
    const needle = alias.toLowerCase();
    for (const [hdr, idx] of headerIndex.entries()) {
      if (hdr.includes(needle)) {
        return (row[idx] ?? "").trim();
      }
    }
  }
  return "";
}

/**
 * Enforces XXE, Billion-Laughs entity expansion, depth, and tag count caps
 * across ALL XML formats (TallyPrime, camt.053, OFX v2, SAF-T).
 */
export function assertSafeXmlDocument(xml: string): void {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new ParserBombError(
      "XML_UNSAFE_CONSTRUCT_BLOCKED",
      400,
      "XXE_PROHIBITED: <!DOCTYPE> and <!ENTITY> declarations are blocked across all XML imports."
    );
  }
  if (/\bSYSTEM\s+["']|\bPUBLIC\s+["']/i.test(xml)) {
    throw new ParserBombError(
      "XML_UNSAFE_CONSTRUCT_BLOCKED",
      400,
      "XXE_PROHIBITED: External DTD SYSTEM/PUBLIC references are forbidden."
    );
  }
  assertSafeTallyXml(xml);
}

const INVALID_XML_CONTROL_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

function isInvalidXmlControlCodePoint(cp: number): boolean {
  return (
    (cp >= 0x00 && cp <= 0x08) ||
    cp === 0x0b ||
    cp === 0x0c ||
    (cp >= 0x0e && cp <= 0x1f) ||
    cp === 0x7f
  );
}

export function decodeXmlEntitiesSafe(input: string): string {
  // Single-pass entity decoder prevents double-unescaping (&amp;lt; stays &lt;, &amp;#65; stays &#65;)
  return input
    .replace(/&(?:(amp|lt|gt|quot|apos)|#x([0-9a-fA-F]+)|#(\d+));/gi, (match, named?: string, hex?: string, dec?: string) => {
      if (named) {
        switch (named.toLowerCase()) {
          case "amp":
            return "&";
          case "lt":
            return "<";
          case "gt":
            return ">";
          case "quot":
            return '"';
          case "apos":
            return "'";
          default:
            return match;
        }
      }
      if (hex !== undefined) {
        const code = Number.parseInt(hex, 16);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || isInvalidXmlControlCodePoint(code)) {
          return "";
        }
        return String.fromCodePoint(code);
      }
      if (dec !== undefined) {
        const code = Number.parseInt(dec, 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || isInvalidXmlControlCodePoint(code)) {
          return "";
        }
        return String.fromCodePoint(code);
      }
      return match;
    })
    .replace(INVALID_XML_CONTROL_REGEX, "");
}

/**
 * Extracts all top-level or nested element blocks matching `<tagName ...>...</tagName>`
 * (or namespace-prefixed `<ns:tagName ...>`) in strictly linear O(N) time via indexOf.
 */
export function extractXmlBlocksLinear(xml: string, localTagName: string): string[] {
  const results: string[] = [];
  const lower = xml.toLowerCase();
  const target = localTagName.toLowerCase();
  let cursor = 0;

  while (cursor < xml.length) {
    const ltPos = lower.indexOf("<", cursor);
    if (ltPos === -1) break;

    const gtPos = lower.indexOf(">", ltPos + 1);
    if (gtPos === -1) break;

    const rawHeader = lower.slice(ltPos + 1, gtPos);
    if (rawHeader.startsWith("/") || rawHeader.startsWith("?") || rawHeader.startsWith("!")) {
      cursor = gtPos + 1;
      continue;
    }

    const spaceIdx = rawHeader.search(/[\s/]/);
    const fullTag = spaceIdx === -1 ? rawHeader : rawHeader.slice(0, spaceIdx);
    const colonIdx = fullTag.indexOf(":");
    const tagLocal = colonIdx === -1 ? fullTag : fullTag.slice(colonIdx + 1);

    if (tagLocal !== target) {
      cursor = gtPos + 1;
      continue;
    }

    if (rawHeader.endsWith("/")) {
      results.push(xml.slice(ltPos, gtPos + 1));
      cursor = gtPos + 1;
      continue;
    }

    const closeToken = `</${fullTag}>`;
    const openPrefix = `<${fullTag}`;
    let depth = 1;
    let scan = gtPos + 1;
    let endPos = -1;

    while (scan < lower.length && depth > 0) {
      const nextClose = lower.indexOf(closeToken, scan);
      if (nextClose === -1) break;
      const nextOpen = lower.indexOf(openPrefix, scan);
      if (nextOpen !== -1 && nextOpen < nextClose) {
        const after = lower[nextOpen + openPrefix.length];
        if (after === ">" || after === " " || after === "\t" || after === "\r" || after === "\n") {
          depth += 1;
        }
        scan = nextOpen + openPrefix.length;
      } else {
        depth -= 1;
        if (depth === 0) {
          endPos = nextClose + closeToken.length;
        } else {
          scan = nextClose + closeToken.length;
        }
      }
    }

    if (endPos === -1) break;
    results.push(xml.slice(ltPos, endPos));
    cursor = endPos;
  }

  return results;
}

export function extractFirstXmlText(xml: string, localTagName: string): string | null {
  const blocks = extractXmlBlocksLinear(xml, localTagName);
  const first = blocks[0];
  if (!first) return null;
  const gtIdx = first.indexOf(">");
  const lastLt = first.lastIndexOf("</");
  if (gtIdx === -1 || lastLt === -1 || lastLt <= gtIdx) return null;
  const inner = first.slice(gtIdx + 1, lastLt).trim();
  const cdataMatch = inner.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  const raw = cdataMatch ? (cdataMatch[1] ?? "") : inner;
  return decodeXmlEntitiesSafe(raw).trim();
}

export function extractXmlAttr(xmlBlock: string, attrName: string): string | null {
  const gtIdx = xmlBlock.indexOf(">");
  if (gtIdx === -1) return null;
  const openTag = xmlBlock.slice(0, gtIdx);
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']*)["']`, "i");
  const match = openTag.match(regex);
  return match && match[1] !== undefined ? decodeXmlEntitiesSafe(match[1]).trim() : null;
}

const MAX_JSON_DEPTH = 48;

export function parseSafeJsonValue(text: string): unknown {
  const parsed = JSON.parse(text) as unknown;
  assertSafeJsonTree(parsed, 0);
  return parsed;
}

function assertSafeJsonTree(node: unknown, depth: number): void {
  if (depth > MAX_JSON_DEPTH) {
    throw new ParserBombError(
      "UPLOAD_CELL_LIMIT_EXCEEDED",
      400,
      `JSON nesting depth exceeded ${MAX_JSON_DEPTH} levels.`
    );
  }
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    if (node.length > PARSER_BOMB_LIMITS.MAX_CSV_ROWS * 2) {
      throw new ParserBombError(
        "UPLOAD_ROW_LIMIT_EXCEEDED",
        413,
        `JSON array exceeded safe row cap (${node.length} items).`
      );
    }
    for (let i = 0; i < node.length; i++) {
      assertSafeJsonTree(node[i], depth + 1);
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw new ParserBombError(
        "XML_UNSAFE_CONSTRUCT_BLOCKED",
        400,
        `Forbidden prototype-pollution key "${key}" rejected in JSON payload.`
      );
    }
    assertSafeJsonTree(obj[key], depth + 1);
  }
}

export function isJsonRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}
