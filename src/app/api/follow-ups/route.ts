import {
  apiCreated,
  apiSuccess,
  enforceStaffPermission,
  handleApiError,
  requireReadAccess,
  requireWriteAccess,
  validateJson,
  validateQueryParams,
} from "@/lib/api";
import { followUpService } from "@/lib/services/follow-up-service";
import {
  createGlobalFollowUpSchema,
  globalFollowUpQuerySchema,
} from "@/lib/validation/follow-up-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/follow-ups
 * List global follow-ups across all agency enquiries with scopes (overdue, today, upcoming, completed, all).
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "FOLLOW_UPS", "VIEW");
    const queryParams = validateQueryParams(globalFollowUpQuerySchema, request.nextUrl.searchParams);

    const result = await followUpService.getGlobalFollowUps(context.agencyId, queryParams, {
      userId: context.dbUser.id,
      userName: context.dbUser.name || context.dbUser.email || null,
    });

    return apiSuccess(result.data, 200, result.meta);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * POST /api/follow-ups
 * Create a new follow-up interaction for an enquiry.
 */
export async function POST(request: NextRequest) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "FOLLOW_UPS", "CREATE");
    const body = await validateJson(createGlobalFollowUpSchema, request);

    const newFollowUp = await followUpService.createFollowUp(context.agencyId, body, {
      userId: context.dbUser.id,
      userName: context.dbUser.name || context.dbUser.email || (context.isAgencyOwner ? "Agency Owner" : "Staff Member"),
      role: context.dbUser.role,
    });

    return apiCreated(newFollowUp);
  } catch (error) {
    return handleApiError(error);
  }
}
