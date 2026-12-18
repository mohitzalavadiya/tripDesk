import {
apiSuccess,
handleApiError,
NotFoundError,
requireReadAccess,
enforceStaffPermission,
requireWriteAccess,
validateJson,
validateRouteParams,
} from "@/lib/api";
import { redactStaffFinancials } from "@/lib/auth/permissions";
import { rateSheetService } from "@/lib/services/rate-sheet-service";
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import {
rateSheetIdParamSchema,
updateRateSheetSchema,
} from "@/lib/validation/rate-sheet-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteProps {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/rate-sheets/[id]
 * Retrieves single rate sheet with inventory and supplier relations.
 */
export async function GET(request: NextRequest, props: RouteProps) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "RATE_SHEETS", "VIEW");
    const { id } = validateRouteParams(rateSheetIdParamSchema, await props.params);

    const [rateSheet, grants] = await Promise.all([
      rateSheetService.getRateSheetById(context.agencyId, id),
      getMemberStaffGrants(context.dbUser.role, context.agencyId, context.dbUser.id),
    ]);

    if (!rateSheet) {
      throw new NotFoundError("Rate Sheet");
    }

    const data = redactStaffFinancials(rateSheet, context.dbUser.role, grants);
    return apiSuccess(data);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * PATCH /api/rate-sheets/[id]
 * Updates an existing rate sheet record under the authenticated agency.
 */
export async function PATCH(request: NextRequest, props: RouteProps) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "RATE_SHEETS", "UPDATE");
    const { id } = validateRouteParams(rateSheetIdParamSchema, await props.params);
    const body = await validateJson(updateRateSheetSchema, request);

    const updatedRateSheet = await rateSheetService.updateRateSheet(context.agencyId, id, body);

    return apiSuccess(updatedRateSheet);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * DELETE /api/rate-sheets/[id]
 * Soft-deletes (archives) a rate sheet record.
 */
export async function DELETE(request: NextRequest, props: RouteProps) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "RATE_SHEETS", "DELETE");
    const { id } = validateRouteParams(rateSheetIdParamSchema, await props.params);

    const archivedRateSheet = await rateSheetService.archiveRateSheet(context.agencyId, id);

    return apiSuccess({
      message: "Rate sheet archived successfully.",
      rateSheet: archivedRateSheet,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
