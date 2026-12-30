import assert from "node:assert/strict";
import {
  buildMetaOAuthDialogUrl,
  createMetaOAuthStateToken,
  getMetaOAuthConfig,
  hashOAuthStateNonce,
  META_LEAD_ADS_SCOPES,
  verifyMetaOAuthStateToken,
} from "../src/lib/meta/meta-oauth-state";

function run() {
  const secret = "synthetic_test_app_secret_at_least_32_chars_long";
  const nowMs = Date.now();

  // 1. Minimal approved scopes only (no WhatsApp or Instagram DM)
  assert.deepEqual(
    [...META_LEAD_ADS_SCOPES].sort(),
    [
      "leads_retrieval",
      "pages_manage_ads",
      "pages_manage_metadata",
      "pages_read_engagement",
      "pages_show_list",
    ].sort()
  );

  // 2. OAuth state creation and valid verification
  const { token, payload } = createMetaOAuthStateToken(
    { agencyId: "agency_a", userId: "user_1" },
    secret,
    nowMs,
    600
  );

  const ok = verifyMetaOAuthStateToken(token, {
    signingSecret: secret,
    expectedNonce: payload.nonce,
    expectedAgencyId: "agency_a",
    expectedUserId: "user_1",
    nowMs,
  });
  assert.equal(ok.valid, true);

  // 3. Replay / missing cookie / mismatched nonce rejected
  const noCookie = verifyMetaOAuthStateToken(token, {
    signingSecret: secret,
    expectedNonce: null,
    expectedAgencyId: "agency_a",
    expectedUserId: "user_1",
    nowMs,
  });
  assert.equal(noCookie.valid, false);

  const wrongNonce = verifyMetaOAuthStateToken(token, {
    signingSecret: secret,
    expectedNonce: "different-nonce-value",
    expectedAgencyId: "agency_a",
    expectedUserId: "user_1",
    nowMs,
  });
  assert.equal(wrongNonce.valid, false);

  // 4. Cross-agency / cross-user binding rejected
  const wrongAgency = verifyMetaOAuthStateToken(token, {
    signingSecret: secret,
    expectedNonce: payload.nonce,
    expectedAgencyId: "agency_b",
    expectedUserId: "user_1",
    nowMs,
  });
  assert.equal(wrongAgency.valid, false);

  const wrongUser = verifyMetaOAuthStateToken(token, {
    signingSecret: secret,
    expectedNonce: payload.nonce,
    expectedAgencyId: "agency_a",
    expectedUserId: "user_2",
    nowMs,
  });
  assert.equal(wrongUser.valid, false);

  // 5. Expired state rejected
  const expired = verifyMetaOAuthStateToken(token, {
    signingSecret: secret,
    expectedNonce: payload.nonce,
    expectedAgencyId: "agency_a",
    expectedUserId: "user_1",
    nowMs: nowMs + 601 * 1000,
  });
  assert.equal(expired.valid, false);

  // 6. Tampered signature rejected
  const [p, s] = token.split(".");
  const tampered = `${p}.${s.slice(0, -1)}${s.endsWith("A") ? "B" : "A"}`;
  const sigBad = verifyMetaOAuthStateToken(tampered, {
    signingSecret: secret,
    expectedNonce: payload.nonce,
    nowMs,
  });
  assert.equal(sigBad.valid, false);

  // 7. Malformed state tokens rejected
  assert.equal(verifyMetaOAuthStateToken("not-a-valid-token", { signingSecret: secret }).valid, false);
  assert.equal(verifyMetaOAuthStateToken("", { signingSecret: secret }).valid, false);

  // 8. Dialog URL uses configured v27.0 version and approved scopes
  const dialogUrl = new URL(
    buildMetaOAuthDialogUrl(
      {
        appId: "1234567890",
        appSecret: secret,
        redirectUri: "https://app.yourtraveldesk.in/api/integrations/meta/oauth/callback",
        apiVersion: "v27.0",
        signingSecret: secret,
      },
      token
    )
  );
  assert.equal(dialogUrl.origin, "https://www.facebook.com");
  assert.equal(dialogUrl.pathname, "/v27.0/dialog/oauth");
  assert.equal(dialogUrl.searchParams.get("response_type"), "code");
  assert.equal(dialogUrl.searchParams.get("state"), token);
  assert.equal(dialogUrl.searchParams.get("scope"), META_LEAD_ADS_SCOPES.join(","));
  assert.equal(dialogUrl.searchParams.get("config_id"), null);
  assert.equal(dialogUrl.searchParams.get("override_default_response_type"), null);

  // 9. Nonce hashing is deterministic, non-reversible hex, and distinct per nonce
  const hashA1 = hashOAuthStateNonce("nonce_alpha");
  const hashA2 = hashOAuthStateNonce("nonce_alpha");
  const hashB = hashOAuthStateNonce("nonce_beta");
  assert.equal(hashA1, hashA2);
  assert.notEqual(hashA1, hashB);
  assert.match(hashA1, /^[0-9a-f]{64}$/);
  assert.ok(!hashA1.includes("nonce_alpha"));

  // 10. Facebook Login for Business mode uses config_id + override_default_response_type and omits scope
  const businessUrl = new URL(
    buildMetaOAuthDialogUrl(
      {
        appId: "2731591114004345",
        appSecret: secret,
        redirectUri: "https://staging.yourtraveldesk.in/api/integrations/meta/oauth/callback",
        apiVersion: "v27.0",
        signingSecret: secret,
        configId: "2161154761181208",
      },
      token
    )
  );
  assert.equal(businessUrl.origin, "https://www.facebook.com");
  assert.equal(businessUrl.pathname, "/v27.0/dialog/oauth");
  assert.equal(businessUrl.searchParams.get("client_id"), "2731591114004345");
  assert.equal(
    businessUrl.searchParams.get("redirect_uri"),
    "https://staging.yourtraveldesk.in/api/integrations/meta/oauth/callback"
  );
  assert.equal(businessUrl.searchParams.get("state"), token);
  assert.equal(businessUrl.searchParams.get("response_type"), "code");
  assert.equal(businessUrl.searchParams.get("config_id"), "2161154761181208");
  assert.equal(businessUrl.searchParams.get("override_default_response_type"), "true");
  assert.equal(businessUrl.searchParams.get("scope"), null);

  // 11. getMetaOAuthConfig trims META_LOGIN_CONFIG_ID and omits it when blank
  const parsedWithConfigId = getMetaOAuthConfig({
    META_APP_ID: "2731591114004345",
    META_APP_SECRET: secret,
    META_OAUTH_REDIRECT_URI: "https://staging.yourtraveldesk.in/api/integrations/meta/oauth/callback",
    META_GRAPH_API_VERSION: "v27.0",
    META_LOGIN_CONFIG_ID: "  2161154761181208  ",
  });
  assert.equal(parsedWithConfigId.configId, "2161154761181208");

  const parsedWithoutConfigId = getMetaOAuthConfig({
    META_APP_ID: "2731591114004345",
    META_APP_SECRET: secret,
    META_OAUTH_REDIRECT_URI: "https://staging.yourtraveldesk.in/api/integrations/meta/oauth/callback",
    META_LOGIN_CONFIG_ID: "   ",
  });
  assert.equal(parsedWithoutConfigId.configId, undefined);

  // 12. Missing required configuration fails closed
  assert.throws(
    () => getMetaOAuthConfig({ META_LOGIN_CONFIG_ID: "2161154761181208" }),
    /not configured/i
  );

  console.log("META_OAUTH_STATE_TESTS: PASS (12/12 groups)");
}

run();
