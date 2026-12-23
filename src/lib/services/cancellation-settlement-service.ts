import { prisma } from "@/lib/prisma";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/errors";
import { validateCancellationAmounts } from "@/lib/validation/cancellation-validation";
import { Prisma } from "@prisma/client";

export interface CancelServiceInput {
  serviceType: "HOTEL" | "VEHICLE";
  hotelConfirmationId?: string;
  vehicleDispatchId?: string;
  supplierPayableId?: string;
  reason: string;
  cancellationRef?: string;
  cancellationPenalty?: number;
  expectedRefund?: number;
  refundMethod?: "CASH_BANK" | "SUPPLIER_CREDIT" | "NO_REFUND";
  supplierRefundStatusChoice?: "PENDING" | "REFUND_DONE" | "NO_REFUND";
  actualAmountReceived?: number;
  receiptDate?: string;
  receiptReferenceNumber?: string;
  receiptNotes?: string;
  noRefundReason?: string;
  customerCancellationCharge?: number;
  customerRefundApproved?: number;
  waiveUnpaidPayable?: boolean;
  waiveReason?: string;
  isLegacyBackfill?: boolean;
  notes?: string;
}

export function computeCancellationCostSummary(input: {
  originalAmount: number;
  paidAmount: number;
  waivedAmount: number;
  expectedRefund: number;
  actualCashRefund: number;
  supplierCreditReceived: number;
  cancellationPenalty: number;
}) {
  const unpaidPayable = Math.max(0, input.originalAmount - input.paidAmount - input.waivedAmount);
  const totalSupplierRecovered = input.actualCashRefund + input.supplierCreditReceived;
  const pendingRefund = Math.max(0, input.expectedRefund - totalSupplierRecovered);
  const netCancelledCost = Math.max(0, input.paidAmount - totalSupplierRecovered + unpaidPayable);
  return {
    originalAmount: input.originalAmount,
    paidAmount: input.paidAmount,
    unpaidPayable,
    waivedAmount: input.waivedAmount,
    expectedRefund: input.expectedRefund,
    actualCashRefund: input.actualCashRefund,
    supplierCreditReceived: input.supplierCreditReceived,
    pendingRefund,
    cancellationPenalty: input.cancellationPenalty,
    netCancelledCost,
  };
}

export interface RecordSupplierRefundInput {
  amount: number;
  method: "CASH_BANK" | "SUPPLIER_CREDIT";
  referenceNumber: string;
  overRefundReason?: string;
  notes?: string;
}

export interface ApplySupplierCreditInput {
  targetPayableId: string;
  amount: number;
  notes?: string;
}

export const cancellationSettlementService = {
  async listOperationCancellations(agencyId: string, tripOperationId: string) {
    return prisma.serviceCancellation.findMany({
      where: { agencyId, tripOperationId },
      include: {
        refundReceipts: {
          include: { creditApplications: true },
          orderBy: { receivedAt: "desc" },
        },
        payableAdjustments: { orderBy: { adjustedAt: "desc" } },
        customerPayments: {
          where: { archivedAt: null },
          select: {
            id: true,
            paymentNumber: true,
            refundedAmount: true,
            paymentMethod: true,
            status: true,
            refundedAt: true,
            referenceNumber: true,
          },
          orderBy: { paymentDate: "desc" },
        },
      },
      orderBy: { cancelledAt: "desc" },
    });
  },

  async cancelServiceBooking(
    agencyId: string,
    tripOperationId: string,
    input: CancelServiceInput,
    userId?: string
  ) {
    if (input.serviceType === "HOTEL" && !input.hotelConfirmationId) {
      throw new ValidationError("hotelConfirmationId is required for HOTEL cancellation.");
    }
    if (input.serviceType === "VEHICLE" && !input.vehicleDispatchId) {
      throw new ValidationError("vehicleDispatchId is required for VEHICLE cancellation.");
    }
    if (!input.reason?.trim()) {
      throw new ValidationError("Cancellation reason is required.");
    }
    if ((input.expectedRefund ?? 0) < 0 || (input.cancellationPenalty ?? 0) < 0) {
      throw new ValidationError("Expected refund and cancellation penalty cannot be negative.");
    }
    if (input.waiveUnpaidPayable && !input.waiveReason?.trim()) {
      throw new ValidationError("A reason is required when waiving an unpaid supplier payable.");
    }

    return prisma.$transaction(async (tx) => {
      const op = await tx.tripOperation.findFirst({
        where: { id: tripOperationId, agencyId },
      });
      if (!op) throw new NotFoundError("Trip operation not found.");

      if (input.serviceType === "HOTEL") {
        await tx.$queryRaw`SELECT "id" FROM "hotel_confirmations" WHERE "id" = ${input.hotelConfirmationId} AND "agencyId" = ${agencyId} FOR UPDATE`;
        const existing = await tx.serviceCancellation.findFirst({
          where: { agencyId, hotelConfirmationId: input.hotelConfirmationId, reinstatedAt: null },
        });
        if (existing) {
          throw new ConflictError("Hotel confirmation is already cancelled.", {
            existingCancellationId: existing.id,
          });
        }
        await tx.hotelConfirmation.update({
          where: { id: input.hotelConfirmationId! },
          data: { status: "CANCELLED" },
        });
      } else {
        await tx.$queryRaw`SELECT "id" FROM "vehicle_dispatches" WHERE "id" = ${input.vehicleDispatchId} AND "agencyId" = ${agencyId} FOR UPDATE`;
        const existing = await tx.serviceCancellation.findFirst({
          where: { agencyId, vehicleDispatchId: input.vehicleDispatchId, reinstatedAt: null },
        });
        if (existing) {
          throw new ConflictError("Vehicle dispatch is already cancelled.", {
            existingCancellationId: existing.id,
          });
        }
        await tx.vehicleDispatch.update({
          where: { id: input.vehicleDispatchId! },
          data: { status: "CANCELLED" },
        });
      }

      let originalAmount = 0;
      let supplierId: string | null = null;
      let payableId: string | null = input.supplierPayableId || null;

      if (payableId) {
        const payable = await tx.supplierPayable.findFirst({
          where: { id: payableId, agencyId, archivedAt: null },
        });
        if (!payable) throw new NotFoundError("Supplier payable not found.");
        originalAmount = Number(payable.actualAmount ?? payable.plannedAmount ?? 0);
        supplierId = payable.supplierId;
      }

      const statusChoice = input.supplierRefundStatusChoice;
      const expectedRefund =
        statusChoice === "NO_REFUND" ? 0 : Math.max(0, Number(input.expectedRefund || 0));
      const penalty = Math.max(0, Number(input.cancellationPenalty || 0));

      const amountErrors = validateCancellationAmounts({
        originalAmount,
        expectedRefund,
        cancellationPenalty: penalty,
        supplierRefundStatusChoice: statusChoice,
        actualAmountReceived: input.actualAmountReceived,
        receiptDate: input.receiptDate,
        receiptReferenceNumber: input.receiptReferenceNumber,
        noRefundReason: statusChoice === "NO_REFUND" ? (input.noRefundReason ?? "") : undefined,
        customerCancellationCharge: Number(input.customerCancellationCharge ?? 0),
        customerRefundApproved: Number(input.customerRefundApproved ?? 0),
        waiveUnpaidPayable: input.waiveUnpaidPayable,
        waiveReason: input.waiveReason,
        reason: input.reason,
      });
      const firstAmountError = Object.values(amountErrors).find(Boolean);
      if (firstAmountError) {
        throw new ValidationError(firstAmountError);
      }

      if (statusChoice === "REFUND_DONE" && input.refundMethod === "NO_REFUND") {
        throw new ValidationError("Refund method must be CASH_BANK or SUPPLIER_CREDIT when refund is done.");
      }

      const refundMethod =
        statusChoice === "NO_REFUND"
          ? "NO_REFUND"
          : input.refundMethod || (expectedRefund > 0 ? "CASH_BANK" : "NO_REFUND");

      let refundStatus: "PENDING" | "PARTIAL" | "RECEIVED" | "NO_REFUND" =
        refundMethod === "NO_REFUND" || expectedRefund === 0 ? "NO_REFUND" : "PENDING";

      let actualPaise = 0;
      const expectedPaise = Math.round(expectedRefund * 100);
      if (statusChoice === "REFUND_DONE") {
        actualPaise = Math.round(Number(input.actualAmountReceived || 0) * 100);
        if (actualPaise < 1) {
          throw new ValidationError("Actual refund amount must be at least ₹0.01.");
        }
        if (actualPaise > expectedPaise) {
          throw new ValidationError("Actual refund cannot exceed expected supplier refund.");
        }
        const dupRef = await tx.supplierRefundReceipt.findFirst({
          where: { agencyId, referenceNumber: input.receiptReferenceNumber!.trim() },
        });
        if (dupRef) {
          throw new ConflictError("Duplicate refund reference number.");
        }
        refundStatus = actualPaise >= expectedPaise ? "RECEIVED" : "PARTIAL";
      }

      const combinedNotes = [
        input.notes?.trim() || null,
        statusChoice === "NO_REFUND" && input.noRefundReason?.trim()
          ? `No Refund Reason: ${input.noRefundReason.trim()}`
          : null,
      ]
        .filter(Boolean)
        .join(" | ") || null;

      const cancellation = await tx.serviceCancellation.create({
        data: {
          agencyId,
          tripOperationId,
          serviceType: input.serviceType,
          hotelConfirmationId: input.serviceType === "HOTEL" ? input.hotelConfirmationId : null,
          vehicleDispatchId: input.serviceType === "VEHICLE" ? input.vehicleDispatchId : null,
          supplierPayableId: payableId,
          supplierId,
          originalAmount: new Prisma.Decimal(originalAmount),
          cancellationPenalty: new Prisma.Decimal(penalty),
          expectedRefund: new Prisma.Decimal(expectedRefund),
          refundMethod,
          refundStatus,
          customerCancellationCharge: new Prisma.Decimal(Math.max(0, Number(input.customerCancellationCharge || 0))),
          customerRefundApproved: new Prisma.Decimal(Math.max(0, Number(input.customerRefundApproved || 0))),
          customerRefundStatus: Number(input.customerRefundApproved || 0) > 0 ? "PENDING" : "NONE",
          reason: input.reason.trim(),
          cancellationRef: input.cancellationRef?.trim() || null,
          notes: combinedNotes,
          createdBy: userId,
          updatedBy: userId,
        },
      });

      if (statusChoice === "REFUND_DONE") {
        const receiptMethod: "CASH_BANK" | "SUPPLIER_CREDIT" =
          refundMethod === "SUPPLIER_CREDIT" ? "SUPPLIER_CREDIT" : "CASH_BANK";
        await tx.supplierRefundReceipt.create({
          data: {
            agencyId,
            serviceCancellationId: cancellation.id,
            supplierId,
            amount: new Prisma.Decimal((actualPaise / 100).toFixed(2)),
            method: receiptMethod,
            referenceNumber: input.receiptReferenceNumber!.trim(),
            overRefundReason: null,
            receivedAt: new Date(input.receiptDate!),
            notes: input.receiptNotes?.trim() || null,
            createdBy: userId,
          },
        });
      }

      if (payableId) {
        const payable = await tx.supplierPayable.findFirst({ where: { id: payableId, agencyId } });
        if (payable) {
          const paid = Number(payable.paidAmount || 0);
          const unpaid = Math.max(0, Number(payable.actualAmount ?? payable.plannedAmount ?? 0) - paid);
          if (unpaid > 0) {
            await tx.supplierPayableAdjustment.create({
              data: {
                agencyId,
                supplierPayableId: payable.id,
                serviceCancellationId: cancellation.id,
                adjustmentType: "WAIVER",
                amount: new Prisma.Decimal(unpaid),
                reason: `Unpaid balance waived on ${input.serviceType} cancellation: ${input.reason.trim()}`,
                adjustedBy: userId,
              },
            });
            await tx.supplierPayable.update({
              where: { id: payable.id },
              data: {
                status: paid > 0 ? "PAID" : "CANCELLED",
              },
            });
          }
        }
      }

      await tx.operationEvent.create({
        data: {
          agencyId,
          tripOperationId,
          eventType: "SERVICE_CANCELLED",
          description: `Cancelled ${input.serviceType} booking (${input.reason.trim()})`,
          metadata: {
            cancellationId: cancellation.id,
            serviceType: input.serviceType,
            expectedRefund,
            penalty,
          },
          createdBy: userId,
        },
      });

      return cancellation;
    });
  },

  async recordSupplierRefundReceipt(
    agencyId: string,
    cancellationId: string,
    input: RecordSupplierRefundInput,
    userId?: string
  ) {
    const rawAmount = Number(input.amount);
    if (!Number.isFinite(rawAmount)) {
      throw new ValidationError("Refund amount must be a valid number.");
    }
    const amountPaise = Math.round(rawAmount * 100);
    if (Math.abs(rawAmount * 100 - amountPaise) > 1e-6) {
      throw new ValidationError("Refund amount cannot have more than 2 decimal places.");
    }
    if (amountPaise < 1) {
      throw new ValidationError("Refund amount must be at least ₹0.01.");
    }
    if (!input.referenceNumber?.trim()) {
      throw new ValidationError("Reference number is required.");
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "service_cancellations" WHERE "id" = ${cancellationId} AND "agencyId" = ${agencyId} FOR UPDATE`;
      const cancellation = await tx.serviceCancellation.findFirst({
        where: { id: cancellationId, agencyId },
        include: { refundReceipts: true },
      });
      if (!cancellation) throw new NotFoundError("Service cancellation not found.");

      const dup = await tx.supplierRefundReceipt.findFirst({
        where: { agencyId, referenceNumber: input.referenceNumber.trim() },
      });
      if (dup) throw new ConflictError("Duplicate refund reference number.");

      const expectedPaise = Math.round(Number(cancellation.expectedRefund || 0) * 100);
      const priorPaise = cancellation.refundReceipts.reduce(
        (s, r) => s + Math.round(Number(r.amount || 0) * 100),
        0
      );
      const remainingPaise = Math.max(0, expectedPaise - priorPaise);

      if (remainingPaise <= 0) {
        throw new ConflictError("No remaining expected supplier refund is left to record.");
      }
      if (amountPaise > remainingPaise) {
        throw new ValidationError(
          `Refund amount cannot exceed remaining expected refund of ₹${(remainingPaise / 100).toFixed(2)}.`
        );
      }

      const receipt = await tx.supplierRefundReceipt.create({
        data: {
          agencyId,
          serviceCancellationId: cancellation.id,
          supplierId: cancellation.supplierId,
          amount: new Prisma.Decimal((amountPaise / 100).toFixed(2)),
          method: input.method,
          referenceNumber: input.referenceNumber.trim(),
          overRefundReason: null,
          notes: input.notes?.trim() || null,
          createdBy: userId,
        },
      });

      const nextPaise = priorPaise + amountPaise;
      const newStatus = nextPaise >= expectedPaise ? "RECEIVED" : "PARTIAL";
      await tx.serviceCancellation.update({
        where: { id: cancellation.id },
        data: { refundStatus: newStatus, updatedBy: userId },
      });

      return receipt;
    });
  },

  async applySupplierCredit(
    agencyId: string,
    receiptId: string,
    input: ApplySupplierCreditInput,
    userId?: string
  ) {
    if (!input.amount || input.amount <= 0) {
      throw new ValidationError("Credit application amount must be greater than zero.");
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "supplier_refund_receipts" WHERE "id" = ${receiptId} AND "agencyId" = ${agencyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "supplier_payables" WHERE "id" = ${input.targetPayableId} AND "agencyId" = ${agencyId} FOR UPDATE`;

      const receipt = await tx.supplierRefundReceipt.findFirst({
        where: { id: receiptId, agencyId },
        include: { creditApplications: true },
      });
      if (!receipt) throw new NotFoundError("Supplier refund receipt not found.");
      if (receipt.method !== "SUPPLIER_CREDIT") {
        throw new ValidationError("Only SUPPLIER_CREDIT receipts can be applied to payables.");
      }

      const targetPayable = await tx.supplierPayable.findFirst({
        where: { id: input.targetPayableId, agencyId, archivedAt: null },
      });
      if (!targetPayable) throw new NotFoundError("Target supplier payable not found.");
      if (targetPayable.status === "CANCELLED" || targetPayable.status === "PAID") {
        throw new ValidationError("Cannot apply credit to a CANCELLED or PAID payable.");
      }
      if (receipt.supplierId && targetPayable.supplierId && receipt.supplierId !== targetPayable.supplierId) {
        throw new ValidationError("Supplier credit can only be applied to payables for the same supplier.");
      }

      const appliedSoFar = receipt.creditApplications.reduce((s, a) => s + Number(a.amount), 0);
      const availableCredit = Math.max(0, Number(receipt.amount) - appliedSoFar);
      if (input.amount > availableCredit) {
        throw new ValidationError("Application amount exceeds available supplier credit.");
      }

      const app = await tx.supplierCreditApplication.create({
        data: {
          agencyId,
          supplierRefundReceiptId: receipt.id,
          targetPayableId: targetPayable.id,
          amount: new Prisma.Decimal(input.amount),
          notes: input.notes?.trim() || null,
          createdBy: userId,
        },
      });

      const allApps = await tx.supplierCreditApplication.findMany({
        where: { agencyId, targetPayableId: targetPayable.id },
      });
      const totalCreditsOnTarget = allApps.reduce((s, a) => s + Number(a.amount), 0);
      const remaining = Math.max(
        0,
        Number(targetPayable.actualAmount ?? targetPayable.plannedAmount ?? 0) - Number(targetPayable.paidAmount || 0) - totalCreditsOnTarget
      );

      await tx.supplierPayable.update({
        where: { id: targetPayable.id },
        data: {
          status: remaining === 0 ? "PAID" : "PARTIALLY_PAID",
        },
      });

      return app;
    });
  },

  async recordCustomerRefund(
    agencyId: string,
    userId: string,
    cancellationId: string,
    input: {
      amount: number;
      paymentMethod: string;
      refundDate?: string | Date;
      referenceNumber?: string;
      notes?: string;
      idempotencyKey?: string;
    }
  ) {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new ValidationError("Refund amount must be greater than zero");
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "service_cancellations" WHERE "id" = ${cancellationId} AND "agencyId" = ${agencyId} FOR UPDATE`;

      const cancellation = await tx.serviceCancellation.findFirst({
        where: { id: cancellationId, agencyId },
      });
      if (!cancellation) throw new Error("Cancellation record not found");

      const planned = Number(cancellation.customerRefundApproved || 0);
      if (planned <= 0) {
        throw new Error("No customer refund is approved for this cancellation");
      }

      const existingRefunds = await tx.payment.findMany({
        where: {
          agencyId,
          serviceCancellationId: cancellation.id,
          archivedAt: null,
          status: "REFUNDED",
        },
        select: { refundedAmount: true },
      });
      const alreadyPaid = existingRefunds.reduce(
        (sum, p) => sum + Number(p.refundedAmount || 0),
        0
      );

      const newPaid = Math.round((alreadyPaid + input.amount) * 100) / 100;
      if (newPaid > Math.round(planned * 100) / 100) {
        throw new Error(
          `Refund amount exceeds remaining approved customer refund (${(planned - alreadyPaid).toFixed(2)})`
        );
      }

      const operation = await tx.tripOperation.findFirst({
        where: { id: cancellation.tripOperationId, agencyId },
        select: { bookingId: true, tripId: true },
      });
      const bookingId = operation?.bookingId;
      const tripId = operation?.tripId;
      if (!bookingId || !tripId) throw new Error("Booking not found for this cancellation");

      const booking = await tx.booking.findFirst({
        where: { id: bookingId, agencyId },
        select: { id: true, customerId: true },
      });
      if (!booking) throw new Error("Booking not found");

      const activePayments = await tx.payment.findMany({
        where: {
          bookingId: booking.id,
          agencyId,
          archivedAt: null,
          status: { in: ["COMPLETED", "REFUNDED"] },
        },
        select: { amount: true, refundedAmount: true },
      });

      const netPaid = activePayments.reduce(
        (sum, p) => sum + Number(p.amount) - Number(p.refundedAmount || 0),
        0
      );
      if (input.amount > Math.round(netPaid * 100) / 100) {
        throw new ValidationError(`Refund amount cannot exceed booking net paid amount (${netPaid.toFixed(2)})`);
      }

      const paymentNumber = `REF-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const refundDate = input.refundDate ? new Date(input.refundDate) : new Date();

      const payment = await tx.payment.create({
        data: {
          agencyId,
          bookingId: booking.id,
          tripId,
          customerId: booking.customerId,
          serviceCancellationId: cancellation.id,
          paymentNumber,
          paymentType: "REFUND",
          amount: new Prisma.Decimal(0),
          refundedAmount: new Prisma.Decimal(input.amount),
          refundedAt: refundDate,
          paymentMethod: input.paymentMethod as any,
          paymentDate: refundDate,
          status: "REFUNDED",
          referenceNumber: input.referenceNumber?.trim() || null,
          notes: input.notes?.trim() || `Customer refund for cancellation ${cancellation.id}`,
          receivedBy: userId,
        },
      });

      const nextStatus =
        newPaid >= Math.round(planned * 100) / 100 ? "COMPLETED" : "PARTIAL";

      await tx.serviceCancellation.update({
        where: { id: cancellation.id },
        data: {
          customerRefundStatus: nextStatus as any,
        },
      });

      await tx.operationEvent.create({
        data: {
          agencyId,
          tripOperationId: cancellation.tripOperationId,
          eventType: "CUSTOMER_REFUND_RECORDED",
          description: `Recorded customer refund of ${input.amount} (${nextStatus})`,
          createdBy: userId,
          metadata: {
            serviceCancellationId: cancellation.id,
            paymentId: payment.id,
            amount: input.amount,
            customerRefundedAmount: newPaid,
            customerRefundStatus: nextStatus,
          },
        },
      });

      return payment;
    });
  },

  async reinstateServiceBooking(
    _agencyId: string,
    _tripOperationId: string,
    _cancellationId: string,
    _reason: string,
    _userId?: string
  ) {
    throw new ConflictError(
      "Cancelled bookings are permanent and cannot be reinstated. Create a new booking instead."
    );
  },
};
