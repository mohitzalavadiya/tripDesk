export type MetaLeadImportStatus =
  | "IMPORTED"
  | "ENQUIRY_ONLY"
  | "CUSTOMER_ONLY"
  | "ATTRIBUTION_ONLY";

export interface MetaLeadImportStatusMeta {
  label: string;
  tone: "emerald" | "blue" | "slate";
}

function hasLinkedId(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Classifies a sanitized MetaLeadImport record based on its persisted CRM links.
 * Never inspects or exposes personal lead data.
 */
export function classifyMetaImportStatus(item: {
  customerId?: string | null;
  enquiryId?: string | null;
}): MetaLeadImportStatus {
  const hasCustomer = hasLinkedId(item.customerId);
  const hasEnquiry = hasLinkedId(item.enquiryId);

  if (hasCustomer && hasEnquiry) return "IMPORTED";
  if (hasEnquiry) return "ENQUIRY_ONLY";
  if (hasCustomer) return "CUSTOMER_ONLY";
  return "ATTRIBUTION_ONLY";
}

export function getMetaImportStatusMeta(status: MetaLeadImportStatus): MetaLeadImportStatusMeta {
  switch (status) {
    case "IMPORTED":
      return { label: "Customer & Enquiry", tone: "emerald" };
    case "ENQUIRY_ONLY":
      return { label: "Enquiry linked", tone: "blue" };
    case "CUSTOMER_ONLY":
      return { label: "Customer linked", tone: "blue" };
    case "ATTRIBUTION_ONLY":
      return { label: "Attribution only", tone: "slate" };
  }
}

function normalizeDisplayValue(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toUpperCase() === "UNKNOWN") return null;
  return trimmed;
}

/**
 * Formats the Meta platform badge for Recent Imports without showing raw "UNKNOWN".
 */
export function formatMetaImportPlatformLabel(platform?: string | null): string {
  const normalized = normalizeDisplayValue(platform);
  if (!normalized) return "Meta Lead";

  const upper = normalized.toUpperCase();
  if (upper === "FACEBOOK") return "Facebook";
  if (upper === "INSTAGRAM") return "Instagram";
  return normalized;
}

/**
 * Returns a safe, non-PII display title for a Recent Import row.
 * Uses genuine campaign/ad attribution names when available; otherwise "Meta Lead".
 */
export function getMetaImportDisplayTitle(item: {
  campaignName?: string | null;
  adName?: string | null;
}): string {
  return (
    normalizeDisplayValue(item.campaignName) ??
    normalizeDisplayValue(item.adName) ??
    "Meta Lead"
  );
}
