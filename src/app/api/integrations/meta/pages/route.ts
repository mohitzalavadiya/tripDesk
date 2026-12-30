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

const pageSelectionSchema = z.object({
  pageRecordId: z.string().min(1),
  isActive: z.boolean(),
});

/**
 * PATCH /api/integrations/meta/pages
 * Select or deselect a Facebook Page for Lead Ads import (Agency Owner only).
 */
export async function PATCH(request: NextRequest) {
  try {
    const context = await requireMemberWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "INTEGRATIONS",
      "update",
      "You do not have permission to manage connected Meta Pages."
    );

    const body = await validateJson(pageSelectionSchema, request);
    const updated = await metaIntegrationService.setPageSelection({
      agencyId: context.agencyId,
      pageRecordId: body.pageRecordId,
      isActive: body.isActive,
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
