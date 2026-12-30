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
