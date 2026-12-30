import { handleApiError, requireMemberWriteAccess } from "@/lib/api";
import { enforceStaffPermission } from "@/lib/services/staff-permission-service";
import {
  buildMetaOAuthDialogUrl,
  createMetaOAuthStateToken,
  getMetaOAuthConfig,
  META_OAUTH_STATE_COOKIE,
  META_OAUTH_STATE_TTL_SECONDS,
} from "@/lib/meta/meta-oauth-state";
import { assertMetaTokenEncryptionConfigured } from "@/lib/security/token-crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/integrations/meta/oauth/start
 * Initiates server-side Meta Lead Ads OAuth for the authenticated Agency Owner.
 */
export async function GET() {
  try {
    const context = await requireMemberWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "INTEGRATIONS",
      "update",
      "You do not have permission to connect a Meta account."
    );

    assertMetaTokenEncryptionConfigured();
    const config = getMetaOAuthConfig();
    const { token, payload } = createMetaOAuthStateToken(
      {
        agencyId: context.agencyId,
        userId: context.dbUser.id,
      },
      config.signingSecret
    );

    const dialogUrl = buildMetaOAuthDialogUrl(config, token);
    const response = NextResponse.redirect(dialogUrl);

    response.cookies.set(META_OAUTH_STATE_COOKIE, payload.nonce, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/integrations/meta/oauth/callback",
      maxAge: META_OAUTH_STATE_TTL_SECONDS,
    });

    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
