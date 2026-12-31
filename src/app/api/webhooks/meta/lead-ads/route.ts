import { logger } from "@/lib/logger";
import {
  extractMetaLeadgenNotifications,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
} from "@/lib/meta/meta-webhook-security";
import { metaLeadIngestionService } from "@/lib/services/meta-lead-ingestion-service";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/webhooks/meta/lead-ads
 * Handles Meta Webhook subscription verification challenge.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const result = verifyMetaWebhookChallenge({
    mode: searchParams.get("hub.mode"),
    verifyToken: searchParams.get("hub.verify_token"),
    challenge: searchParams.get("hub.challenge"),
    expectedToken: process.env.META_WEBHOOK_VERIFY_TOKEN,
  });

  if (!result.valid || !result.challenge) {
    logger.warn("Meta webhook verification challenge rejected", {
      action: "META_WEBHOOK_VERIFY_REJECTED",
      mode: searchParams.get("hub.mode") || undefined,
      reason: result.reason,
    });
    return NextResponse.json(
      { success: false, error: "Webhook verification failed." },
      { status: 403 }
    );
  }

  logger.info("Meta webhook verification challenge accepted", {
    action: "META_WEBHOOK_VERIFY_ACCEPTED",
  });

  return new NextResponse(result.challenge, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/**
 * POST /api/webhooks/meta/lead-ads
 * Receives Meta Page `leadgen` notifications:
 * 1. Verifies raw-body `X-Hub-Signature-256` using HMAC-SHA256 + timing-safe comparison.
 * 2. Validates expected payload shape and ignores untrusted fields/agency IDs.
 * 3. Durably persists events to `meta_lead_events` (idempotent on `leadgenId`).
 * 4. Returns fast 200 OK acknowledgement without running Graph API calls inline.
 */
export async function POST(request: NextRequest) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    logger.warn("Meta webhook request body unreadable", {
      action: "META_WEBHOOK_REJECTED",
      outcome: "body_read_error",
    });
    return NextResponse.json({ success: false, error: "Unable to read body." }, { status: 400 });
  }

  const signature = request.headers.get("x-hub-signature-256");
  const isSignatureValid = verifyMetaWebhookSignature({
    rawBody,
    signatureHeader: signature,
    appSecret: process.env.META_APP_SECRET,
  });

  if (!isSignatureValid) {
    logger.warn("Meta webhook signature rejected", {
      action: "META_WEBHOOK_REJECTED",
      outcome: "invalid_signature",
      signaturePresent: Boolean(signature),
      bodyLength: rawBody.length,
    });
    return NextResponse.json({ success: false, error: "Invalid signature." }, { status: 401 });
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(rawBody);
  } catch {
    logger.warn("Meta webhook invalid JSON payload", {
      action: "META_WEBHOOK_REJECTED",
      outcome: "invalid_json",
      bodyLength: rawBody.length,
    });
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const { validObject, notifications } = extractMetaLeadgenNotifications(parsedPayload);
  if (!validObject) {
    const objectType =
      parsedPayload && typeof parsedPayload === "object"
        ? (parsedPayload as Record<string, unknown>).object
        : undefined;
    logger.warn("Meta webhook unsupported object", {
      action: "META_WEBHOOK_REJECTED",
      outcome: "unsupported_object",
      object: typeof objectType === "string" ? objectType : "unknown",
    });
    return NextResponse.json(
      { success: false, error: "Unsupported webhook object." },
      { status: 400 }
    );
  }

  if (notifications.length === 0) {
    logger.info("Meta webhook received with zero leadgen notifications", {
      action: "META_WEBHOOK_RECEIVED",
      outcome: "no_leadgen_notifications",
      received: 0,
      queued: 0,
      ignored: 0,
      duplicates: 0,
    });
    return NextResponse.json({ success: true, received: 0 }, { status: 200 });
  }

  try {
    const summary = await metaLeadIngestionService.recordWebhookEvents(notifications, {
      source: "WEBHOOK",
    });
    logger.info("Meta webhook events recorded", {
      action: "META_WEBHOOK_RECEIVED",
      outcome: "persisted",
      received: summary.received,
      queued: summary.queued,
      ignored: summary.ignored,
      duplicates: summary.duplicates,
      leadgenIds: notifications.slice(0, 20).map((n) => n.leadgenId),
      pageIds: [...new Set(notifications.map((n) => n.pageId))].slice(0, 20),
      formIds: [...new Set(notifications.map((n) => n.formId).filter(Boolean))].slice(0, 20),
    });
    return NextResponse.json({ success: true, ...summary }, { status: 200 });
  } catch (err) {
    logger.error("Meta webhook event persistence failed", {
      action: "META_WEBHOOK_ERROR",
      outcome: "persistence_failed",
      received: notifications.length,
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { success: false, error: "Failed to persist webhook events." },
      { status: 500 }
    );
  }
}
