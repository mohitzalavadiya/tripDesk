import {
  formatInvoiceNumber,
  getIndianFinancialYear,
} from "@/lib/validation/invoice-prefix";
import { Prisma } from "@prisma/client";
import "server-only";

export const invoiceSequenceService = {
  /**
   * Concurrency-safe atomic generation of sequential invoice numbers per agency + Indian Financial Year
   * (e.g. TRIPMAIN-26-27-0001 or INV-26-27-0001).
   * Must be called inside a Prisma transaction client.
   */
  async getNextInvoiceNumber(
    agencyId: string,
    tx: Prisma.TransactionClient,
    now: Date = new Date()
  ): Promise<string> {
    const financialYear = getIndianFinancialYear(now);

    const [agency, sequence] = await Promise.all([
      tx.agency.findUnique({
        where: { id: agencyId },
        select: { invoicePrefix: true },
      }),
      tx.invoiceSequence.upsert({
        where: {
          agencyId_financialYear: {
            agencyId,
            financialYear,
          },
        },
        create: {
          agencyId,
          financialYear,
          lastNumber: 1,
        },
        update: {
          lastNumber: {
            increment: 1,
          },
        },
        select: {
          lastNumber: true,
        },
      }),
    ]);

    return formatInvoiceNumber(agency?.invoicePrefix, financialYear, sequence.lastNumber);
  },
};
