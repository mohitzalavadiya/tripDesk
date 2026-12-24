import {
  apiSuccess,
  enforceStaffPermission,
  handleApiError,
  requireWriteAccess,
  validateJson,
} from "@/lib/api";
import { followUpService } from "@/lib/services/follow-up-service";
import { completeFollowUpSchema } from "@/lib/validation/follow-up-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/follow-ups/[id]/complete
 * Complete a follow-up with outcome notes and optionally schedule the next follow-up.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "FOLLOW_UPS",
      "UPDATE"
    );
    const { id } = await params;
    const body = await validateJson(completeFollowUpSchema, request);

    if (body.scheduleNext && body.nextFollowUp) {
      await enforceStaffPermission(
        context.dbUser.role,
        context.agencyId,
        context.dbUser.id,
        "FOLLOW_UPS",
        "CREATE",
        "You do not have permission to schedule new follow-ups."
      );
    }

    const result = await followUpService.completeFollowUp(context.agencyId, id, body, context.dbUser.id, {
      userId: context.dbUser.id,
      userName: context.dbUser.name || context.dbUser.email || (context.isAgencyOwner ? "Agency Owner" : "Staff Member"),
      role: context.dbUser.role,
    });

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
