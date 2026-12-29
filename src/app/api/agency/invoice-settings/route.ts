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
  buildDefaultInvoiceTerms,
  formatInvoiceNumber,
  getIndianFinancialYear,
  isLegacyDefaultInvoiceTerms,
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
        select: {
          name: true,
          invoicePrefix: true,
          bankName: true,
          accountHolderName: true,
          accountNumber: true,
          ifscCode: true,
          bankBranch: true,
          defaultInvoiceTerms: true,
        },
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
      bankName: agency?.bankName ?? null,
      accountHolderName: agency?.accountHolderName ?? null,
      accountNumber: agency?.accountNumber ?? null,
      ifscCode: agency?.ifscCode ?? null,
      bankBranch: agency?.bankBranch ?? null,
      defaultInvoiceTerms:
        agency?.defaultInvoiceTerms && !isLegacyDefaultInvoiceTerms(agency.defaultInvoiceTerms)
          ? agency.defaultInvoiceTerms
          : buildDefaultInvoiceTerms(agency?.name),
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
    const updateData: Record<string, string | null> = {};

    if ("prefix" in body) {
      const rawPrefix = body.prefix === undefined ? null : body.prefix;
      if (rawPrefix !== null && typeof rawPrefix !== "string") {
        throw new ValidationError("Invoice prefix must be a string or null.");
      }
      const validation = validateInvoicePrefix(rawPrefix);
      if (!validation.valid) {
        throw new ValidationError(validation.error || "Invalid invoice prefix.");
      }
      updateData.invoicePrefix = validation.normalized;
    }

    const optionalTextFields = [
      "bankName",
      "accountHolderName",
      "accountNumber",
      "ifscCode",
      "bankBranch",
      "defaultInvoiceTerms",
    ] as const;

    for (const field of optionalTextFields) {
      if (field in body) {
        const val = body[field];
        if (val !== null && val !== undefined && typeof val !== "string") {
          throw new ValidationError(`${field} must be a string or null.`);
        }
        const trimmed = typeof val === "string" ? val.trim() : "";
        updateData[field] = trimmed.length > 0 ? trimmed : null;
      }
    }

    const financialYear = getIndianFinancialYear();

    const [updatedAgency, seq] = await Promise.all([
      prisma.agency.update({
        where: { id: context.agencyId },
        data: updateData,
        select: {
          name: true,
          invoicePrefix: true,
          bankName: true,
          accountHolderName: true,
          accountNumber: true,
          ifscCode: true,
          bankBranch: true,
          defaultInvoiceTerms: true,
        },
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
      bankName: updatedAgency?.bankName ?? null,
      accountHolderName: updatedAgency?.accountHolderName ?? null,
      accountNumber: updatedAgency?.accountNumber ?? null,
      ifscCode: updatedAgency?.ifscCode ?? null,
      bankBranch: updatedAgency?.bankBranch ?? null,
      defaultInvoiceTerms: updatedAgency?.defaultInvoiceTerms ?? null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
