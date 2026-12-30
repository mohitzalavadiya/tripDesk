import { createHmac, timingSafeEqual } from "crypto";
import { EnquirySource, MetaLeadPlatform } from "@prisma/client";
import "server-only";

export const META_LEAD_MAX_ATTEMPTS = 5;
export const META_RETRY_BACKOFF_MINUTES = [1, 5, 15, 60, 180] as const;

export interface MetaWebhookChallengeResult {
  valid: boolean;
  challenge?: string;
  reason?: string;
}

/**
 * Validates Meta webhook GET subscription verification challenge.
 * Uses constant-time comparison against META_WEBHOOK_VERIFY_TOKEN.
 */
export function verifyMetaWebhookChallenge(params: {
  mode: string | null;
  verifyToken: string | null;
  challenge: string | null;
  expectedToken: string | null | undefined;
}): MetaWebhookChallengeResult {
  const expected = params.expectedToken?.trim();
  if (!expected || expected.length < 16) {
    return { valid: false, reason: "Webhook verify token is not configured." };
  }

  if (params.mode !== "subscribe") {
    return { valid: false, reason: "Invalid hub.mode." };
  }

  if (!params.verifyToken || !params.challenge) {
    return { valid: false, reason: "Missing hub.verify_token or hub.challenge." };
  }

  const providedBuf = Buffer.from(params.verifyToken, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: "Invalid verify token." };
  }

  return { valid: true, challenge: params.challenge };
}

/**
 * Validates Meta's `X-Hub-Signature-256` header against the exact raw request body
 * using HMAC-SHA256 and constant-time comparison.
 */
export function verifyMetaWebhookSignature(params: {
  rawBody: string | Buffer;
  signatureHeader: string | null;
  appSecret: string | null | undefined;
}): boolean {
  const secret = params.appSecret?.trim();
  if (!secret || secret.length < 16) {
    return false;
  }

  const header = params.signatureHeader?.trim();
  if (!header || !/^sha256=[0-9a-f]{64}$/i.test(header)) {
    return false;
  }

  const providedHex = header.slice("sha256=".length).toLowerCase();
  const expectedHex = createHmac("sha256", secret)
    .update(params.rawBody)
    .digest("hex")
    .toLowerCase();

  const providedBuf = Buffer.from(providedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}

export interface ExtractedMetaLeadgenNotification {
  pageId: string;
  formId: string | null;
  leadgenId: string;
  adId: string | null;
  adgroupId: string | null;
  createdTime: number | null;
}

/**
 * Strictly validates and extracts supported Page `leadgen` events from a Meta webhook payload.
 * Never trusts or forwards any agencyId or extraneous fields supplied in the payload.
 */
export function extractMetaLeadgenNotifications(payload: unknown): {
  validObject: boolean;
  notifications: ExtractedMetaLeadgenNotification[];
} {
  if (!payload || typeof payload !== "object") {
    return { validObject: false, notifications: [] };
  }

  const root = payload as Record<string, unknown>;
  if (root.object !== "page" || !Array.isArray(root.entry)) {
    return { validObject: false, notifications: [] };
  }

  const notifications: ExtractedMetaLeadgenNotification[] = [];
  const seenLeadgenIds = new Set<string>();

  for (const entry of root.entry) {
    if (!entry || typeof entry !== "object") continue;
    const entryObj = entry as Record<string, unknown>;
    const entryPageId = typeof entryObj.id === "string" ? entryObj.id.trim() : "";
    if (!Array.isArray(entryObj.changes)) continue;

    for (const change of entryObj.changes) {
      if (!change || typeof change !== "object") continue;
      const changeObj = change as Record<string, unknown>;
      if (changeObj.field !== "leadgen") continue;
      if (!changeObj.value || typeof changeObj.value !== "object") continue;

      const value = changeObj.value as Record<string, unknown>;
      const leadgenId = normalizeIdField(value.leadgen_id);
      const pageId = normalizeIdField(value.page_id) || entryPageId;

      if (!leadgenId || !pageId || seenLeadgenIds.has(leadgenId)) {
        continue;
      }

      seenLeadgenIds.add(leadgenId);
      notifications.push({
        pageId,
        formId: normalizeIdField(value.form_id),
        leadgenId,
        adId: normalizeIdField(value.ad_id),
        adgroupId: normalizeIdField(value.adgroup_id),
        createdTime:
          typeof value.created_time === "number" && Number.isFinite(value.created_time)
            ? value.created_time
            : null,
      });
    }
  }

  return { validObject: true, notifications };
}

function normalizeIdField(raw: unknown): string | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 && /^[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : null;
  }
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0) {
    return String(raw);
  }
  return null;
}

export interface MetaLeadFieldEntry {
  name?: string;
  values?: string[];
}

export interface NormalizedMetaLead {
  name: string;
  email: string | null;
  phone: string | null;
  destination: string;
  budget: number | null;
  adults: number;
  children: number;
  startDate: string | null;
  notes: string;
  platform: MetaLeadPlatform;
  source: EnquirySource;
  originalFields: Record<string, string>;
}

/**
 * Normalizes arbitrary Meta Instant Form `field_data` into TripDesk CRM fields.
 * Handles missing/optional fields gracefully and preserves original labels/values.
 */
export function normalizeMetaLeadFields(params: {
  fieldData?: MetaLeadFieldEntry[] | null;
  platform?: string | null;
  formName?: string | null;
  campaignName?: string | null;
  adName?: string | null;
}): NormalizedMetaLead {
  const rawFields: Record<string, string> = {};
  const entries = Array.isArray(params.fieldData) ? params.fieldData : [];

  for (const entry of entries) {
    const key = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!key) continue;
    const values = Array.isArray(entry.values)
      ? entry.values.map((v) => String(v ?? "").trim()).filter(Boolean)
      : [];
    if (values.length === 0) continue;
    rawFields[key] = values.join(", ");
  }

  const lookup = (...candidates: string[]): string | null => {
    for (const candidate of candidates) {
      const target = candidate.toLowerCase();
      for (const [key, value] of Object.entries(rawFields)) {
        const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
        if (normalizedKey === target && value.trim()) {
          return value.trim();
        }
      }
    }
    return null;
  };

  const fullName = lookup("full_name", "fullname", "name", "customer_name", "traveler_name");
  const firstName = lookup("first_name", "firstname", "fname");
  const lastName = lookup("last_name", "lastname", "lname");
  const combinedName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const email = lookup("email", "email_address", "work_email")?.toLowerCase() || null;
  const phone = lookup("phone_number", "phone", "mobile", "mobile_number", "whatsapp_number", "contact_number");
  const destination =
    lookup("destination", "travel_destination", "where_to", "preferred_destination", "tour_package", "package", "city") ||
    params.campaignName?.trim() ||
    params.formName?.trim() ||
    "General Travel Enquiry";

  const budgetRaw = lookup("budget", "estimated_budget", "trip_budget");
  const budget = parseNumericValue(budgetRaw);

  const adultsRaw = lookup("adults", "number_of_adults", "no_of_adults", "travelers", "number_of_travelers", "pax", "guests");
  const adults = Math.max(1, Math.min(100, Math.floor(parseNumericValue(adultsRaw) || 1)));

  const childrenRaw = lookup("children", "number_of_children", "no_of_children", "kids");
  const children = Math.max(0, Math.min(100, Math.floor(parseNumericValue(childrenRaw) || 0)));

  const startDateRaw = lookup("travel_date", "start_date", "departure_date", "preferred_date", "check_in");
  const parsedDate = startDateRaw ? parseOptionalDateIso(startDateRaw) : null;

  const extraNoteLines: string[] = [];
  const customNote = lookup("notes", "note", "message", "comments", "comment", "requirements", "special_requirements");
  if (customNote) {
    extraNoteLines.push(customNote);
  }
  const attributionParts = [
    params.formName ? `Form: ${params.formName}` : null,
    params.campaignName ? `Campaign: ${params.campaignName}` : null,
    params.adName ? `Ad: ${params.adName}` : null,
  ].filter(Boolean);
  if (attributionParts.length > 0) {
    extraNoteLines.push(attributionParts.join(" | "));
  }

  const normalizedPlatform = (params.platform || "").trim().toLowerCase();
  const isInstagram = normalizedPlatform === "ig" || normalizedPlatform === "instagram";
  const isFacebook = normalizedPlatform === "fb" || normalizedPlatform === "facebook";

  const platform: MetaLeadPlatform = isInstagram
    ? MetaLeadPlatform.INSTAGRAM
    : isFacebook
      ? MetaLeadPlatform.FACEBOOK
      : MetaLeadPlatform.UNKNOWN;

  const source: EnquirySource = isInstagram ? EnquirySource.INSTAGRAM : EnquirySource.FACEBOOK;

  return {
    name: fullName || combinedName || (email ? email.split("@")[0] : "Meta Lead"),
    email,
    phone: phone || null,
    destination,
    budget,
    adults,
    children,
    startDate: parsedDate,
    notes: extraNoteLines.join("\n"),
    platform,
    source,
    originalFields: rawFields,
  };
}

function parseNumericValue(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,₹$€£\s]/g, "");
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

function parseOptionalDateIso(raw: string): string | null {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function calculateMetaRetryDelayMs(attemptCount: number): number {
  const idx = Math.max(0, Math.min(attemptCount - 1, META_RETRY_BACKOFF_MINUTES.length - 1));
  return META_RETRY_BACKOFF_MINUTES[idx] * 60 * 1000;
}

export interface ClassifiedMetaError {
  retryable: boolean;
  sanitizedMessage: string;
  markIntegrationExpired: boolean;
}

/**
 * Classifies processing failures into retryable transient vs permanent failures.
 * Never returns raw tokens or personal lead information.
 */
export function classifyMetaProcessingError(err: unknown): ClassifiedMetaError {
  if (err && typeof err === "object") {
    const maybe = err as {
      name?: string;
      message?: string;
      isAuthError?: boolean;
      isPermissionError?: boolean;
      isRateLimit?: boolean;
      isTransient?: boolean;
      code?: number;
    };

    if (maybe.isAuthError) {
      return {
        retryable: false,
        sanitizedMessage: "Meta authorization expired or invalid. Please reconnect the Meta account.",
        markIntegrationExpired: true,
      };
    }

    if (maybe.isPermissionError) {
      return {
        retryable: false,
        sanitizedMessage: "Meta permissions missing or lead unavailable for this Page.",
        markIntegrationExpired: false,
      };
    }

    if (maybe.isRateLimit) {
      return {
        retryable: true,
        sanitizedMessage: "Meta API rate limit reached. Scheduled for automatic retry.",
        markIntegrationExpired: false,
      };
    }

    if (maybe.isTransient) {
      return {
        retryable: true,
        sanitizedMessage: "Temporary Meta API error. Scheduled for automatic retry.",
        markIntegrationExpired: false,
      };
    }

    if (maybe.name === "MetaPermanentLeadError") {
      return {
        retryable: false,
        sanitizedMessage: (maybe.message || "Permanent lead processing error.").slice(0, 240),
        markIntegrationExpired: false,
      };
    }
  }

  return {
    retryable: true,
    sanitizedMessage: "Temporary processing error. Scheduled for automatic retry.",
    markIntegrationExpired: false,
  };
}

/**
 * Computes configurable retention period in days for raw webhook payloads.
 */
export function getMetaRawPayloadRetentionDays(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.META_RAW_PAYLOAD_RETENTION_DAYS || "30", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 30;
  return Math.min(parsed, 365);
}
