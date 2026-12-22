/**
 * Timezone-invariant IST (Asia/Kolkata) calendar date helpers.
 * Pure TypeScript with zero external dependencies (Node & browser safe).
 */

const IST_OFFSET_MS = 330 * 60 * 1000;

const MONTH_NAME_MAP: Readonly<Record<string, string>> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

export function toISTCalendarDate(input: Date | string = new Date()): string {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid date string for toISTCalendarDate: "${input}"`);
    }
    const ist = new Date(parsed.getTime() + IST_OFFSET_MS);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
    const d = String(ist.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  const ist = new Date(input.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getISTDateString(date: Date = new Date()): string {
  return toISTCalendarDate(date);
}

function isValidIsoParts(y: number, m: number, d: number): boolean {
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() + 1 === m &&
    check.getUTCDate() === d
  );
}

/**
 * Parses Indian & global bank date strings without UTC-midnight shifts.
 * Supports YYYY-MM-DD, DD/MM/YYYY (default), MM/DD/YYYY (US banks via order="MDY"),
 * DD-MM-YYYY, DD-MMM-YYYY, and full-month DD-December-YYYY.
 */
export function parseBankCalendarDate(
  raw: string | null | undefined,
  order: "DMY" | "MDY" = "DMY"
): string | null {
  if (!raw) return null;
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s) return null;

  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T|$|\s)/.exec(s);
  if (iso) {
    const y = Number.parseInt(iso[1] ?? "0", 10);
    const m = Number.parseInt(iso[2] ?? "0", 10);
    const d = Number.parseInt(iso[3] ?? "0", 10);
    if (isValidIsoParts(y, m, d)) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  const dmyName = /^(\d{1,2})[-/\s]([A-Za-z]{3,9})[-/\s,]+\s*(\d{2,4})$/.exec(s);
  if (dmyName) {
    const d = Number.parseInt(dmyName[1] ?? "0", 10);
    const monthKey = (dmyName[2] ?? "").toLowerCase();
    const mm = MONTH_NAME_MAP[monthKey];
    let y = Number.parseInt(dmyName[3] ?? "0", 10);
    if (y < 100) y += 2000;
    const m = mm ? Number.parseInt(mm, 10) : 0;
    if (mm && isValidIsoParts(y, m, d)) {
      return `${y}-${mm}-${String(d).padStart(2, "0")}`;
    }
  }

  const numParts = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (numParts) {
    const p1 = Number.parseInt(numParts[1] ?? "0", 10);
    const p2 = Number.parseInt(numParts[2] ?? "0", 10);
    let y = Number.parseInt(numParts[3] ?? "0", 10);
    if (y < 100) y += 2000;
    const m = order === "MDY" ? p1 : p2;
    const d = order === "MDY" ? p2 : p1;
    if (isValidIsoParts(y, m, d)) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return null;
}
