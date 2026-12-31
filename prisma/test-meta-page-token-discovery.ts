import assert from "node:assert/strict";
import { ValidationError } from "../src/lib/api";
import {
  extractAuthorizedMetaPageIds,
  META_REQUIRED_LEAD_ADS_PERMISSIONS,
} from "../src/lib/meta/meta-connection-state";
import { createMetaGraphClient, MetaGraphApiError } from "../src/lib/meta/meta-graph-client";
import prisma from "../src/lib/prisma";
import {
  decryptMetaToken,
  encryptMetaToken,
  getMetaTokenKeyRingFromEnv,
} from "../src/lib/security/token-crypto";
import {
  buildPageTokenAad,
  buildUserTokenAad,
  metaIntegrationService,
} from "../src/lib/services/meta-integration-service";

async function run() {
  const prevKey = process.env.META_TOKEN_ENCRYPTION_KEY;
  const prevAppId = process.env.META_APP_ID;
  const prevSecret = process.env.META_APP_SECRET;
  process.env.META_TOKEN_ENCRYPTION_KEY = "d".repeat(64);
  process.env.META_APP_ID = "2731591114004345";
  process.env.META_APP_SECRET = "s".repeat(32);

  const origTx = prisma.$transaction;
  const origPageFindFirst = prisma.metaConnectedPage.findFirst;
  const origPageUpdate = prisma.metaConnectedPage.update;
  const origPageUpdateMany = prisma.metaConnectedPage.updateMany;
  const origIntUpdate = prisma.metaIntegration.update;
  const origGetStatus = metaIntegrationService.getStatus;

  const actor = { userId: "usr_1", userName: "Owner", role: "AGENCY_OWNER" };
  const keyRing = getMetaTokenKeyRingFromEnv();
  const PAGE_ID = "1486504991219665";
  const allGrantedPerms = META_REQUIRED_LEAD_ADS_PERMISSIONS.map((permission) => ({
    permission,
    status: "granted",
  }));

  const noopStatus = async () => ({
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

  try {
    metaIntegrationService.getStatus = noopStatus;

    // A. /me/accounts empty + authorized granular scopes -> direct Page lookup succeeds & encrypts token
    const createdPages: Array<Record<string, unknown>> = [];
    (prisma as unknown as { $transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).$transaction =
      async (fn) =>
        fn({
          metaIntegration: { upsert: async () => ({ id: "int_1" }) },
          metaConnectedPage: {
            findUnique: async () => null,
            create: async (args: { data: Record<string, unknown> }) => {
              createdPages.push(args.data);
              return {};
            },
            update: async () => ({}),
          },
          agencyAuditLog: { create: async () => ({}) },
        });

    let directCalls = 0;
    await metaIntegrationService.completeOAuthConnection({
      agencyId: "agency_1",
      actor,
      shortLivedUserToken: "user_tok_short",
      appId: process.env.META_APP_ID,
      appSecret: process.env.META_APP_SECRET,
      graphClient: {
        exchangeForLongLivedToken: async () => ({ access_token: "user_tok_long", expires_in: 3600 }),
        getMe: async () => ({ id: "meta_u1", name: "Owner" }),
        getGrantedPermissions: async () => ({ data: allGrantedPerms }),
        getManagedPages: async () => ({ data: [] }),
        debugToken: async () => ({
          data: {
            app_id: process.env.META_APP_ID,
            is_valid: true,
            granular_scopes: [
              { scope: "pages_show_list", target_ids: [PAGE_ID] },
              { scope: "leads_retrieval", target_ids: [PAGE_ID] },
            ],
          },
        }),
        getPageById: async (id: string) => {
          directCalls += 1;
          return { id, name: "Your Travel Desk", access_token: "page_tok_recovered" };
        },
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });

    assert.equal(directCalls, 1);
    assert.equal(createdPages.length, 1);
    assert.equal(createdPages[0].pageId, PAGE_ID);
    const decrypted = decryptMetaToken(String(createdPages[0].encryptedPageToken), {
      aad: buildPageTokenAad("agency_1", PAGE_ID),
      keyRing,
    });
    assert.equal(decrypted, "page_tok_recovered");
    console.log("PASS A: /me/accounts empty + granular_scopes recovers & encrypts Page token");

    // B. /me/accounts already contains Page with token -> NO redundant debugToken / getPageById
    let debugCalls = 0;
    directCalls = 0;
    createdPages.length = 0;
    await metaIntegrationService.completeOAuthConnection({
      agencyId: "agency_1",
      actor,
      shortLivedUserToken: "user_tok_short",
      appId: process.env.META_APP_ID,
      appSecret: process.env.META_APP_SECRET,
      graphClient: {
        exchangeForLongLivedToken: async () => ({ access_token: "user_tok_long", expires_in: 3600 }),
        getMe: async () => ({ id: "meta_u1", name: "Owner" }),
        getGrantedPermissions: async () => ({ data: allGrantedPerms }),
        getManagedPages: async () => ({
          data: [{ id: PAGE_ID, name: "Your Travel Desk", access_token: "page_tok_primary" }],
        }),
        debugToken: async () => {
          debugCalls += 1;
          return { data: { is_valid: true, app_id: process.env.META_APP_ID, granular_scopes: [] } };
        },
        getPageById: async () => {
          directCalls += 1;
          return { id: PAGE_ID, name: "Your Travel Desk", access_token: "nope" };
        },
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });
    assert.equal(debugCalls, 0);
    assert.equal(directCalls, 0);
    console.log("PASS B: /me/accounts containing Page avoids redundant direct lookup");

    // C. Page ID absent from authorized target_ids -> no direct lookup, rejected safely
    assert.deepEqual(
      extractAuthorizedMetaPageIds(
        {
          is_valid: true,
          app_id: process.env.META_APP_ID,
          granular_scopes: [
            { scope: "pages_show_list", target_ids: [PAGE_ID] },
            // leads_retrieval missing for PAGE_ID
          ],
        },
        process.env.META_APP_ID
      ),
      []
    );
    assert.deepEqual(
      extractAuthorizedMetaPageIds(
        {
          is_valid: true,
          app_id: "999999999", // wrong app_id
          granular_scopes: [
            { scope: "pages_show_list", target_ids: [PAGE_ID] },
            { scope: "leads_retrieval", target_ids: [PAGE_ID] },
          ],
        },
        process.env.META_APP_ID
      ),
      []
    );
    assert.deepEqual(
      extractAuthorizedMetaPageIds({ is_valid: false, app_id: process.env.META_APP_ID }, process.env.META_APP_ID),
      []
    );
    assert.deepEqual(
      extractAuthorizedMetaPageIds({ is_valid: true, app_id: process.env.META_APP_ID, granular_scopes: null }, process.env.META_APP_ID),
      []
    );
    console.log("PASS C & I: unauthorized target_ids, wrong app_id, invalid/malformed debug_token fail closed");

    // D. Direct lookup has no access_token -> Page remains inactive with explicit error
    createdPages.length = 0;
    await metaIntegrationService.completeOAuthConnection({
      agencyId: "agency_1",
      actor,
      shortLivedUserToken: "user_tok_short",
      appId: process.env.META_APP_ID,
      appSecret: process.env.META_APP_SECRET,
      graphClient: {
        exchangeForLongLivedToken: async () => ({ access_token: "user_tok_long", expires_in: 3600 }),
        getMe: async () => ({ id: "meta_u1", name: "Owner" }),
        getGrantedPermissions: async () => ({ data: allGrantedPerms }),
        getManagedPages: async () => ({ data: [] }),
        debugToken: async () => ({
          data: {
            app_id: process.env.META_APP_ID,
            is_valid: true,
            granular_scopes: [
              { scope: "pages_show_list", target_ids: [PAGE_ID] },
              { scope: "leads_retrieval", target_ids: [PAGE_ID] },
            ],
          },
        }),
        getPageById: async (id: string) => ({ id, name: "Your Travel Desk" }), // no access_token
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });
    assert.equal(createdPages[0].isActive, false);
    assert.equal(createdPages[0].encryptedPageToken, null);
    assert.ok(String(createdPages[0].lastError).includes("did not return a Page access token"));
    console.log("PASS D: direct lookup missing access_token keeps Page inactive with explicit error");

    // E. setPageSelection recovers missing encryptedPageToken from stored valid user token
    const encUserTok = encryptMetaToken("stored_user_tok", {
      aad: buildUserTokenAad("agency_1", "meta_u1"),
      keyRing,
    });
    let recoveredEncToken: string | null = null;
    let activatedData: Record<string, unknown> | null = null;

    (prisma.metaConnectedPage as unknown as { findFirst: (args: { where: { agencyId?: unknown; id?: string }; select?: { encryptedPageToken?: boolean } }) => Promise<unknown> }).findFirst =
      async (args) => {
        if (args.select?.encryptedPageToken) {
          return { encryptedPageToken: recoveredEncToken };
        }
        if (typeof args.where.agencyId === "string") {
          return {
            id: "pg_1",
            pageId: PAGE_ID,
            pageName: "Your Travel Desk",
            encryptedPageToken: null,
            integration: {
              id: "int_1",
              metaUserId: "meta_u1",
              encryptedUserToken: encUserTok,
              status: "CONNECTED",
            },
          };
        }
        return null;
      };
    (prisma.metaConnectedPage as unknown as { updateMany: (args: { where: { encryptedPageToken?: unknown }; data: { encryptedPageToken: string } }) => Promise<unknown> }).updateMany =
      async (args) => {
        assert.equal(args.where.encryptedPageToken, null, "Must guard updateMany with encryptedPageToken: null");
        if (!recoveredEncToken) recoveredEncToken = args.data.encryptedPageToken;
        return { count: 1 };
      };
    (prisma as unknown as { $transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).$transaction =
      async (fn) =>
        fn({
          metaConnectedPage: {
            update: async (args: { data: Record<string, unknown> }) => {
              activatedData = args.data;
              return {};
            },
          },
          metaLeadForm: { upsert: async () => ({}) },
          agencyAuditLog: { create: async () => ({}) },
        });

    await metaIntegrationService.setPageSelection({
      agencyId: "agency_1",
      pageRecordId: "pg_1",
      isActive: true,
      actor,
      graphClient: {
        debugToken: async () => ({
          data: {
            app_id: process.env.META_APP_ID,
            is_valid: true,
            granular_scopes: [
              { scope: "pages_show_list", target_ids: [PAGE_ID] },
              { scope: "leads_retrieval", target_ids: [PAGE_ID] },
            ],
          },
        }),
        getPageById: async () => ({
          id: PAGE_ID,
          name: "Your Travel Desk",
          access_token: "page_tok_from_recovery",
        }),
        getPageSubscribedApps: async () => ({
          data: [{ id: process.env.META_APP_ID, subscribed_fields: ["leadgen"] }],
        }),
        getPageLeadForms: async () => ({ data: [] }),
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });

    assert.ok(recoveredEncToken);
    assert.equal(
      decryptMetaToken(recoveredEncToken!, { aad: buildPageTokenAad("agency_1", PAGE_ID), keyRing }),
      "page_tok_from_recovery"
    );
    assert.equal((activatedData as Record<string, unknown> | null)?.isActive, true);
    assert.equal((activatedData as Record<string, unknown> | null)?.isSubscribed, true);
    console.log("PASS E & H: setPageSelection safely recovers token with null-guard conditional write");

    // F. Expired/invalid user token marks integration EXPIRED and fails safely
    let markedExpired = false;
    recoveredEncToken = null;
    (prisma.metaIntegration as unknown as { update: () => Promise<unknown> }).update = async () => {
      markedExpired = true;
      return {};
    };
    (prisma.metaConnectedPage as unknown as { update: () => Promise<unknown> }).update = async () => ({});
    await assert.rejects(
      () =>
        metaIntegrationService.setPageSelection({
          agencyId: "agency_1",
          pageRecordId: "pg_1",
          isActive: true,
          actor,
          graphClient: {
            debugToken: async () => {
              throw new MetaGraphApiError({ message: "Expired", status: 401, code: 190 });
            },
          } as unknown as ReturnType<typeof createMetaGraphClient>,
        }),
      (err: unknown) => err instanceof ValidationError
    );
    assert.equal(markedExpired, true);
    assert.equal(recoveredEncToken, null);
    console.log("PASS F: expired user token fails safely and marks integration EXPIRED");

    // G. Mismatched Page ID returned from getPageById -> rejected and token NOT persisted
    recoveredEncToken = null;
    await assert.rejects(
      () =>
        metaIntegrationService.setPageSelection({
          agencyId: "agency_1",
          pageRecordId: "pg_1",
          isActive: true,
          actor,
          graphClient: {
            debugToken: async () => ({
              data: {
                app_id: process.env.META_APP_ID,
                is_valid: true,
                granular_scopes: [
                  { scope: "pages_show_list", target_ids: [PAGE_ID] },
                  { scope: "leads_retrieval", target_ids: [PAGE_ID] },
                ],
              },
            }),
            getPageById: async () => ({
              id: "999999999999", // WRONG Page ID
              name: "Wrong Page",
              access_token: "wrong_page_token",
            }),
          } as unknown as ReturnType<typeof createMetaGraphClient>,
        }),
      (err: unknown) => err instanceof ValidationError
    );
    assert.equal(recoveredEncToken, null);
    console.log("PASS G: mismatched Page ID rejected and token never persisted");

    // Verify getPageById never requests `tasks`
    const capturedUrls: URL[] = [];
    const client = createMetaGraphClient({
      apiVersion: "v27.0",
      fetchImpl: (async (input: string | URL | Request) => {
        capturedUrls.push(new URL(String(input)));
        return new Response(JSON.stringify({ id: PAGE_ID, name: "YTD" }), { status: 200 });
      }) as typeof fetch,
    });
    await client.getPageById(PAGE_ID, "tok_test");
    assert.equal(capturedUrls[0].pathname, `/v27.0/${PAGE_ID}`);
    assert.ok(!capturedUrls[0].searchParams.get("fields")?.includes("tasks"));
    console.log("PASS: getPageById omits unsupported tasks field");

    console.log("META_PAGE_TOKEN_DISCOVERY_TESTS: PASS (9/9)");
  } finally {
    (prisma as unknown as { $transaction: typeof origTx }).$transaction = origTx;
    (prisma.metaConnectedPage as unknown as { findFirst: typeof origPageFindFirst }).findFirst = origPageFindFirst;
    (prisma.metaConnectedPage as unknown as { update: typeof origPageUpdate }).update = origPageUpdate;
    (prisma.metaConnectedPage as unknown as { updateMany: typeof origPageUpdateMany }).updateMany = origPageUpdateMany;
    (prisma.metaIntegration as unknown as { update: typeof origIntUpdate }).update = origIntUpdate;
    metaIntegrationService.getStatus = origGetStatus;
    if (prevKey === undefined) delete process.env.META_TOKEN_ENCRYPTION_KEY;
    else process.env.META_TOKEN_ENCRYPTION_KEY = prevKey;
    if (prevAppId === undefined) delete process.env.META_APP_ID;
    else process.env.META_APP_ID = prevAppId;
    if (prevSecret === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = prevSecret;
  }
}

run();
