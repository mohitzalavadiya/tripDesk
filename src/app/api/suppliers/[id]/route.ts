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
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import { supplierService } from "@/lib/services/supplier-service";
import {
supplierIdParamSchema,
updateSupplierSchema,
} from "@/lib/validation/supplier-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteProps {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/suppliers/[id]
 * Retrieves comprehensive Supplier profile with linked hotels, vehicles, activities, and rate sheets.
 */
export async function GET(request: NextRequest, props: RouteProps) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "SUPPLIERS", "VIEW");
    const { id } = validateRouteParams(supplierIdParamSchema, await props.params);

    const [supplier, grants] = await Promise.all([
      supplierService.getSupplierDetails(context.agencyId, id),
      getMemberStaffGrants(context.dbUser.role, context.agencyId, context.dbUser.id),
    ]);

    if (!supplier) {
      throw new NotFoundError("Supplier");
    }

    const data = redactStaffFinancials(supplier, context.dbUser.role, grants);
    return apiSuccess(data);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * PATCH /api/suppliers/[id]
 * Updates an existing supplier record under the authenticated agency.
 */
export async function PATCH(request: NextRequest, props: RouteProps) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "SUPPLIERS", "UPDATE");
    const { id } = validateRouteParams(supplierIdParamSchema, await props.params);
    const body = await validateJson(updateSupplierSchema, request);

    const updatedSupplier = await supplierService.updateSupplier(context.agencyId, id, body);

    return apiSuccess(updatedSupplier);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * DELETE /api/suppliers/[id]
 * Soft-deletes (archives) a supplier record.
 */
export async function DELETE(request: NextRequest, props: RouteProps) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "SUPPLIERS", "DELETE");
    const { id } = validateRouteParams(supplierIdParamSchema, await props.params);

    const archivedSupplier = await supplierService.archiveSupplier(context.agencyId, id);

    return apiSuccess({
      message: "Supplier archived successfully.",
      supplier: archivedSupplier,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
