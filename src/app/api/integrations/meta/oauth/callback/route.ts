import { ForbiddenError, requireMemberWriteAccess } from "@/lib/api";
import { createMetaGraphClient, MetaGraphApiError } from "@/lib/meta/meta-graph-client";
import {
  getMetaOAuthConfig,
  META_OAUTH_STATE_COOKIE,
  verifyMetaOAuthStateToken,
} from "@/lib/meta/meta-oauth-state";
import { metaIntegrationService } from "@/lib/services/meta-integration-service";
import { enforceStaffPermission } from "@/lib/services/staff-permission-service";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function redirectToSettings(params: { status: "connected" | "error"; reason?: string }) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  const url = new URL("/settings", appUrl);
  url.searchParams.set("tab", "integrations");
  url.searchParams.set("meta", params.status);
  if (params.reason) {
    url.searchParams.set("reason", params.reason);
  }

  const res = NextResponse.redirect(url.toString());
  res.cookies.set(META_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/integrations/meta/oauth/callback",
    maxAge: 0,
  });
  return res;
}

/**
 * GET /api/integrations/meta/oauth/callback
 * Validates CSRF state cookie, agency ownership, exchanges OAuth code for token,
 * encrypts token with tenant-bound AAD, and redirects back to Settings.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireMemberWriteAccess();
    try {
      await enforceStaffPermission(
        context.dbUser.role,
        context.agencyId,
        context.dbUser.id,
        "INTEGRATIONS",
        "update",
        "You do not have permission to connect a Meta account."
      );
    } catch (err) {
      if (err instanceof ForbiddenError) {
        return redirectToSettings({ status: "error", reason: "permission_required" });
      }
      throw err;
    }

    const searchParams = request.nextUrl.searchParams;
    const oauthError = searchParams.get("error");
    if (oauthError) {
      return redirectToSettings({
        status: "error",
        reason: oauthError === "access_denied" ? "cancelled" : "oauth_denied",
      });
    }

    const code = searchParams.get("code")?.trim();
    const state = searchParams.get("state")?.trim();
    const nonceCookie = request.cookies.get(META_OAUTH_STATE_COOKIE)?.value ?? null;

    if (!code || !state) {
      return redirectToSettings({ status: "error", reason: "invalid_callback" });
    }

    const config = getMetaOAuthConfig();
    const stateResult = verifyMetaOAuthStateToken(state, {
      signingSecret: config.signingSecret,
      expectedNonce: nonceCookie,
      expectedAgencyId: context.agencyId,
      expectedUserId: context.dbUser.id,
    });

    if (!stateResult.valid) {
      return redirectToSettings({ status: "error", reason: "state_invalid" });
    }

    // Server-side one-time consumption to prevent OAuth state replay attacks
    const nonceConsumed = await metaIntegrationService.consumeOAuthStateNonce({
      agencyId: context.agencyId,
      userId: context.dbUser.id,
      nonce: stateResult.payload.nonce,
    });
    if (!nonceConsumed) {
      return redirectToSettings({ status: "error", reason: "state_replayed" });
    }

    const graph = createMetaGraphClient({ apiVersion: config.apiVersion });
    const shortLived = await graph.exchangeCodeForToken({
      appId: config.appId,
      appSecret: config.appSecret,
      redirectUri: config.redirectUri,
      code,
    });

    if (!shortLived?.access_token) {
      return redirectToSettings({ status: "error", reason: "token_exchange_failed" });
    }

    await metaIntegrationService.completeOAuthConnection({
      agencyId: context.agencyId,
      actor: {
        userId: context.dbUser.id,
        userName: context.dbUser.name || undefined,
        role: context.dbUser.role,
      },
      shortLivedUserToken: shortLived.access_token,
      appId: config.appId,
      appSecret: config.appSecret,
      apiVersion: config.apiVersion,
      expiresIn: shortLived.expires_in,
    });

    return redirectToSettings({ status: "connected" });
  } catch (error) {
    const reason =
      error instanceof MetaGraphApiError
        ? error.isAuthError
          ? "token_invalid"
          : "meta_api_error"
        : "connection_failed";
    return redirectToSettings({ status: "error", reason });
  }
}
