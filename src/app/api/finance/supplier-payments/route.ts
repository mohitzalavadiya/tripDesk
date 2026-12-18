import {
apiCreated,
apiSuccess,
enforceStaffPermission,
handleApiError,
requireReadAccess,
requireWriteAccess,
validateJson,
} from "@/lib/api";
import prisma from "@/lib/prisma";
import { financeService } from "@/lib/services/finance-service";
import {
recordSupplierPaymentSchema,
} from "@/lib/validation/finance-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/supplier-payments
 * List supplier payments / disbursements.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "FINANCE", "VIEW", "You do not have permission to view supplier disbursements.");
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "FINANCE", "supplierDisbursements", "You do not have permission to view supplier disbursements.");
    const { searchParams } = request.nextUrl;
    const search = searchParams.get("search") || undefined;
    const supplierId = searchParams.get("supplierId") || undefined;
    const payableId = searchParams.get("payableId") || undefined;
    const bookingId = searchParams.get("bookingId") || undefined;

    const payments = await prisma.supplierPayment.findMany({
      where: {
        agencyId: context.agencyId,
        archivedAt: null,
        ...(supplierId ? { supplierId } : {}),
        ...(payableId ? { payableId } : {}),
        ...(bookingId ? { bookingId } : {}),
        ...(search
          ? {
              OR: [
                { payeeName: { contains: search, mode: "insensitive" } },
                { paymentNumber: { contains: search, mode: "insensitive" } },
                { referenceNumber: { contains: search, mode: "insensitive" } },
                { notes: { contains: search, mode: "insensitive" } },
                { supplier: { name: { contains: search, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      include: {
        supplier: { select: { id: true, name: true, type: true } },
        payable: { select: { id: true, payableNumber: true, payeeName: true, description: true, serviceType: true } },
        booking: { select: { id: true, bookingNumber: true, trip: { select: { id: true, tripNumber: true, title: true } } } },
      },
      orderBy: { paymentDate: "desc" },
    });

    return apiSuccess(payments);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * POST /api/finance/supplier-payments
 * Record a disbursement to a supplier.
 */
export async function POST(request: NextRequest) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "FINANCE", "CREATE", "You do not have permission to record supplier disbursements.");
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "FINANCE", "supplierDisbursements", "You do not have permission to record supplier disbursements.");
    const body = await validateJson(recordSupplierPaymentSchema, request);

    const payment = await financeService.recordSupplierPayment(
      context.agencyId,
      body,
      context.dbUser.id
    );

    return apiCreated(payment);
  } catch (error) {
    return handleApiError(error);
  }
}
