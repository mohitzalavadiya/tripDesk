import {
  apiCreated,
  ForbiddenError,
  handleApiError,
  requireWriteAccess,
} from "@/lib/api";
import { hasPermission } from "@/lib/auth/permissions";
import { cancellationSettlementService } from "@/lib/services/cancellation-settlement-service";
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    const ctx = context as any;
    const role = ctx.dbUser?.role ?? ctx.agencyRole ?? ctx.role ?? ctx.member?.role;
    const memberId = ctx.memberId ?? ctx.agencyMemberId ?? ctx.member?.id ?? ctx.dbUser?.id;
    const userId = ctx.dbUser?.id ?? ctx.authUserId ?? ctx.userId ?? ctx.user?.id;
    const staffGrants = await getMemberStaffGrants(context.agencyId, memberId, role);
    if (role !== "AGENCY_OWNER" && !staffGrants?.PAYMENTS?.refund) {
      throw new ForbiddenError("You do not have permission to record customer refunds");
    }

    const { id } = await params;
    const body = await request.json();

    const payment = await cancellationSettlementService.recordCustomerRefund(
      context.agencyId,
      userId,
      id,
      {
        amount: Number(body.amount),
        paymentMethod: body.paymentMethod || "BANK_TRANSFER",
        refundDate: body.refundDate,
        referenceNumber: body.referenceNumber,
        notes: body.notes,
      }
    );

    return apiCreated(payment);
  } catch (error) {
    return handleApiError(error);
  }
}
