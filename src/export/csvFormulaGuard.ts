/**
 * Canonical RFC-4180 CSV Serializer & Formula-Injection (DDE) Defense.
 *
 * Pure zero-dependency module (browser- and Node.js-safe):
 * - Strips zero-width and bidirectional format characters before checking formula
 *   triggers so obfuscated cells (`\u200B=cmd`, `\uFEFF+1`, `\u202E=...`) cannot
 *   bypass neutralization.
 * - Neutralizes ASCII (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`, `|`) and full-width
 *   Unicode (`\uFF1D`, `\uFF0B`, `\uFF0D`, `\uFF20`, `\uFF5C`) formula prefixes.
 * - Formats numeric cells strictly from `bigint` minor units (0 float math).
 */

export type CsvMinorExponent = 0 | 2 | 3;

export type CsvCell =
  | string
  | null
  | undefined
  | { readonly kind: "numeric_minor"; readonly amountMinor: bigint; readonly exponent?: CsvMinorExponent }
  | { readonly kind: "integer"; readonly value: bigint | number }
  | { readonly kind: "boolean"; readonly value: boolean };

/** Zero-width, soft-hyphen, BOM, and bidirectional control characters used to obfuscate formula prefixes. */
export const INVISIBLE_FORMAT_CHARS_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g;

/** ASCII and full-width Unicode spreadsheet formula/DDE prefix characters. */
export const CSV_FORMULA_PREFIX_REGEX = /^[=+\-@\t\r\n|\uFF1D\uFF0B\uFF0D\uFF20\uFF5C]/;

const STRICT_SIGNED_DECIMAL_REGEX = /^-?\d+(\.\d+)?$/;

/** Construct an explicit BigInt minor-unit numeric CSV cell (not quoted as text formula). */
export function csvNumericCell(
  amountMinor: bigint,
  exponent: CsvMinorExponent = 2
): Extract<CsvCell, { readonly kind: "numeric_minor" }> {
  return { kind: "numeric_minor", amountMinor, exponent };
}

/** Construct an explicit integer CSV cell. */
export function csvIntCell(
  value: bigint | number
): Extract<CsvCell, { readonly kind: "integer" }> {
  return { kind: "integer", value };
}

/** Construct an explicit boolean CSV cell. */
export function csvBoolCell(
  value: boolean
): Extract<CsvCell, { readonly kind: "boolean" }> {
  return { kind: "boolean", value };
}

/**
 * Parse a decimal string or finite number into exact `bigint` minor units using string splitting
 * only (0 floating-point multiplication or division). Invalid inputs return `0n`.
 */
export function parseDecimalToMinorBigInt(
  raw: string | number | bigint | null | undefined,
  exponent: CsvMinorExponent = 2
): bigint {
  if (raw === null || raw === undefined) return 0n;
  if (typeof raw === "bigint") return raw;
  const text = (typeof raw === "number" ? (Number.isFinite(raw) ? String(raw) : "0") : String(raw))
    .replace(/,/g, "")
    .trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return 0n;
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = match[2] ?? "0";
  const fracRaw = match[3] ?? "";
  if (exponent === 0) {
    return sign * BigInt(whole);
  }
  const fracPadded = fracRaw.slice(0, exponent).padEnd(exponent, "0");
  return sign * (BigInt(whole) * 10n ** BigInt(exponent) + BigInt(fracPadded));
}

/** Convert a legacy decimal scalar into a formula-safe numeric CSV cell without float math. */
export function csvDecimalStringCell(
  raw: string | number | bigint | null | undefined,
  exponent: CsvMinorExponent = 2
): Extract<CsvCell, { readonly kind: "numeric_minor" }> {
  return csvNumericCell(parseDecimalToMinorBigInt(raw, exponent), exponent);
}

/**
 * Fast-path check for plain safe ASCII strings that cannot require DDE neutralization
 * or invisible/control/newline sanitization. When `forbidCommaAndQuote` is true,
 * also ensures RFC-4180 quoting (`"`, `,`) is unnecessary so the cell returns as-is.
 */
function isPlainSafeAsciiCsvText(text: string, forbidCommaAndQuote: boolean): boolean {
  const len = text.length;
  if (len === 0) return true;
  const c0 = text.charCodeAt(0);
  if (
    c0 <= 32 ||
    c0 >= 127 ||
    c0 === 61 || // '='
    c0 === 43 || // '+'
    c0 === 45 || // '-'
    c0 === 64 || // '@'
    c0 === 124 || // '|'
    (forbidCommaAndQuote && (c0 === 34 || c0 === 44))
  ) {
    return false;
  }
  for (let i = 1; i < len; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 32 || c >= 127 || (forbidCommaAndQuote && (c === 34 || c === 44))) {
      return false;
    }
  }
  return true;
}

/**
 * Neutralize an untrusted text cell against CSV / Spreadsheet Formula Injection (DDE)
 * and flatten embedded CR/LF characters so untrusted narrations cannot forge extra rows.
 */
export function sanitizeCsvTextCell(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string" && isPlainSafeAsciiCsvText(value, false)) {
    return value;
  }
  const stripped = String(value).replace(INVISIBLE_FORMAT_CHARS_REGEX, "");
  if (stripped.length === 0) {
    return "";
  }

  const startsControl = /^[\t\r\n]/.test(stripped);
  const trimmedLeading = stripped.trimStart();
  const needsFormulaEscape =
    startsControl || CSV_FORMULA_PREFIX_REGEX.test(trimmedLeading);

  const singleLine = stripped.replace(/[\r\n]+/g, " ");
  return needsFormulaEscape ? `'${singleLine}` : singleLine;
}

const MINOR_DIVISOR_BY_EXPONENT: Readonly<Record<CsvMinorExponent, bigint>> = {
  0: 1n,
  2: 100n,
  3: 1000n,
};

/**
 * Format an exact `bigint` minor-unit balance into a decimal string without floating-point arithmetic.
 * Guarantees strict numeric syntax (`^-?\d+(\.\d+)?$`) safe for spreadsheet SUM ranges.
 */
export function formatCsvNumericMinorCell(
  amountMinor: bigint,
  exponent: CsvMinorExponent = 2
): string {
  const isNeg = amountMinor < 0n;
  const absVal = isNeg ? -amountMinor : amountMinor;

  let formatted: string;
  if (exponent === 0) {
    formatted = `${isNeg ? "-" : ""}${absVal.toString()}`;
  } else {
    const divisor = MINOR_DIVISOR_BY_EXPONENT[exponent] ?? 10n ** BigInt(exponent);
    const whole = (absVal / divisor).toString();
    const frac = (absVal % divisor).toString().padStart(exponent, "0");
    formatted = `${isNeg ? "-" : ""}${whole}.${frac}`;
  }

  if (!STRICT_SIGNED_DECIMAL_REGEX.test(formatted)) {
    throw new Error(`Invalid CSV numeric minor format: ${formatted}`);
  }
  return formatted;
}

/** Format an integer cell safely (rejects NaN / Infinity). */
export function formatCsvIntegerCell(value: bigint | number): string {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error(`CSV integer cell requires a safe integer, received: ${String(value)}`);
  }
  return String(value);
}

/** Escape an already-sanitized scalar string according to RFC-4180. */
export function escapeRfc4180Field(sanitizedValue: string): string {
  const len = sanitizedValue.length;
  for (let i = 0; i < len; i += 1) {
    const c = sanitizedValue.charCodeAt(i);
    if (c === 34 || c === 44 || c === 13 || c === 10) {
      return `"${sanitizedValue.replace(/"/g, '""')}"`;
    }
  }
  return sanitizedValue;
}

/** Format any typed CsvCell into a sanitized, RFC-4180-escaped CSV field. */
export function formatCsvCell(cell: CsvCell): string {
  if (typeof cell === "string") {
    return isPlainSafeAsciiCsvText(cell, true)
      ? cell
      : escapeRfc4180Field(sanitizeCsvTextCell(cell));
  }
  if (cell === null || cell === undefined) {
    return "";
  }
  if (typeof cell === "object") {
    if (cell.kind === "numeric_minor") {
      return escapeRfc4180Field(
        formatCsvNumericMinorCell(cell.amountMinor, cell.exponent ?? 2)
      );
    }
    if (cell.kind === "integer") {
      return escapeRfc4180Field(formatCsvIntegerCell(cell.value));
    }
    return cell.value ? "TRUE" : "FALSE";
  }
  return escapeRfc4180Field(sanitizeCsvTextCell(""));
}

export interface SerializeCsvOptions {
  /** Prepend UTF-8 BOM (`\uFEFF`) so Excel renders `₹` accurately on Windows. Default: true. */
  readonly includeBom?: boolean;
  /** RFC-4180 recommends CRLF (`\r\n`). Default: `\r\n`. */
  readonly lineEnding?: "\r\n" | "\n";
  /** Include trailing line ending after final row. Default: false. */
  readonly trailingNewline?: boolean;
}

/** Serialize one single CSV row from typed CsvCell entries. */
export function serializeRfc4180Row(row: readonly CsvCell[]): string {
  const len = row.length;
  if (len === 0) return "";
  let line = formatCsvCell(row[0]);
  for (let i = 1; i < len; i += 1) {
    line += `,${formatCsvCell(row[i])}`;
  }
  return line;
}

/** Canonical alias compatible with Suranyx legacy CSV row guard naming (`#47` + `Pillar 8.2`). */
export const toSafeCsvRow = serializeRfc4180Row;

/** Wrap already-neutralized CSV lines with UTF-8 BOM (`\uFEFF`) and CRLF (`\r\n`). */
export function finalizeRfc4180CsvDocument(
  serializedLines: readonly string[],
  options: SerializeCsvOptions = {}
): string {
  const includeBom = options.includeBom ?? true;
  const lineEnding = options.lineEnding ?? "\r\n";
  const body =
    serializedLines.join(lineEnding) +
    (options.trailingNewline && serializedLines.length > 0 ? lineEnding : "");
  return includeBom ? `\uFEFF${body}` : body;
}

/**
 * Serialize full RFC-4180 CSV document with optional UTF-8 BOM (`\uFEFF`) and CRLF (`\r\n`).
 */
export function serializeRfc4180Csv(
  headers: readonly string[] | null,
  rows: readonly (readonly CsvCell[])[],
  options: SerializeCsvOptions = {}
): string {
  const lines: string[] = [];

  if (headers && headers.length > 0) {
    lines.push(toSafeCsvRow(headers));
  }
  for (const row of rows) {
    lines.push(toSafeCsvRow(row));
  }

  return finalizeRfc4180CsvDocument(lines, options);
}
