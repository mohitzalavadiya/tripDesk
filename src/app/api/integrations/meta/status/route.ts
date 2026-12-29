import { apiSuccess, ForbiddenError, handleApiError, requireMemberReadAccess } from "@/lib/api";
import { metaIntegrationService } from "@/lib/services/meta-integration-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/integrations/meta/status
 * Returns sanitized Meta Lead Ads integration status, Pages, and Lead Forms.
 * Never returns access tokens.
 */
export async function GET() {
  try {
    const context = await requireMemberReadAccess();
    if (!context.isAgencyOwner) {
      throw new ForbiddenError("Only the Agency Owner can view Meta integration settings.");
    }

    const status = await metaIntegrationService.getStatus(context.agencyId);
    return apiSuccess(status);
  } catch (error) {
    return handleApiError(error);
  }
}
