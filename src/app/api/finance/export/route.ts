import {
  enforceStaffPermission,
  handleApiError,
  requireReadAccess,
  validateQueryParams,
} from "@/lib/api";
import { financeService } from "@/lib/services/finance-service";
import { getMemberFinanceCapabilities } from "@/lib/services/staff-permission-service";
import { financeFilterSchema } from "@/lib/validation/finance-schema";
import { NextRequest,NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/export
 * Downloads financial CSV report.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "FINANCE",
      "VIEW",
      "You do not have permission to export financial data."
    );
    const query = validateQueryParams(financeFilterSchema, request.nextUrl.searchParams);

    const caps = await getMemberFinanceCapabilities(context.dbUser.role, context.agencyId, context.dbUser.id);
    const csvData = await financeService.generateFinanceCsv(context.agencyId, query, {
      includeMargins: caps.allowMargins,
      includePayables: caps.allowSupplierDisbursements,
    });

    const filename = `yourtraveldesk-finance-report-${new Date().toISOString().slice(0, 10)}.csv`;

    return new NextResponse(csvData, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
