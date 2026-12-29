import { createHmac } from "crypto";
import assert from "node:assert/strict";
import { EnquirySource, MetaLeadPlatform } from "@prisma/client";
import {
  calculateMetaRetryDelayMs,
  classifyMetaProcessingError,
  extractMetaLeadgenNotifications,
  META_LEAD_MAX_ATTEMPTS,
  normalizeMetaLeadFields,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
} from "../src/lib/meta/meta-webhook-security";

function signBody(body: string, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

function run() {
  const verifyToken = "synthetic_meta_verify_token_123456";
  const appSecret = "synthetic_meta_app_secret_987654321";

  // 1. Webhook GET challenge verification
  const validChallenge = verifyMetaWebhookChallenge({
    mode: "subscribe",
    verifyToken,
    challenge: "1234567890",
    expectedToken: verifyToken,
  });
  assert.equal(validChallenge.valid, true);
  assert.equal(validChallenge.challenge, "1234567890");

  assert.equal(
    verifyMetaWebhookChallenge({
      mode: "unsubscribe",
      verifyToken,
      challenge: "1234567890",
      expectedToken: verifyToken,
    }).valid,
    false
  );
  assert.equal(
    verifyMetaWebhookChallenge({
      mode: "subscribe",
      verifyToken: "wrong_token_value_123456",
      challenge: "1234567890",
      expectedToken: verifyToken,
    }).valid,
    false
  );
  assert.equal(
    verifyMetaWebhookChallenge({
      mode: "subscribe",
      verifyToken: "short",
      challenge: "1234567890",
      expectedToken: "short",
    }).valid,
    false
  );

  // 2. Raw-body X-Hub-Signature-256 HMAC validation
  const rawBody = JSON.stringify({
    object: "page",
    entry: [
      {
        id: "11223344",
        changes: [
          {
            field: "leadgen",
            value: { leadgen_id: "99887766", page_id: "11223344", form_id: "554433" },
          },
        ],
      },
    ],
  });
  const validSig = signBody(rawBody, appSecret);
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signatureHeader: validSig, appSecret }),
    true
  );
  assert.equal(
    verifyMetaWebhookSignature({ rawBody: rawBody + " ", signatureHeader: validSig, appSecret }),
    false
  );
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signatureHeader: validSig, appSecret: "wrong_secret_123456789" }),
    false
  );
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signatureHeader: null, appSecret }),
    false
  );
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signatureHeader: "sha1=abcdef", appSecret }),
    false
  );

  // 3. Payload extraction ignores non-page objects, non-leadgen fields, duplicates & untrusted agencyId
  const extracted = extractMetaLeadgenNotifications({
    object: "page",
    agencyId: "untrusted-attacker-agency-id",
    entry: [
      {
        id: "page_01",
        changes: [
          {
            field: "leadgen",
            value: {
              leadgen_id: "lead_100",
              page_id: "page_01",
              form_id: "form_10",
              ad_id: "ad_5",
              created_time: 1700000000,
              agencyId: "untrusted-nested-agency",
            },
          },
          {
            // Duplicate leadgen_id in same payload must be deduplicated
            field: "leadgen",
            value: {
              leadgen_id: "lead_100",
              page_id: "page_01",
              form_id: "form_10",
            },
          },
          {
            field: "feed",
            value: { leadgen_id: "ignored_feed_event" },
          },
        ],
      },
    ],
  });
  assert.equal(extracted.validObject, true);
  assert.equal(extracted.notifications.length, 1);
  assert.equal(extracted.notifications[0].leadgenId, "lead_100");
  assert.equal(extracted.notifications[0].pageId, "page_01");
  assert.equal(extracted.notifications[0].formId, "form_10");
  assert.ok(!("agencyId" in extracted.notifications[0]));

  assert.equal(extractMetaLeadgenNotifications({ object: "instagram", entry: [] }).validObject, false);
  assert.equal(extractMetaLeadgenNotifications(null).validObject, false);

  // 4. Lead field normalization (full form, Instagram source, attribution)
  const fullNormalized = normalizeMetaLeadFields({
    fieldData: [
      { name: "full_name", values: ["Priya Sharma"] },
      { name: "email", values: ["PRIYA@EXAMPLE.COM"] },
      { name: "phone_number", values: ["+919876543210"] },
      { name: "preferred_destination", values: ["Bali"] },
      { name: "budget", values: ["₹1,50,000"] },
      { name: "number_of_adults", values: ["2"] },
      { name: "children", values: ["1"] },
      { name: "special_requirements", values: ["Honeymoon villa"] },
    ],
    platform: "ig",
    formName: "Bali Luxury Form",
    campaignName: "Summer Bali 2027",
    adName: "Reels Carousel A",
  });
  assert.equal(fullNormalized.name, "Priya Sharma");
  assert.equal(fullNormalized.email, "priya@example.com");
  assert.equal(fullNormalized.phone, "+919876543210");
  assert.equal(fullNormalized.destination, "Bali");
  assert.equal(fullNormalized.budget, 150000);
  assert.equal(fullNormalized.adults, 2);
  assert.equal(fullNormalized.children, 1);
  assert.equal(fullNormalized.platform, MetaLeadPlatform.INSTAGRAM);
  assert.equal(fullNormalized.source, EnquirySource.INSTAGRAM);
  assert.ok(fullNormalized.notes.includes("Honeymoon villa"));
  assert.ok(fullNormalized.notes.includes("Campaign: Summer Bali 2027"));
  assert.equal(fullNormalized.originalFields.preferred_destination, "Bali");

  // 5. Missing/sparse lead fields handled safely
  const sparseNormalized = normalizeMetaLeadFields({
    fieldData: [{ name: "first_name", values: ["Rohan"] }],
    platform: "fb",
  });
  assert.equal(sparseNormalized.name, "Rohan");
  assert.equal(sparseNormalized.email, null);
  assert.equal(sparseNormalized.phone, null);
  assert.equal(sparseNormalized.destination, "General Travel Enquiry");
  assert.equal(sparseNormalized.adults, 1);
  assert.equal(sparseNormalized.children, 0);
  assert.equal(sparseNormalized.platform, MetaLeadPlatform.FACEBOOK);
  assert.equal(sparseNormalized.source, EnquirySource.FACEBOOK);

  // 5b. Unknown/missing platform must NOT guess Instagram from the connected Page
  const unknownPlatformNormalized = normalizeMetaLeadFields({
    fieldData: [{ name: "full_name", values: ["Ananya Patel"] }],
    platform: null,
    campaignName: "Unattributed Campaign",
  });
  assert.equal(unknownPlatformNormalized.platform, MetaLeadPlatform.UNKNOWN);
  assert.equal(unknownPlatformNormalized.source, EnquirySource.FACEBOOK);
  assert.ok(unknownPlatformNormalized.notes.includes("Campaign: Unattributed Campaign"));

  // 6. Exponential retry backoff & error classification
  assert.equal(calculateMetaRetryDelayMs(1), 60_000);
  assert.equal(calculateMetaRetryDelayMs(2), 5 * 60_000);
  assert.equal(calculateMetaRetryDelayMs(META_LEAD_MAX_ATTEMPTS), 180 * 60_000);

  const authErr = classifyMetaProcessingError({ isAuthError: true, message: "token_secret_xyz" });
  assert.equal(authErr.retryable, false);
  assert.equal(authErr.markIntegrationExpired, true);
  assert.ok(!authErr.sanitizedMessage.includes("token_secret_xyz"));

  const permErr = classifyMetaProcessingError({ isPermissionError: true });
  assert.equal(permErr.retryable, false);
  assert.equal(permErr.markIntegrationExpired, false);

  const rateErr = classifyMetaProcessingError({ isRateLimit: true });
  assert.equal(rateErr.retryable, true);

  const transientErr = classifyMetaProcessingError({ isTransient: true });
  assert.equal(transientErr.retryable, true);

  console.log("META_WEBHOOK_TESTS: PASS (6/6 groups)");
}

run();
