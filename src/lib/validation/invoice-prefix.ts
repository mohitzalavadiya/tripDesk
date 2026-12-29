export const MAX_INVOICE_PREFIX_LENGTH = 20;
export const DEFAULT_INVOICE_PREFIX = "INV";

export function isLegacyDefaultInvoiceTerms(terms?: string | null): boolean {
  const trimmed = terms?.trim();
  if (!trimmed) return true;
  return (
    trimmed.includes("3. CHEQUE : Cheques should be drawn in favour of Dolphin Tours and Travels.") &&
    (trimmed.includes("5. Subject to MUMBAI Jurisdiction Only.") ||
      trimmed.includes("5. Subject to Gujarat Jurisdiction Only."))
  );
}

export function buildDefaultInvoiceTerms(agencyName?: string | null): string {
  const payee = agencyName?.trim() || "the Agency";
  return [
    "1. All Amount in INR Only",
    "2. CASH : Payment is to be made directly to the office.",
    `3. CHEQUE : Cheques should be drawn in favour of ${payee}.`,
    "4. RECEIPTS : Official receipts duly signed will be considered valid.",
    "5. Subject to GUJARAT Jurisdiction Only.",
  ].join("\n");
}

export interface PrefixValidationResult {
  valid: boolean;
  normalized: string | null;
  error?: string;
}

/**
 * Computes the Indian Financial Year (1 April – 31 March) in Asia/Kolkata timezone.
 * Examples:
 * - 2026-03-31 IST -> "25-26"
 * - 2026-04-01 IST -> "26-27"
 * - 2027-03-31 IST -> "26-27"
 * - 2027-04-01 IST -> "27-28"
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);

  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;

  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

/**
 * Validates and normalizes an agency's base invoice number prefix.
 * - `null` or `undefined` clears the custom prefix (reverts to default `INV`).
 * - Empty string after trimming is rejected.
 * - Only alphanumeric characters and single separators (`-`, `_`, `/`) are allowed.
 */
export function validateInvoicePrefix(raw: string | null | undefined): PrefixValidationResult {
  if (raw === null || raw === undefined) {
    return { valid: true, normalized: null };
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      normalized: null,
      error: "Invoice prefix cannot be empty. Clear the setting to use the default INV prefix.",
    };
  }

  if (trimmed.length > MAX_INVOICE_PREFIX_LENGTH) {
    return {
      valid: false,
      normalized: null,
      error: `Invoice prefix must be at most ${MAX_INVOICE_PREFIX_LENGTH} characters.`,
    };
  }

  if (!/^[A-Za-z0-9](?:[A-Za-z0-9/_-]*[A-Za-z0-9])?$/.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      error:
        "Invoice prefix may only contain letters, numbers, '-', '_', or '/', and must start and end with a letter or number.",
    };
  }

  if (/[-_/]{2,}/.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      error: "Invoice prefix cannot contain consecutive separators (e.g. '--' or '//').",
    };
  }

  if (/[-_/]\d{4,}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      error: "Do not include the numeric sequence (e.g. -0001) in the prefix; it is appended automatically.",
    };
  }

  return { valid: true, normalized: trimmed };
}

/**
 * Formats an invoice number with Financial Year and 4-digit minimum zero-padding:
 * `${PREFIX}-${FY}-${NNNN}` (e.g. `TRIPMAIN-26-27-0001` or `INV-26-27-0001`).
 * Continues naturally beyond 9999 (e.g. `TRIPMAIN-26-27-10000`).
 */
export function formatInvoiceNumber(
  prefix: string | null | undefined,
  financialYear: string,
  sequenceNumber: number
): string {
  const paddedSeq = String(sequenceNumber).padStart(4, "0");
  const trimmed = prefix?.trim();
  if (!trimmed) {
    return `${DEFAULT_INVOICE_PREFIX}-${paddedSeq}`;
  }
  return `${trimmed}-${financialYear}-${paddedSeq}`;
}
