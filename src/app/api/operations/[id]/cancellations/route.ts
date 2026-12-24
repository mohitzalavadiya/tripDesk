import {
  apiCreated,
  apiSuccess,
  enforceStaffPermission,
  handleApiError,
  requireReadAccess,
  requireWriteAccess,
} from "@/lib/api";
import { redactStaffFinancialsGranular } from "@/lib/auth/permissions";
import { cancellationSettlementService } from "@/lib/services/cancellation-settlement-service";
import { getMemberFinanceCapabilities } from "@/lib/services/staff-permission-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "OPERATIONS", "VIEW");
    const { id } = await params;

    const [rows, caps] = await Promise.all([
      cancellationSettlementService.listOperationCancellations(context.agencyId, id),
      getMemberFinanceCapabilities(context.dbUser.role, context.agencyId, context.dbUser.id),
    ]);

    return apiSuccess(redactStaffFinancialsGranular(rows, caps));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "OPERATIONS", "UPDATE");
    const { id } = await params;
    const body = await request.json();

    const created = await cancellationSettlementService.cancelServiceBooking(
      context.agencyId,
      id,
      body,
      context.dbUser.id
    );

    return apiCreated(created);
  } catch (error) {
    return handleApiError(error);
  }
}
