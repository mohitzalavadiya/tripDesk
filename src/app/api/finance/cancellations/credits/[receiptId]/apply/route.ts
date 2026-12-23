import {
  apiCreated,
  ForbiddenError,
  handleApiError,
  requireWriteAccess,
} from "@/lib/api";
import { canAccessSupplierDisbursements } from "@/lib/auth/permissions";
import { cancellationSettlementService } from "@/lib/services/cancellation-settlement-service";
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ receiptId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    const grants = await getMemberStaffGrants(context.dbUser.role, context.agencyId, context.dbUser.id);
    if (!canAccessSupplierDisbursements(context.dbUser.role, grants)) {
      throw new ForbiddenError("FINANCE.supplierDisbursements permission required.");
    }
    const { receiptId } = await params;
    const body = await request.json();

    const app = await cancellationSettlementService.applySupplierCredit(
      context.agencyId,
      receiptId,
      body,
      context.dbUser.id
    );

    return apiCreated(app);
  } catch (error) {
    return handleApiError(error);
  }
}
