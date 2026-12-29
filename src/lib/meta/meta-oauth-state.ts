import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import "server-only";
import { resolveMetaGraphApiVersion } from "./meta-graph-client";

export const META_OAUTH_STATE_COOKIE = "tripdesk_meta_oauth_state";
export const META_OAUTH_STATE_TTL_SECONDS = 10 * 60; // 10 minutes

/**
 * Strictly minimal scopes required for native Facebook & Instagram Lead Ads.
 * No WhatsApp or Instagram DM permissions are requested.
 */
export const META_LEAD_ADS_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_ads",
  "pages_manage_metadata",
  "leads_retrieval",
] as const;

export interface MetaOAuthStatePayload {
  agencyId: string;
  userId: string;
  nonce: string;
  iat: number;
  exp: number;
}

export interface MetaOAuthConfig {
  appId: string;
  appSecret: string;
  redirectUri: string;
  apiVersion: string;
  signingSecret: string;
  /** Optional Facebook Login for Business Configuration ID (`META_LOGIN_CONFIG_ID`). */
  configId?: string;
}

export function getMetaOAuthConfig(env: NodeJS.ProcessEnv = process.env): MetaOAuthConfig {
  const appId = env.META_APP_ID?.trim();
  const appSecret = env.META_APP_SECRET?.trim();
  const redirectUri = env.META_OAUTH_REDIRECT_URI?.trim();

  if (!appId || !appSecret || !redirectUri) {
    throw new Error(
      "Meta Lead Ads OAuth is not configured. Missing META_APP_ID, META_APP_SECRET, or META_OAUTH_REDIRECT_URI."
    );
  }

  // Validate redirectUri is a valid absolute URL
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new Error("META_OAUTH_REDIRECT_URI must be a valid absolute URL.");
  }

  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
    throw new Error("META_OAUTH_REDIRECT_URI must use HTTPS outside localhost.");
  }

  // Fail closed on weak signing secret
  const signingSecret = (env.META_APP_SECRET || "").trim();
  if (signingSecret.length < 16) {
    throw new Error("META_APP_SECRET is invalid or too short.");
  }

  const configId = env.META_LOGIN_CONFIG_ID?.trim() || undefined;

  return {
    appId,
    appSecret,
    redirectUri: parsed.toString(),
    apiVersion: resolveMetaGraphApiVersion(env.META_GRAPH_API_VERSION),
    signingSecret,
    ...(configId ? { configId } : {}),
  };
}

export function buildMetaOAuthDialogUrl(config: MetaOAuthConfig, stateToken: string): string {
  const url = new URL(`https://www.facebook.com/${config.apiVersion}/dialog/oauth`);
  url.searchParams.set("client_id", config.appId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("state", stateToken);
  url.searchParams.set("response_type", "code");

  const configId = config.configId?.trim();
  if (configId) {
    // Facebook Login for Business uses a server-side Configuration ID instead of `scope`
    url.searchParams.set("config_id", configId);
    url.searchParams.set("override_default_response_type", "true");
  } else {
    // Standard Facebook Login fallback
    url.searchParams.set("scope", META_LEAD_ADS_SCOPES.join(","));
  }

  return url.toString();
}

export function createMetaOAuthStateToken(
  params: { agencyId: string; userId: string; nonce?: string },
  signingSecret: string,
  nowMs: number = Date.now(),
  ttlSeconds: number = META_OAUTH_STATE_TTL_SECONDS
): { token: string; payload: MetaOAuthStatePayload } {
  const iat = Math.floor(nowMs / 1000);
  const payload: MetaOAuthStatePayload = {
    agencyId: params.agencyId,
    userId: params.userId,
    nonce: params.nonce ?? randomBytes(16).toString("base64url"),
    iat,
    exp: iat + ttlSeconds,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", signingSecret).update(encodedPayload).digest("base64url");

  return {
    token: `${encodedPayload}.${signature}`,
    payload,
  };
}

export function verifyMetaOAuthStateToken(
  token: string | null | undefined,
  options: {
    signingSecret: string;
    expectedNonce?: string | null;
    expectedAgencyId?: string;
    expectedUserId?: string;
    nowMs?: number;
  }
): { valid: true; payload: MetaOAuthStatePayload } | { valid: false; reason: string } {
  if (!token || typeof token !== "string") {
    return { valid: false, reason: "Missing OAuth state token." };
  }

  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "Malformed OAuth state token." };
  }

  const [encodedPayload, providedSig] = parts;
  const expectedSig = createHmac("sha256", options.signingSecret)
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: "Invalid OAuth state signature." };
  }

  let payload: MetaOAuthStatePayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return { valid: false, reason: "Unreadable OAuth state payload." };
  }

  if (
    !payload ||
    typeof payload.agencyId !== "string" ||
    typeof payload.userId !== "string" ||
    typeof payload.nonce !== "string" ||
    typeof payload.exp !== "number"
  ) {
    return { valid: false, reason: "Incomplete OAuth state payload." };
  }

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (payload.exp < nowSec) {
    return { valid: false, reason: "OAuth state token has expired." };
  }

  if (options.expectedNonce !== undefined) {
    if (!options.expectedNonce || options.expectedNonce.length !== payload.nonce.length) {
      return { valid: false, reason: "OAuth state replay/CSRF check failed." };
    }
    const nonceA = Buffer.from(options.expectedNonce);
    const nonceB = Buffer.from(payload.nonce);
    if (!timingSafeEqual(nonceA, nonceB)) {
      return { valid: false, reason: "OAuth state replay/CSRF check failed." };
    }
  }

  if (options.expectedAgencyId && payload.agencyId !== options.expectedAgencyId) {
    return { valid: false, reason: "OAuth state agency mismatch." };
  }

  if (options.expectedUserId && payload.userId !== options.expectedUserId) {
    return { valid: false, reason: "OAuth state user mismatch." };
  }

  return { valid: true, payload };
}

/**
 * Computes a non-reversible SHA-256 hex digest of an OAuth state nonce
 * for safe server-side replay tracking (raw nonces are never persisted).
 */
export function hashOAuthStateNonce(nonce: string): string {
  return createHash("sha256").update(`meta_oauth_nonce:${nonce}`).digest("hex");
}
