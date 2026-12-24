import {
  apiSuccess,
  ForbiddenError,
  handleApiError,
  requireMemberReadAccess,
  requireMemberWriteAccess,
  ValidationError,
} from "@/lib/api";
import prisma from "@/lib/prisma";
import {
  formatInvoiceNumber,
  getIndianFinancialYear,
  validateInvoicePrefix,
} from "@/lib/validation/invoice-prefix";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const context = await requireMemberReadAccess();
    const financialYear = getIndianFinancialYear();

    const [agency, seq] = await Promise.all([
      prisma.agency.findUnique({
        where: { id: context.agencyId },
        select: { invoicePrefix: true },
      }),
      prisma.invoiceSequence.findUnique({
        where: {
          agencyId_financialYear: {
            agencyId: context.agencyId,
            financialYear,
          },
        },
        select: { lastNumber: true },
      }),
    ]);

    const prefix = agency?.invoicePrefix ?? null;
    const lastNumber = seq?.lastNumber ?? 0;
    const nextNumber = lastNumber + 1;

    return apiSuccess({
      prefix,
      financialYear,
      lastNumber,
      nextNumber,
      nextInvoicePreview: formatInvoiceNumber(prefix, financialYear, nextNumber),
      followingInvoicePreview: formatInvoiceNumber(prefix, financialYear, nextNumber + 1),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const context = await requireMemberWriteAccess();
    if (!context.isAgencyOwner) {
      throw new ForbiddenError("Only the Agency Owner can update invoice numbering settings.");
    }

    const body = await request.json().catch(() => ({}));
    const rawPrefix = body?.prefix === undefined ? null : body.prefix;

    if (rawPrefix !== null && typeof rawPrefix !== "string") {
      throw new ValidationError("Invoice prefix must be a string or null.");
    }

    const validation = validateInvoicePrefix(rawPrefix);
    if (!validation.valid) {
      throw new ValidationError(validation.error || "Invalid invoice prefix.");
    }

    const financialYear = getIndianFinancialYear();

    const [updatedAgency, seq] = await Promise.all([
      prisma.agency.update({
        where: { id: context.agencyId },
        data: { invoicePrefix: validation.normalized },
        select: { invoicePrefix: true },
      }),
      prisma.invoiceSequence.findUnique({
        where: {
          agencyId_financialYear: {
            agencyId: context.agencyId,
            financialYear,
          },
        },
        select: { lastNumber: true },
      }),
    ]);

    const prefix = updatedAgency.invoicePrefix ?? null;
    const lastNumber = seq?.lastNumber ?? 0;
    const nextNumber = lastNumber + 1;

    return apiSuccess({
      prefix,
      financialYear,
      lastNumber,
      nextNumber,
      nextInvoicePreview: formatInvoiceNumber(prefix, financialYear, nextNumber),
      followingInvoicePreview: formatInvoiceNumber(prefix, financialYear, nextNumber + 1),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
