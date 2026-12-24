/**
 * Extracts customer-safe hotel notes/inclusions from TripHotel.notes.
 * Never exposes raw ACCOMMODATION_V2 JSON, internal IDs, pricingSource, or costs.
 */
export function formatCustomerSafeHotelNote(notes?: string | null): string | null {
  if (!notes) return null;
  const trimmed = notes.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.__type === "ACCOMMODATION_V2") {
        const parts: string[] = [];
        if (Array.isArray(parsed.inclusions) && parsed.inclusions.length > 0) {
          const names = parsed.inclusions
            .map((inc: { name?: string }) => inc?.name?.trim())
            .filter(Boolean);
          if (names.length > 0) {
            parts.push(`Inclusions: ${names.join(", ")}`);
          }
        }
        if (typeof parsed.complimentaryChildPolicy === "string" && parsed.complimentaryChildPolicy.trim()) {
          parts.push(`Child Policy: ${parsed.complimentaryChildPolicy.trim()}`);
        }
        return parts.length > 0 ? parts.join(" • ") : null;
      }
    } catch {
      // Not valid JSON; fall through to legacy plain-text note
    }
  }

  return trimmed;
}

export type ActivityInclusionStatus = "INCLUDED" | "EXCLUDED" | "UNKNOWN";

/**
 * Classifies an activity's inclusion status from TripActivity.type (ActivityType enum)
 * or legacy isIncluded boolean, without defaulting unknown statuses to INCLUDED.
 */
export function classifyActivityInclusion(act: {
  type?: string | null;
  isIncluded?: boolean | null;
}): ActivityInclusionStatus {
  if (typeof act.type === "string") {
    const normalized = act.type.trim().toUpperCase();
    if (normalized === "INCLUDED") return "INCLUDED";
    if (normalized === "EXCLUDED") return "EXCLUDED";
  }
  if (act.isIncluded === true) return "INCLUDED";
  if (act.isIncluded === false) return "EXCLUDED";
  return "UNKNOWN";
}

/**
 * Strips decorative emojis, pictographs, and dingbat/box symbols unsupported by PDFKit Helvetica
 * while preserving legitimate Unicode letters (including accented and multilingual text), numbers, and punctuation.
 */
export function sanitizePdfActivityName(name: string): string {
  return name
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u25A0-\u25FF\u2600-\u27BF]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
