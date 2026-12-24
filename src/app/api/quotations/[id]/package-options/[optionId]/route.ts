import {
  apiSuccess,
  enforceStaffPermission,
  handleApiError,
  requireWriteAccess,
} from "@/lib/api";
import { toStaffSafeQuotationDTO } from "@/lib/auth/permissions";
import { quotationService } from "@/lib/services/quotation-service";
import { hasFinancialMarginsAccess } from "@/lib/services/staff-permission-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string; optionId: string }>;
}

/**
 * DELETE /api/quotations/[id]/package-options/[optionId]
 * Remove a package option from an editable quotation.
 */
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "QUOTATION_DETAIL",
      "UPDATE"
    );

    const { id: quotationId, optionId } = await params;

    const [updated, hasMarginAccess] = await Promise.all([
      quotationService.deletePackageOption(context.agencyId, quotationId, optionId),
      hasFinancialMarginsAccess(context.dbUser.role, context.agencyId, context.dbUser.id),
    ]);

    return apiSuccess(hasMarginAccess ? updated : toStaffSafeQuotationDTO(updated));
  } catch (error) {
    return handleApiError(error);
  }
}
