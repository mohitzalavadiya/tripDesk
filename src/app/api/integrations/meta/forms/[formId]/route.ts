import {
  apiSuccess,
  handleApiError,
  requireMemberWriteAccess,
  validateJson,
} from "@/lib/api";
import { metaIntegrationService } from "@/lib/services/meta-integration-service";
import { enforceStaffPermission } from "@/lib/services/staff-permission-service";
import { NextRequest } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const formToggleSchema = z.object({
  isEnabled: z.boolean(),
});

/**
 * PATCH /api/integrations/meta/forms/[formId]
 * Enable or disable an individual Meta Lead Form for this agency (Agency Owner only).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ formId: string }> }
) {
  try {
    const context = await requireMemberWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "INTEGRATIONS",
      "update",
      "You do not have permission to manage Meta Lead Forms."
    );

    const { formId } = await params;
    const body = await validateJson(formToggleSchema, request);

    const updated = await metaIntegrationService.setLeadFormEnabled({
      agencyId: context.agencyId,
      leadFormRecordId: formId,
      isEnabled: body.isEnabled,
      actor: {
        userId: context.dbUser.id,
        userName: context.dbUser.name || undefined,
        role: context.dbUser.role,
      },
    });

    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
