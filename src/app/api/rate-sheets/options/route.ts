import {
  apiSuccess,
  ForbiddenError,
  handleApiError,
  requireReadAccess,
  validateQueryParams,
} from "@/lib/api";
import { evaluateStaffPermission } from "@/lib/auth/permissions";
import { rateSheetService } from "@/lib/services/rate-sheet-service";
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import { rateOptionsQuerySchema } from "@/lib/validation/rate-sheet-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/rate-sheets/options
 * Returns non-financial room types and meal plan options available in active RateSheets for a hotel.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();

    const grants = await getMemberStaffGrants(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id
    ).catch(() => null);

    if (context.isAgencyStaff) {
      const canViewRates = evaluateStaffPermission(
        context.dbUser.role,
        grants,
        "RATE_SHEETS",
        "VIEW"
      );
      const canViewCosting = evaluateStaffPermission(
        context.dbUser.role,
        grants,
        "TRIP_COSTING",
        "VIEW"
      );
      if (!canViewRates && !canViewCosting) {
        throw new ForbiddenError("You do not have permission to view rate sheet options.");
      }
    }

    const query = validateQueryParams(rateOptionsQuerySchema, request.nextUrl.searchParams);
    const options = await rateSheetService.getHotelRateOptions(
      context.agencyId,
      query.inventoryId
    );

    return apiSuccess(options);
  } catch (error) {
    return handleApiError(error);
  }
}
