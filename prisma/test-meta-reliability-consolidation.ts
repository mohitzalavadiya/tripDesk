import assert from "node:assert/strict";
import { ValidationError } from "../src/lib/api";
import {
  deriveMetaPageConnectionState,
  evaluateMetaPermissions,
  getMetaPageConnectionStateMeta,
  isAppSubscribedToLeadgen,
  META_REQUIRED_LEAD_ADS_PERMISSIONS,
} from "../src/lib/meta/meta-connection-state";
import { createMetaGraphClient, MetaGraphApiError } from "../src/lib/meta/meta-graph-client";
import prisma from "../src/lib/prisma";
import { encryptMetaToken, getMetaTokenKeyRingFromEnv } from "../src/lib/security/token-crypto";
import {
  buildPageTokenAad,
  metaIntegrationService,
} from "../src/lib/services/meta-integration-service";

async function run() {
  const prevKey = process.env.META_TOKEN_ENCRYPTION_KEY;
  const prevAppId = process.env.META_APP_ID;
  process.env.META_TOKEN_ENCRYPTION_KEY = "c".repeat(64);
  process.env.META_APP_ID = "2731591114004345";

  const origTx = prisma.$transaction;
  const origPageFindFirst = prisma.metaConnectedPage.findFirst;
  const origPageUpdate = prisma.metaConnectedPage.update;
  const origIntUpdate = prisma.metaIntegration.update;
  const origGetStatus = metaIntegrationService.getStatus;

  const actor = { userId: "usr_1", userName: "Owner", role: "AGENCY_OWNER" };

  try {
    // 1. All required permissions granted
    const allGranted = evaluateMetaPermissions([
      ...META_REQUIRED_LEAD_ADS_PERMISSIONS.map((permission) => ({ permission, status: "granted" })),
      { permission: "public_profile", status: "granted" },
    ]);
    assert.equal(allGranted.valid, true);
    assert.equal(allGranted.declined.length, 0);
    assert.equal(allGranted.expired.length, 0);
    assert.equal(allGranted.missing.length, 0);
    assert.equal(allGranted.message, null);
    assert.ok(allGranted.granted.includes("public_profile"));
    console.log("PASS: all required permissions granted");

    // 2. Declined, expired, and missing permissions classified accurately
    const partial = evaluateMetaPermissions([
      { permission: "pages_show_list", status: "granted" },
      { permission: "pages_read_engagement", status: "declined" },
      { permission: "pages_manage_ads", status: "expired" },
      { permission: "pages_manage_metadata", status: "granted" },
      // leads_retrieval missing
    ]);
    assert.equal(partial.valid, false);
    assert.deepEqual(partial.declined, ["pages_read_engagement"]);
    assert.deepEqual(partial.expired, ["pages_manage_ads"]);
    assert.deepEqual(partial.missing, ["leads_retrieval"]);
    assert.ok(partial.message?.includes("declined: pages_read_engagement"));
    assert.ok(partial.message?.includes("expired: pages_manage_ads"));
    assert.ok(partial.message?.includes("missing: leads_retrieval"));
    console.log("PASS: declined, expired, and missing permissions classified");

    // 3. UI page connection states distinguish every required state
    assert.equal(
      deriveMetaPageConnectionState({ isActive: false, hasPageToken: false, isSubscribed: false }),
      "INACTIVE"
    );
    assert.equal(
      deriveMetaPageConnectionState({ isActive: true, hasPageToken: false, isSubscribed: false }),
      "TOKEN_MISSING"
    );
    assert.equal(
      deriveMetaPageConnectionState({
        isActive: true,
        hasPageToken: true,
        isSubscribed: false,
        lastError: "Meta authorization for this Page is expired or revoked. Please reconnect.",
      }),
      "TOKEN_INVALID"
    );
    assert.equal(
      deriveMetaPageConnectionState({
        isActive: true,
        hasPageToken: true,
        isSubscribed: false,
        lastError: "Webhook subscription verification unavailable (Meta API error). Please retry.",
      }),
      "SUBSCRIPTION_UNVERIFIED"
    );
    assert.equal(
      deriveMetaPageConnectionState({
        isActive: true,
        hasPageToken: true,
        isSubscribed: false,
        subscribedFields: [],
        lastError: null,
      }),
      "NOT_SUBSCRIBED"
    );
    assert.equal(
      deriveMetaPageConnectionState({
        isActive: true,
        hasPageToken: true,
        isSubscribed: true,
        subscribedFields: ["leadgen"],
      }),
      "CONNECTED_SUBSCRIBED"
    );
    assert.equal(getMetaPageConnectionStateMeta("TOKEN_MISSING").statusLabel, "Reconnect Required");
    assert.equal(
      getMetaPageConnectionStateMeta("SUBSCRIPTION_UNVERIFIED").webhookLabel,
      "Webhook Unverified"
    );
    assert.equal(
      getMetaPageConnectionStateMeta("CONNECTED_SUBSCRIBED").webhookLabel,
      "Webhook Subscribed"
    );
    console.log("PASS: all 6 UI page connection states derived accurately");

    // 4. isAppSubscribedToLeadgen helper
    assert.equal(
      isAppSubscribedToLeadgen(
        [{ id: "2731591114004345", subscribed_fields: ["leadgen"] }],
        "2731591114004345"
      ),
      true
    );
    assert.equal(
      isAppSubscribedToLeadgen(
        [{ id: "999999", subscribed_fields: ["leadgen"] }],
        "2731591114004345"
      ),
      false
    );
    assert.equal(
      isAppSubscribedToLeadgen(
        [{ id: "2731591114004345", subscribed_fields: ["messages"] }],
        "2731591114004345"
      ),
      false
    );
    console.log("PASS: isAppSubscribedToLeadgen checks exact app ID and leadgen field");

    // 5. completeOAuthConnection rejects missing/declined permissions BEFORE mutating DB
    let dbMutated = false;
    (prisma as unknown as { $transaction: () => Promise<unknown> }).$transaction = async () => {
      dbMutated = true;
      return {};
    };
    await assert.rejects(
      () =>
        metaIntegrationService.completeOAuthConnection({
          agencyId: "agency_1",
          actor,
          shortLivedUserToken: "tok_short",
          appId: "2731591114004345",
          appSecret: "sec_1234567890123456",
          graphClient: {
            exchangeForLongLivedToken: async () => ({ access_token: "tok_long", expires_in: 3600 }),
            getMe: async () => ({ id: "user_1", name: "Test User" }),
            getGrantedPermissions: async () => ({
              data: [
                { permission: "pages_show_list", status: "granted" },
                { permission: "leads_retrieval", status: "declined" },
              ],
            }),
            getManagedPages: async () => ({ data: [] }),
          } as unknown as ReturnType<typeof createMetaGraphClient>,
        }),
      (err: unknown) => err instanceof ValidationError
    );
    assert.equal(dbMutated, false);
    console.log("PASS: completeOAuthConnection aborts before DB mutation when permissions declined");

    // 6. completeOAuthConnection throws if /me/permissions fails
    await assert.rejects(
      () =>
        metaIntegrationService.completeOAuthConnection({
          agencyId: "agency_1",
          actor,
          shortLivedUserToken: "tok_short",
          appId: "2731591114004345",
          appSecret: "sec_1234567890123456",
          graphClient: {
            exchangeForLongLivedToken: async () => ({ access_token: "tok_long", expires_in: 3600 }),
            getMe: async () => ({ id: "user_1", name: "Test User" }),
            getGrantedPermissions: async () => {
              throw new MetaGraphApiError({ message: "Graph down", status: 500 });
            },
            getManagedPages: async () => ({ data: [] }),
          } as unknown as ReturnType<typeof createMetaGraphClient>,
        }),
      (err: unknown) => err instanceof ValidationError
    );
    assert.equal(dbMutated, false);
    console.log("PASS: completeOAuthConnection aborts when /me/permissions fails");

    // 7. completeOAuthConnection throws if /me/accounts fails
    await assert.rejects(
      () =>
        metaIntegrationService.completeOAuthConnection({
          agencyId: "agency_1",
          actor,
          shortLivedUserToken: "tok_short",
          appId: "2731591114004345",
          appSecret: "sec_1234567890123456",
          graphClient: {
            exchangeForLongLivedToken: async () => ({ access_token: "tok_long", expires_in: 3600 }),
            getMe: async () => ({ id: "user_1", name: "Test User" }),
            getGrantedPermissions: async () => ({
              data: META_REQUIRED_LEAD_ADS_PERMISSIONS.map((p) => ({
                permission: p,
                status: "granted",
              })),
            }),
            getManagedPages: async () => {
              throw new MetaGraphApiError({ message: "Pages unavailable", status: 503 });
            },
          } as unknown as ReturnType<typeof createMetaGraphClient>,
        }),
      (err: unknown) => err instanceof MetaGraphApiError
    );
    assert.equal(dbMutated, false);
    console.log("PASS: completeOAuthConnection aborts when /me/accounts fails");

    // 8. setPageSelection rejects activation when encryptedPageToken is missing
    const pageUpdates: Array<Record<string, unknown>> = [];
    (prisma.metaConnectedPage as unknown as { update: (args: { data: Record<string, unknown> }) => Promise<unknown> }).update =
      async (args) => {
        pageUpdates.push(args.data);
        return {};
      };
    (prisma.metaConnectedPage as unknown as { findFirst: (args: { where: { agencyId?: unknown } }) => Promise<unknown> }).findFirst =
      async (args) => {
        if (typeof args.where.agencyId === "string") {
          return {
            id: "pg_missing_tok",
            pageId: "1486504991219665",
            pageName: "Your Travel Desk",
            encryptedPageToken: null,
            integration: { id: "int_1", status: "CONNECTED" },
          };
        }
        return null;
      };

    await assert.rejects(
      () =>
        metaIntegrationService.setPageSelection({
          agencyId: "agency_1",
          pageRecordId: "pg_missing_tok",
          isActive: true,
          actor,
        }),
      (err: unknown) => err instanceof ValidationError
    );
    assert.equal(pageUpdates[0].isActive, false);
    assert.equal(pageUpdates[0].isSubscribed, false);
    assert.ok(String(pageUpdates[0].lastError).includes("missing"));
    console.log("PASS: setPageSelection refuses to activate Page with missing token");

    // 9. Already-subscribed Page avoids redundant POST subscribe call
    const keyRing = getMetaTokenKeyRingFromEnv();
    const encPageTok = encryptMetaToken("page_tok_valid", {
      aad: buildPageTokenAad("agency_1", "1486504991219665"),
      keyRing,
    });
    let subscribePostCalls = 0;
    let savedPageData: Record<string, unknown> | null = null;
    (prisma.metaConnectedPage as unknown as { findFirst: (args: { where: { agencyId?: unknown } }) => Promise<unknown> }).findFirst =
      async (args) => {
        if (typeof args.where.agencyId === "string") {
          return {
            id: "pg_ok",
            pageId: "1486504991219665",
            pageName: "Your Travel Desk",
            encryptedPageToken: encPageTok,
            integration: { id: "int_1", status: "CONNECTED" },
          };
        }
        return null;
      };
    (prisma as unknown as { $transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).$transaction =
      async (fn) =>
        fn({
          metaConnectedPage: {
            update: async (args: { data: Record<string, unknown> }) => {
              savedPageData = args.data;
              return {};
            },
          },
          metaLeadForm: { upsert: async () => ({}) },
          agencyAuditLog: { create: async () => ({}) },
        });
    metaIntegrationService.getStatus = async () => ({
      connected: true,
      integration: null,
      pages: [],
      stats: {
        lastWebhookReceivedAt: null,
        lastSuccessfulImportAt: null,
        lastWorkerSyncAt: null,
        pendingEventsCount: 0,
        failedEventsCount: 0,
      },
      recentImports: [],
      failedEvents: [],
    });

    await metaIntegrationService.setPageSelection({
      agencyId: "agency_1",
      pageRecordId: "pg_ok",
      isActive: true,
      actor,
      graphClient: {
        getPageSubscribedApps: async () => ({
          data: [{ id: "2731591114004345", subscribed_fields: ["leadgen"] }],
        }),
        subscribePageToLeadgen: async () => {
          subscribePostCalls += 1;
          return { success: true };
        },
        getPageLeadForms: async () => ({ data: [] }),
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });
    assert.equal(subscribePostCalls, 0);
    assert.equal((savedPageData as Record<string, unknown> | null)?.isSubscribed, true);
    assert.deepEqual((savedPageData as Record<string, unknown> | null)?.subscribedFields, ["leadgen"]);
    console.log("PASS: verified existing leadgen subscription avoids redundant POST");

    // 10. Unverified subscription (Graph 500) marks isSubscribed=false with unverified error
    savedPageData = null;
    await metaIntegrationService.setPageSelection({
      agencyId: "agency_1",
      pageRecordId: "pg_ok",
      isActive: true,
      actor,
      graphClient: {
        getPageSubscribedApps: async () => {
          throw new MetaGraphApiError({ message: "Temp outage", status: 500 });
        },
        subscribePageToLeadgen: async () => ({ success: true }),
        getPageLeadForms: async () => ({ data: [] }),
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });
    assert.equal((savedPageData as Record<string, unknown> | null)?.isSubscribed, false);
    assert.ok(String((savedPageData as Record<string, unknown> | null)?.lastError).includes("unavailable"));
    console.log("PASS: Graph API failure records unverified state rather than falsely subscribed");

    // 11. Not-subscribed Page calls POST subscribe and re-verifies via GET subscribed_apps
    subscribePostCalls = 0;
    let verifyReads = 0;
    savedPageData = null;
    await metaIntegrationService.setPageSelection({
      agencyId: "agency_1",
      pageRecordId: "pg_ok",
      isActive: true,
      actor,
      graphClient: {
        getPageSubscribedApps: async () => {
          verifyReads += 1;
          return verifyReads === 1
            ? { data: [] }
            : { data: [{ id: "2731591114004345", subscribed_fields: ["leadgen"] }] };
        },
        subscribePageToLeadgen: async () => {
          subscribePostCalls += 1;
          return { success: true };
        },
        getPageLeadForms: async () => ({ data: [] }),
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });
    assert.equal(subscribePostCalls, 1);
    assert.equal(verifyReads, 2);
    assert.equal((savedPageData as Record<string, unknown> | null)?.isSubscribed, true);
    console.log("PASS: not-subscribed Page subscribes and re-verifies via subscribed_apps");

    // 12. Revoked/expired Page token marks integration EXPIRED and rejects activation
    let intMarkedExpired = false;
    (prisma.metaIntegration as unknown as { update: () => Promise<unknown> }).update = async () => {
      intMarkedExpired = true;
      return {};
    };
    await assert.rejects(
      () =>
        metaIntegrationService.setPageSelection({
          agencyId: "agency_1",
          pageRecordId: "pg_ok",
          isActive: true,
          actor,
          graphClient: {
            getPageSubscribedApps: async () => {
              throw new MetaGraphApiError({ message: "Token expired", status: 401, code: 190 });
            },
            subscribePageToLeadgen: async () => ({ success: false }),
            getPageLeadForms: async () => ({ data: [] }),
          } as unknown as ReturnType<typeof createMetaGraphClient>,
        }),
      (err: unknown) => err instanceof ValidationError
    );
    assert.equal(intMarkedExpired, true);
    console.log("PASS: revoked/expired Page token marks integration EXPIRED and prompts reconnect");

    console.log("META_RELIABILITY_CONSOLIDATION_TESTS: PASS (12/12)");
  } finally {
    (prisma as unknown as { $transaction: typeof origTx }).$transaction = origTx;
    (prisma.metaConnectedPage as unknown as { findFirst: typeof origPageFindFirst }).findFirst = origPageFindFirst;
    (prisma.metaConnectedPage as unknown as { update: typeof origPageUpdate }).update = origPageUpdate;
    (prisma.metaIntegration as unknown as { update: typeof origIntUpdate }).update = origIntUpdate;
    metaIntegrationService.getStatus = origGetStatus;
    if (prevKey === undefined) delete process.env.META_TOKEN_ENCRYPTION_KEY;
    else process.env.META_TOKEN_ENCRYPTION_KEY = prevKey;
    if (prevAppId === undefined) delete process.env.META_APP_ID;
    else process.env.META_APP_ID = prevAppId;
  }
}

run();
