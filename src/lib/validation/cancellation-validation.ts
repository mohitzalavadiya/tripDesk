export interface CancellationAmountValidationInput {
  originalAmount: number;
  expectedRefund: number;
  cancellationPenalty: number;
  supplierRefundStatusChoice?: "PENDING" | "REFUND_DONE" | "NO_REFUND";
  actualAmountReceived?: number;
  receiptDate?: string;
  receiptReferenceNumber?: string;
  noRefundReason?: string;
  customerCancellationCharge?: number;
  customerRefundApproved?: number;
  waiveUnpaidPayable?: boolean;
  waiveReason?: string;
  reason?: string;
}

export interface CancellationAmountErrors {
  reason?: string;
  expectedRefund?: string;
  cancellationPenalty?: string;
  actualAmountReceived?: string;
  receiptDate?: string;
  receiptReferenceNumber?: string;
  noRefundReason?: string;
  customerCancellationCharge?: string;
  customerRefundApproved?: string;
  waiveReason?: string;
}

const toCents = (n: number) => Math.round(n * 100);
const formatInr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function validateCancellationAmounts(
  input: CancellationAmountValidationInput
): CancellationAmountErrors {
  const errors: CancellationAmountErrors = {};

  if (input.reason !== undefined && !input.reason.trim()) {
    errors.reason = "Cancellation reason is required.";
  }

  const maxCents = toCents(Math.max(0, input.originalAmount || 0));
  const refundCents = toCents(input.expectedRefund || 0);
  const penaltyCents = toCents(input.cancellationPenalty || 0);

  if (!Number.isFinite(input.expectedRefund) || refundCents < 0) {
    errors.expectedRefund = "Expected supplier refund cannot be negative.";
  } else if (refundCents > maxCents) {
    errors.expectedRefund = `Expected supplier refund cannot exceed ${formatInr(input.originalAmount)}.`;
  }

  if (!Number.isFinite(input.cancellationPenalty) || penaltyCents < 0) {
    errors.cancellationPenalty = "Cancellation penalty cannot be negative.";
  } else if (penaltyCents > maxCents) {
    errors.cancellationPenalty = `Cancellation penalty cannot exceed ${formatInr(input.originalAmount)}.`;
  }

  if (
    !errors.expectedRefund &&
    !errors.cancellationPenalty &&
    refundCents + penaltyCents > maxCents
  ) {
    const msg = `Supplier refund and cancellation penalty together cannot exceed ${formatInr(input.originalAmount)}.`;
    errors.expectedRefund = msg;
    errors.cancellationPenalty = msg;
  }

  if (
    input.customerCancellationCharge !== undefined &&
    (!Number.isFinite(input.customerCancellationCharge) ||
      toCents(input.customerCancellationCharge) < 0)
  ) {
    errors.customerCancellationCharge = "Customer cancellation charge cannot be negative.";
  }

  if (
    input.customerRefundApproved !== undefined &&
    (!Number.isFinite(input.customerRefundApproved) ||
      toCents(input.customerRefundApproved) < 0)
  ) {
    errors.customerRefundApproved = "Customer refund approved cannot be negative.";
  }

  if (input.waiveUnpaidPayable && !input.waiveReason?.trim()) {
    errors.waiveReason = "A reason is required when waiving an unpaid supplier payable.";
  }

  if (input.supplierRefundStatusChoice === "REFUND_DONE") {
    const actual = Number(input.actualAmountReceived ?? 0);
    const actualCents = toCents(actual);
    if (!Number.isFinite(actual) || Math.abs(actual * 100 - actualCents) > 1e-6) {
      errors.actualAmountReceived = "Actual refund amount must have at most 2 decimal places.";
    } else if (actualCents < 1) {
      errors.actualAmountReceived = "Actual refund amount must be at least ₹0.01.";
    } else if (actualCents > refundCents) {
      errors.actualAmountReceived = `Actual refund cannot exceed expected refund of ${formatInr(input.expectedRefund || 0)}.`;
    }

    if (!input.receiptDate || Number.isNaN(new Date(input.receiptDate).getTime())) {
      errors.receiptDate = "Valid receipt date is required.";
    }
    if (!input.receiptReferenceNumber?.trim()) {
      errors.receiptReferenceNumber = "Transaction / reference number is required.";
    }
  } else if (input.supplierRefundStatusChoice === "NO_REFUND") {
    if (input.noRefundReason !== undefined && !input.noRefundReason.trim()) {
      errors.noRefundReason = "Reason for no refund is required.";
    }
  }

  return errors;
}
