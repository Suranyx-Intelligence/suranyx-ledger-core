export const PARSER_BOMB_LIMITS = {
  MAX_UPLOAD_BYTES: 4 * 1024 * 1024, // 4.0 MB (below Vercel 4.5 MB limit)
  MAX_CSV_ROWS: 25_000,
  MAX_CSV_COLUMNS: 64,
  MAX_CSV_LINE_CHARS: 32_768,
  MAX_CSV_CELL_CHARS: 4_096,
  MAX_XML_TAGS: 100_000,
  MAX_XML_DEPTH: 32,
  MAX_TALLY_VOUCHERS: 25_000,
  MAX_ZIP_ENTRIES: 100,
  MAX_ZIP_UNCOMPRESSED_BYTES: 20 * 1024 * 1024, // 20 MB
  MAX_ZIP_EXPANSION_RATIO: 50,
  MAX_PDF_PAGES: 250,
} as const;

export type ParserBombErrorCode =
  | "UPLOAD_BYTES_LIMIT_EXCEEDED"
  | "UPLOAD_ROW_LIMIT_EXCEEDED"
  | "UPLOAD_COLUMN_LIMIT_EXCEEDED"
  | "UPLOAD_CELL_LIMIT_EXCEEDED"
  | "XML_UNSAFE_CONSTRUCT_BLOCKED"
  | "UPLOAD_ARCHIVE_BOMB_BLOCKED"
  | "PDF_PAGE_LIMIT_EXCEEDED"
  | "PDF_PASSWORD_PROTECTED";

export class ParserBombError extends Error {
  constructor(
    public readonly code: ParserBombErrorCode,
    public readonly httpStatus: 400 | 413 | 422,
    message: string
  ) {
    super(message);
    this.name = "ParserBombError";
  }
}

/**
 * Linear O(N) CSV/TSV pre-parse structural guard.
 * Blocks row bombs (>25k rows), column bombs (>64 cols), single-line bombs (>32k chars),
 * and cell bombs (>4k chars) without ReDoS-prone regexes.
 */
const UTF8_ENCODER = new TextEncoder();

export function assertSafeCsvStructure(csvContent: string): void {
  const byteLen = UTF8_ENCODER.encode(csvContent).byteLength;
  if (byteLen > PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES) {
    throw new ParserBombError(
      "UPLOAD_BYTES_LIMIT_EXCEEDED",
      413,
      `CSV payload (${byteLen} bytes) exceeds 4 MB upload limit.`
    );
  }

  let rowCount = 1;
  let lineLen = 0;
  let colCount = 1;
  let cellLen = 0;
  let inQuotes = false;

  for (let i = 0; i < csvContent.length; i += 1) {
    const ch = csvContent.charCodeAt(i);
    if (ch === 34) {
      // '"' toggle (handles "" escaped quotes cleanly in O(1))
      inQuotes = !inQuotes;
      lineLen += 1;
      cellLen += 1;
    } else if (!inQuotes && (ch === 44 || ch === 9 || ch === 59)) {
      // ',', '\t', or ';' delimiter
      colCount += 1;
      if (colCount > PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS) {
        throw new ParserBombError(
          "UPLOAD_COLUMN_LIMIT_EXCEEDED",
          400,
          `CSV column count exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_CSV_COLUMNS} columns).`
        );
      }
      cellLen = 0;
      lineLen += 1;
    } else if (!inQuotes && ch === 10) {
      // '\n' row boundary
      rowCount += 1;
      if (rowCount > PARSER_BOMB_LIMITS.MAX_CSV_ROWS) {
        throw new ParserBombError(
          "UPLOAD_ROW_LIMIT_EXCEEDED",
          413,
          `CSV row count exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_CSV_ROWS} rows per statement).`
        );
      }
      lineLen = 0;
      colCount = 1;
      cellLen = 0;
    } else {
      lineLen += 1;
      cellLen += 1;
    }

    if (lineLen > PARSER_BOMB_LIMITS.MAX_CSV_LINE_CHARS) {
      throw new ParserBombError(
        "UPLOAD_CELL_LIMIT_EXCEEDED",
        400,
        `CSV single-line length exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_CSV_LINE_CHARS} chars).`
      );
    }
    if (cellLen > PARSER_BOMB_LIMITS.MAX_CSV_CELL_CHARS) {
      throw new ParserBombError(
        "UPLOAD_CELL_LIMIT_EXCEEDED",
        400,
        `CSV cell length exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_CSV_CELL_CHARS} chars).`
      );
    }
  }
}

/**
 * Structural XML XXE, Billion-Laughs, Processing-Instruction & Nesting-Depth Guard.
 */
export function assertSafeTallyXml(xmlContent: string): void {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xmlContent)) {
    throw new ParserBombError(
      "XML_UNSAFE_CONSTRUCT_BLOCKED",
      400,
      "XML_UNSAFE_CONSTRUCT_BLOCKED: DOCTYPE and ENTITY declarations are forbidden."
    );
  }
  if (/\b(?:SYSTEM|PUBLIC)\s+["']/i.test(xmlContent)) {
    throw new ParserBombError(
      "XML_UNSAFE_CONSTRUCT_BLOCKED",
      400,
      "XML_UNSAFE_CONSTRUCT_BLOCKED: External SYSTEM/PUBLIC entity references are forbidden."
    );
  }
  if (/<\?(?!xml(?:\s|\?>))/i.test(xmlContent)) {
    throw new ParserBombError(
      "XML_UNSAFE_CONSTRUCT_BLOCKED",
      400,
      "XML_UNSAFE_CONSTRUCT_BLOCKED: Arbitrary XML processing instructions are forbidden."
    );
  }

  let depth = 0;
  let tagCount = 0;
  let voucherCount = 0;
  const tagRegex = /<\s*(\/?)\s*([A-Za-z_][\w:.-]*)([^>]*)>/g;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(xmlContent)) !== null) {
    tagCount += 1;
    if (tagCount > PARSER_BOMB_LIMITS.MAX_XML_TAGS) {
      throw new ParserBombError(
        "XML_UNSAFE_CONSTRUCT_BLOCKED",
        400,
        `XML tag count exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_XML_TAGS} tags).`
      );
    }

    const isClosing = match[1] === "/";
    const tagName = match[2].toUpperCase();
    const attrs = match[3] || "";
    const isSelfClosing = attrs.trimEnd().endsWith("/");

    if (!isClosing && tagName === "VOUCHER") {
      voucherCount += 1;
      if (voucherCount > PARSER_BOMB_LIMITS.MAX_TALLY_VOUCHERS) {
        throw new ParserBombError(
          "UPLOAD_ROW_LIMIT_EXCEEDED",
          413,
          `Tally XML voucher count exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_TALLY_VOUCHERS} vouchers).`
        );
      }
    }

    if (isClosing) {
      depth = depth > 0 ? depth - 1 : 0;
    } else if (!isSelfClosing) {
      depth += 1;
      if (depth > PARSER_BOMB_LIMITS.MAX_XML_DEPTH) {
        throw new ParserBombError(
          "XML_UNSAFE_CONSTRUCT_BLOCKED",
          400,
          `XML nesting depth exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_XML_DEPTH} levels).`
        );
      }
    }
  }
}

export interface ZipArchiveEntryMeta {
  readonly name: string;
  readonly compressedBytes: number;
  readonly uncompressedBytes: number;
}

/**
 * Inspects ZIP/XLSX central-directory entries BEFORE inflating into memory.
 */
export function assertSafeZipArchiveEntries(entries: readonly ZipArchiveEntryMeta[]): void {
  if (entries.length > PARSER_BOMB_LIMITS.MAX_ZIP_ENTRIES) {
    throw new ParserBombError(
      "UPLOAD_ARCHIVE_BOMB_BLOCKED",
      413,
      `Archive entry count (${entries.length}) exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_ZIP_ENTRIES}).`
    );
  }

  let totalUncompressed = 0;
  for (const entry of entries) {
    if (
      entry.name.includes("..") ||
      entry.name.startsWith("/") ||
      entry.name.startsWith("\\")
    ) {
      throw new ParserBombError(
        "UPLOAD_ARCHIVE_BOMB_BLOCKED",
        413,
        `Unsafe archive entry path rejected: ${entry.name}`
      );
    }

    totalUncompressed += entry.uncompressedBytes > 0 ? entry.uncompressedBytes : 0;
    if (totalUncompressed > PARSER_BOMB_LIMITS.MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new ParserBombError(
        "UPLOAD_ARCHIVE_BOMB_BLOCKED",
        413,
        `Archive uncompressed size exceeds 20 MB safety ceiling.`
      );
    }

    const effectiveCompressed = entry.compressedBytes > 1 ? entry.compressedBytes : 1;
    if (
      entry.uncompressedBytes > 0 &&
      entry.compressedBytes >= 0 &&
      entry.uncompressedBytes > effectiveCompressed * PARSER_BOMB_LIMITS.MAX_ZIP_EXPANSION_RATIO
    ) {
      throw new ParserBombError(
        "UPLOAD_ARCHIVE_BOMB_BLOCKED",
        413,
        `Archive expansion ratio exceeds ${PARSER_BOMB_LIMITS.MAX_ZIP_EXPANSION_RATIO}:1 zip-bomb limit.`
      );
    }
  }
}

/**
 * Pre-parse guard for PDF byte limits, page-count ceiling, and encrypted-PDF classification.
 */
export function assertSafePdfUpload(params: {
  readonly byteLength: number;
  readonly pageCount?: number;
  readonly isPasswordProtected?: boolean;
}): void {
  if (params.byteLength > PARSER_BOMB_LIMITS.MAX_UPLOAD_BYTES) {
    throw new ParserBombError(
      "UPLOAD_BYTES_LIMIT_EXCEEDED",
      413,
      `PDF payload exceeds 4 MB upload limit.`
    );
  }
  if (params.isPasswordProtected) {
    throw new ParserBombError(
      "PDF_PASSWORD_PROTECTED",
      422,
      "Bank statement PDF is password-protected. Under zero-retention policy, Suranyx never accepts PDF passwords; export an unencrypted CSV from NetBanking instead."
    );
  }
  if (
    typeof params.pageCount === "number" &&
    params.pageCount > PARSER_BOMB_LIMITS.MAX_PDF_PAGES
  ) {
    throw new ParserBombError(
      "PDF_PAGE_LIMIT_EXCEEDED",
      413,
      `PDF page count (${params.pageCount}) exceeds safety cap (${PARSER_BOMB_LIMITS.MAX_PDF_PAGES} pages).`
    );
  }
}
