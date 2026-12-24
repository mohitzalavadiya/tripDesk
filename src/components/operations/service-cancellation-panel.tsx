"use client";

import { useState, useEffect, useCallback } from "react";
import { Ban, CheckCircle2, CreditCard, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { validateCancellationAmounts } from "@/lib/validation/cancellation-validation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/context/auth-context";
import { invalidateApiCache } from "@/lib/api-client/request-cache";

export interface ServiceCancellationItem {
  id: string;
  serviceType: "HOTEL" | "VEHICLE";
  hotelConfirmationId: string | null;
  vehicleAssignmentId: string | null;
  cancellationReason: string;
  supplierRefundMethod: "CASH_BANK_REFUND" | "SUPPLIER_CREDIT" | "NO_REFUND";
  refundMethod?: string;
  supplierRefundExpected: string | number;
  supplierRefundReceived: string | number;
  supplierCreditAmount: string | number;
  supplierCreditRemaining: string | number;
  supplierRefundStatus: string;
  customerRefundPlanned: string | number;
  customerRefundPaid: string | number;
  customerRefundStatus: string;
  cancelledAt: string;
  refundReceipts?: Array<{
    id: string;
    method: string;
    amount: string | number;
    remainingCredit: string | number;
    receivedAt: string;
  }>;
}

interface CancelServiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  operationId: string;
  serviceType: "HOTEL" | "VEHICLE";
  serviceId: string;
  serviceLabel: string;
  supplierName?: string;
  bookingRef?: string;
  supplierPayableId?: string;
  originalAmount?: number;
  paidAmount?: number;
  outstandingAmount?: number;
  isLegacyBackfill?: boolean;
  onSuccess: () => void;
  onExistingCancellation?: (existingCancellationId: string) => void;
}

export function CancelServiceDialog({
  open,
  onOpenChange,
  operationId,
  serviceType,
  serviceId,
  serviceLabel,
  supplierName,
  bookingRef,
  supplierPayableId,
  originalAmount = 0,
  paidAmount = 0,
  outstandingAmount = 0,
  isLegacyBackfill = false,
  onSuccess,
  onExistingCancellation,
}: CancelServiceDialogProps) {
  const [reason, setReason] = useState("");
  const [cancellationRef, setCancellationRef] = useState("");
  const [notes, setNotes] = useState("");
  const [supplierRefundStatusChoice, setSupplierRefundStatusChoice] = useState<
    "PENDING" | "REFUND_DONE" | "NO_REFUND"
  >("PENDING");
  const [refundMethod, setRefundMethod] = useState<
    "CASH_BANK" | "SUPPLIER_CREDIT"
  >("CASH_BANK");
  const [supplierRefundExpected, setSupplierRefundExpected] = useState("0");
  const [supplierRetentionFee, setSupplierRetentionFee] = useState("0");
  const [actualAmountReceived, setActualAmountReceived] = useState("");
  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [receiptReferenceNumber, setReceiptReferenceNumber] = useState("");
  const [receiptNotes, setReceiptNotes] = useState("");
  const [noRefundReason, setNoRefundReason] = useState("");
  const [customerCancellationCharge, setCustomerCancellationCharge] = useState("0");
  const [customerRefundPlanned, setCustomerRefundPlanned] = useState("0");
  const [waiveUnpaidPayable, setWaiveUnpaidPayable] = useState(false);
  const [waiveReason, setWaiveReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expectedNum =
    supplierRefundStatusChoice === "NO_REFUND"
      ? 0
      : Number(supplierRefundExpected === "" ? 0 : supplierRefundExpected);
  const penaltyNum = Number(supplierRetentionFee === "" ? 0 : supplierRetentionFee);
  const actualNum =
    supplierRefundStatusChoice === "REFUND_DONE"
      ? Number(actualAmountReceived === "" ? 0 : actualAmountReceived)
      : 0;
  const custRefundNum = Number(customerRefundPlanned === "" ? 0 : customerRefundPlanned);
  const custChargeNum = Number(customerCancellationCharge === "" ? 0 : customerCancellationCharge);

  const validationErrors = validateCancellationAmounts({
    originalAmount,
    expectedRefund: expectedNum,
    cancellationPenalty: penaltyNum,
    supplierRefundStatusChoice,
    actualAmountReceived: supplierRefundStatusChoice === "REFUND_DONE" ? actualNum : undefined,
    receiptDate: supplierRefundStatusChoice === "REFUND_DONE" ? receiptDate : undefined,
    receiptReferenceNumber:
      supplierRefundStatusChoice === "REFUND_DONE" ? receiptReferenceNumber : undefined,
    noRefundReason: supplierRefundStatusChoice === "NO_REFUND" ? noRefundReason : undefined,
    customerCancellationCharge: custChargeNum,
    customerRefundApproved: custRefundNum,
    waiveUnpaidPayable,
    waiveReason,
    reason,
  });
  const hasValidationErrors = Object.keys(validationErrors).length > 0;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/operations/${operationId}/cancellations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceType,
          hotelConfirmationId: serviceType === "HOTEL" ? serviceId : undefined,
          vehicleDispatchId: serviceType === "VEHICLE" ? serviceId : undefined,
          supplierPayableId,
          reason: reason.trim(),
          cancellationRef: cancellationRef.trim() || undefined,
          notes: notes.trim() || undefined,
          supplierRefundStatusChoice,
          refundMethod: supplierRefundStatusChoice === "NO_REFUND" ? "NO_REFUND" : refundMethod,
          expectedRefund: expectedNum,
          cancellationPenalty: penaltyNum,
          ...(supplierRefundStatusChoice === "REFUND_DONE"
            ? {
                actualAmountReceived: actualNum,
                receiptDate,
                receiptReferenceNumber: receiptReferenceNumber.trim(),
                receiptNotes: receiptNotes.trim() || undefined,
              }
            : {}),
          ...(supplierRefundStatusChoice === "NO_REFUND"
            ? { noRefundReason: noRefundReason.trim() }
            : {}),
          customerCancellationCharge: custChargeNum,
          customerRefundApproved: custRefundNum,
          waiveUnpaidPayable,
          waiveReason: waiveUnpaidPayable ? waiveReason.trim() : undefined,
          isLegacyBackfill,
        }),
      });
      const json = await res.json();
      if (res.status === 409 && json?.error?.details?.existingCancellationId) {
        setConfirmOpen(false);
        onOpenChange(false);
        if (onExistingCancellation) {
          onExistingCancellation(json.error.details.existingCancellationId);
        } else {
          onSuccess();
        }
        return;
      }
      if (!res.ok) {
        throw new Error(json?.error?.message || json?.error || "Failed to cancel booking");
      }
      setConfirmOpen(false);
      onOpenChange(false);
      invalidateApiCache(["/api/operations", "/api/finance", "/api/payments", "/api/bookings", "/api/dashboard"]);
      onSuccess();
    } catch (err: any) {
      setError(err?.message || "Failed to cancel booking");
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[min(850px,calc(100vw-32px))] max-w-[850px] sm:max-w-[850px] max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <Ban className="h-5 w-5" />
              {isLegacyBackfill
                ? `Record Cancellation Details (${serviceType === "HOTEL" ? "Hotel" : "Vehicle"})`
                : `Cancel ${serviceType === "HOTEL" ? "Hotel" : "Vehicle"} Booking`}
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden py-2 pr-1 text-sm">
            {/* Section 1: Booking & Original Supplier Financial Info */}
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <div className="mb-1.5 font-semibold text-slate-900">1. Booking &amp; Supplier Summary</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                <div><span className="text-slate-500">Service:</span> {serviceLabel}</div>
                {supplierName && <div><span className="text-slate-500">Supplier:</span> {supplierName}</div>}
                {bookingRef && <div><span className="text-slate-500">Ref:</span> {bookingRef}</div>}
                <div><span className="text-slate-500">Original Payable:</span> ₹{originalAmount.toLocaleString("en-IN")}</div>
                <div><span className="text-slate-500">Paid to Supplier:</span> ₹{paidAmount.toLocaleString("en-IN")}</div>
                <div><span className="text-slate-500">Outstanding:</span> ₹{outstandingAmount.toLocaleString("en-IN")}</div>
              </div>
            </div>

            {error && (
              <div className="rounded-md bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {/* Section 2: Cancellation Details */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900">2. Cancellation Details</div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Cancellation Reason *
                </label>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Guest requested change / Supplier unavailable"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Cancellation Ref (Optional)
                  </label>
                  <Input
                    value={cancellationRef}
                    onChange={(e) => setCancellationRef(e.target.value)}
                    placeholder="Supplier cancel ref #"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Notes (Optional)
                  </label>
                  <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Internal settlement notes"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Supplier Settlement */}
            <div className="space-y-3 border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-900">3. Supplier Settlement</div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Supplier Refund Status *
                  </label>
                  <Select
                    value={supplierRefundStatusChoice}
                    onValueChange={(val) =>
                      setSupplierRefundStatusChoice(val as "PENDING" | "REFUND_DONE" | "NO_REFUND")
                    }
                  >
                    <SelectTrigger className="w-full bg-white text-sm">
                      <SelectValue placeholder="Select refund status">
                        {(val) =>
                          val === "REFUND_DONE"
                            ? "Refund Done"
                            : val === "NO_REFUND"
                              ? "No Refund"
                              : "Pending"
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PENDING">Pending</SelectItem>
                      <SelectItem value="REFUND_DONE">Refund Done</SelectItem>
                      <SelectItem value="NO_REFUND">No Refund</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {supplierRefundStatusChoice !== "NO_REFUND" && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Expected Supplier Refund (₹)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={supplierRefundExpected}
                      onChange={(e) => setSupplierRefundExpected(e.target.value)}
                      className={validationErrors.expectedRefund ? "border-red-500 focus-visible:ring-red-500" : ""}
                    />
                    {validationErrors.expectedRefund && (
                      <p className="mt-1 text-[11px] text-red-600">{validationErrors.expectedRefund}</p>
                    )}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Cancellation Penalty / Retained (₹)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={supplierRetentionFee}
                    onChange={(e) => setSupplierRetentionFee(e.target.value)}
                    className={validationErrors.cancellationPenalty ? "border-red-500 focus-visible:ring-red-500" : ""}
                  />
                  {validationErrors.cancellationPenalty && (
                    <p className="mt-1 text-[11px] text-red-600">{validationErrors.cancellationPenalty}</p>
                  )}
                </div>
              </div>

              {supplierRefundStatusChoice === "PENDING" && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Expected Settlement Method
                    </label>
                    <Select
                      value={refundMethod}
                      onValueChange={(val) => setRefundMethod(val as "CASH_BANK" | "SUPPLIER_CREDIT")}
                    >
                      <SelectTrigger className="w-full bg-white text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CASH_BANK">Cash / Bank Refund</SelectItem>
                        <SelectItem value="SUPPLIER_CREDIT">Supplier Credit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              {supplierRefundStatusChoice === "REFUND_DONE" && (
                <div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50/40 p-3">
                  <div className="text-[11px] font-semibold text-emerald-900">
                    Actual Supplier Refund Receipt Details
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Actual Amount Received (₹) *
                      </label>
                      <Input
                        type="number"
                        min="0.01"
                        max={expectedNum > 0 ? expectedNum.toFixed(2) : undefined}
                        step="0.01"
                        value={actualAmountReceived}
                        onChange={(e) => setActualAmountReceived(e.target.value)}
                        placeholder="0.00"
                        className={validationErrors.actualAmountReceived ? "border-red-500 focus-visible:ring-red-500" : ""}
                      />
                      <p className="mt-1 text-[10px] text-slate-500">
                        Min: ₹0.01 • Max: ₹{expectedNum.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </p>
                      {validationErrors.actualAmountReceived && (
                        <p className="mt-0.5 text-[11px] text-red-600">{validationErrors.actualAmountReceived}</p>
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Receipt Date *
                      </label>
                      <Input
                        type="date"
                        value={receiptDate}
                        onChange={(e) => setReceiptDate(e.target.value)}
                        className={validationErrors.receiptDate ? "border-red-500 focus-visible:ring-red-500" : ""}
                      />
                      {validationErrors.receiptDate && (
                        <p className="mt-1 text-[11px] text-red-600">{validationErrors.receiptDate}</p>
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Refund Method *
                      </label>
                      <Select
                        value={refundMethod}
                        onValueChange={(val) => setRefundMethod(val as "CASH_BANK" | "SUPPLIER_CREDIT")}
                      >
                        <SelectTrigger className="w-full bg-white text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="CASH_BANK">Cash / Bank</SelectItem>
                          <SelectItem value="SUPPLIER_CREDIT">Supplier Credit</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Transaction / Reference Number *
                      </label>
                      <Input
                        value={receiptReferenceNumber}
                        onChange={(e) => setReceiptReferenceNumber(e.target.value)}
                        placeholder="UTR / Bank ref / Credit note #"
                        className={validationErrors.receiptReferenceNumber ? "border-red-500 focus-visible:ring-red-500" : ""}
                      />
                      {validationErrors.receiptReferenceNumber && (
                        <p className="mt-1 text-[11px] text-red-600">{validationErrors.receiptReferenceNumber}</p>
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Receipt Notes (Optional)
                      </label>
                      <Input
                        value={receiptNotes}
                        onChange={(e) => setReceiptNotes(e.target.value)}
                        placeholder="Receipt remarks"
                      />
                    </div>
                  </div>
                </div>
              )}

              {supplierRefundStatusChoice === "NO_REFUND" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Reason for No Refund *
                  </label>
                  <Input
                    value={noRefundReason}
                    onChange={(e) => setNoRefundReason(e.target.value)}
                    placeholder="e.g., Non-refundable tariff / 100% supplier retention"
                    className={validationErrors.noRefundReason ? "border-red-500 focus-visible:ring-red-500" : ""}
                  />
                  {validationErrors.noRefundReason && (
                    <p className="mt-1 text-[11px] text-red-600">{validationErrors.noRefundReason}</p>
                  )}
                </div>
              )}

              {outstandingAmount > 0 && (
                <div className="space-y-2 rounded-md bg-amber-50/70 p-2.5 text-xs">
                  <label className="flex items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={waiveUnpaidPayable}
                      onChange={(e) => setWaiveUnpaidPayable(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Waive remaining unpaid supplier payable (₹{outstandingAmount.toLocaleString("en-IN")})
                  </label>
                  {waiveUnpaidPayable && (
                    <Input
                      value={waiveReason}
                      onChange={(e) => setWaiveReason(e.target.value)}
                      placeholder="Reason for waiving unpaid payable *"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Section 4: Customer Settlement (Independent) */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-900">4. Customer Settlement (Independent)</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Customer Cancellation Charge (₹)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={customerCancellationCharge}
                    onChange={(e) => setCustomerCancellationCharge(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Customer Refund Approved (₹)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={customerRefundPlanned}
                    onChange={(e) => setCustomerRefundPlanned(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Section 5: Review Summary */}
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <div className="mb-1.5 font-semibold text-slate-900">5. Financial Review</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                <div><span className="text-slate-500">Original supplier payment:</span> <span className="font-medium">₹{paidAmount.toLocaleString("en-IN")}</span></div>
                <div><span className="text-slate-500">Expected supplier refund:</span> <span className="font-medium">₹{expectedNum.toLocaleString("en-IN")}</span></div>
                <div><span className="text-slate-500">Cancellation penalty:</span> <span className="font-medium">₹{penaltyNum.toLocaleString("en-IN")}</span></div>
                <div><span className="text-slate-500">Refund received now:</span> <span className="font-medium text-emerald-700">₹{actualNum.toLocaleString("en-IN")}</span></div>
                <div><span className="text-slate-500">Refund pending:</span> <span className="font-medium text-amber-700">₹{Math.max(0, expectedNum - actualNum).toLocaleString("en-IN")}</span></div>
                <div><span className="text-slate-500">Customer refund approved:</span> <span className="font-medium">₹{custRefundNum.toLocaleString("en-IN")}</span></div>
              </div>
              <p className="mt-2 text-[11px] font-medium text-rose-700">
                Cancellation is permanent — cancelled bookings cannot be reinstated. Create a new booking if needed.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Keep Booking
            </Button>
            <Button
              variant="destructive"
              disabled={hasValidationErrors || submitting}
              onClick={() => setConfirmOpen(true)}
            >
              Continue to Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirm Permanent Cancellation"
        description={`Are you sure you want to permanently cancel "${serviceLabel}"? Cancelled bookings cannot be reinstated.`}
        confirmText="Yes, Permanently Cancel"
        variant="destructive"
        loading={submitting}
        onConfirm={handleConfirm}
      />
    </>
  );
}

export function ServiceCancellationPanel({
  operationId,
  refreshKey,
  onUpdated,
}: {
  operationId: string;
  refreshKey?: number;
  onUpdated?: () => void;
}) {
  const { isAgencyOwner, hasStaffPermission } = useAuth();
  const canViewFinance = isAgencyOwner || hasStaffPermission("FINANCE", "view");
  const canDisburse = isAgencyOwner || hasStaffPermission("FINANCE", "supplierDisbursements");
  const canRefundCustomer = isAgencyOwner || hasStaffPermission("PAYMENTS", "refund");

  const [cancellations, setCancellations] = useState<ServiceCancellationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeAction, setActiveAction] = useState<{
    type: "SUPPLIER_REFUND" | "APPLY_CREDIT" | "CUSTOMER_REFUND";
    cancellation: ServiceCancellationItem;
    receiptId?: string;
  } | null>(null);
  const [amount, setAmount] = useState("");
  const [targetPayableId, setTargetPayableId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadCancellations = useCallback(async () => {
    if (!operationId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/operations/${operationId}/cancellations`);
      const json = await res.json();
      if (res.ok && Array.isArray(json.data)) {
        setCancellations(json.data);
      }
    } finally {
      setLoading(false);
    }
  }, [operationId]);

  useEffect(() => {
    loadCancellations();
  }, [loadCancellations, refreshKey]);

  const handleActionSubmit = async () => {
    if (!activeAction) return;
    setSubmitting(true);
    setActionError(null);
    try {
      let url = "";
      let body: Record<string, any> = {};

      if (activeAction.type === "SUPPLIER_REFUND") {
        url = `/api/finance/cancellations/${activeAction.cancellation.id}/refunds`;
        body = {
          amount: Number(amount),
          method:
            (activeAction.cancellation.refundMethod || activeAction.cancellation.supplierRefundMethod) === "SUPPLIER_CREDIT"
              ? "SUPPLIER_CREDIT"
              : "CASH_BANK",
          referenceNumber,
        };
      } else if (activeAction.type === "APPLY_CREDIT") {
        url = `/api/finance/cancellations/credits/${activeAction.receiptId}/apply`;
        body = {
          targetPayableId: targetPayableId.trim(),
          amount: Number(amount),
        };
      } else if (activeAction.type === "CUSTOMER_REFUND") {
        url = `/api/finance/cancellations/${activeAction.cancellation.id}/customer-refunds`;
        body = {
          amount: Number(amount),
          paymentMethod: "BANK_TRANSFER",
          referenceNumber,
        };
      }

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Action failed");

      setActiveAction(null);
      setAmount("");
      setTargetPayableId("");
      setReferenceNumber("");
      invalidateApiCache(["/api/operations", "/api/finance", "/api/payments", "/api/bookings", "/api/dashboard"]);
      await loadCancellations();
      onUpdated?.();
    } catch (err: any) {
      setActionError(err?.message || "Action failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">
          Cancellations &amp; Settlements ({cancellations.length})
        </h3>
        <Button variant="ghost" size="sm" onClick={loadCancellations} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </div>

      {cancellations.length === 0 && !loading ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-500">
          No service cancellations yet. Use <span className="font-medium text-slate-700">Cancel Booking</span> on any hotel confirmation or vehicle dispatch card to record a cancellation and track settlements.
        </div>
      ) : (
      <div className="space-y-3">
        {cancellations.map((c: any) => {
          const creditReceipt = c.refundReceipts?.find((r: any) => {
            if (r.method !== "SUPPLIER_CREDIT") return false;
            const applied = (r.creditApplications || []).reduce(
              (sum: number, a: any) => sum + Number(a.amount || 0),
              0
            );
            return Number(r.amount || 0) - applied > 0;
          });
          const expectedSup = Number(c.expectedRefund ?? c.supplierRefundExpected ?? 0);
          const receivedSup = (c.refundReceipts || []).reduce(
            (sum: number, r: any) => sum + Number(r.amount || 0),
            0
          );
          const supMethod = c.refundMethod || c.supplierRefundMethod;
          const supStatus = c.refundStatus || c.supplierRefundStatus;
          const custApproved = Number(c.customerRefundApproved ?? c.customerRefundPlanned ?? 0);
          const custPaid = (c.customerPayments || []).reduce(
            (sum: number, p: any) => sum + Number(p.refundedAmount || 0),
            0
          );
          return (
            <div
              key={c.id}
              className="rounded-lg border border-red-100 bg-red-50/40 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-red-100 px-2 py-0.5 font-semibold text-red-700">
                    {c.serviceType} CANCELLED
                  </span>
                  <span className="font-medium text-slate-800">{c.reason || c.cancellationReason}</span>
                </div>
                <span className="text-slate-500">
                  {new Date(c.cancelledAt).toLocaleDateString()}
                </span>
              </div>

              {canViewFinance && (
                <div className="mt-2 grid grid-cols-1 gap-2 text-slate-700 sm:grid-cols-3">
                  <div>
                    <span className="text-slate-500">Supplier Refund:</span>{" "}
                    ₹{receivedSup.toLocaleString("en-IN")} / ₹{expectedSup.toLocaleString("en-IN")} ({supStatus})
                  </div>
                  <div>
                    <span className="text-slate-500">Penalty Retained:</span>{" "}
                    ₹{Number(c.cancellationPenalty || 0).toLocaleString("en-IN")}
                  </div>
                  <div>
                    <span className="text-slate-500">Customer Refund:</span>{" "}
                    ₹{custPaid.toLocaleString("en-IN")} / ₹{custApproved.toLocaleString("en-IN")} ({c.customerRefundStatus})
                  </div>
                </div>
              )}

              <div className="mt-2 flex flex-wrap gap-2">
                {canDisburse && supMethod !== "NO_REFUND" && supStatus !== "RECEIVED" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      setActionError(null);
                      setActiveAction({ type: "SUPPLIER_REFUND", cancellation: c });
                    }}
                  >
                    <Wallet className="mr-1 h-3 w-3" />
                    Record Supplier Refund
                  </Button>
                )}
                {canDisburse && creditReceipt && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      setActionError(null);
                      setActiveAction({
                        type: "APPLY_CREDIT",
                        cancellation: c,
                        receiptId: creditReceipt.id,
                      });
                    }}
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Apply Supplier Credit
                  </Button>
                )}
                {canRefundCustomer && custApproved > custPaid && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      setActionError(null);
                      setActiveAction({ type: "CUSTOMER_REFUND", cancellation: c });
                    }}
                  >
                    <CreditCard className="mr-1 h-3 w-3" />
                    Record Customer Refund
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      <Dialog open={!!activeAction} onOpenChange={(o) => !o && setActiveAction(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {activeAction?.type === "SUPPLIER_REFUND" && "Record Supplier Refund Receipt"}
              {activeAction?.type === "APPLY_CREDIT" && "Apply Supplier Credit"}
              {activeAction?.type === "CUSTOMER_REFUND" && "Record Customer Refund"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-sm">
            {actionError && (
              <div className="rounded bg-red-50 p-2 text-xs text-red-700">{actionError}</div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Amount *</label>
              <Input
                type="number"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Enter amount"
              />
            </div>
            {activeAction?.type === "APPLY_CREDIT" ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Target Supplier Payable ID *
                </label>
                <Input
                  value={targetPayableId}
                  onChange={(e) => setTargetPayableId(e.target.value)}
                  placeholder="Enter target payable ID"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Reference Number
                </label>
                <Input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="UTR / Bank ref / Credit note #"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveAction(null)}>
              Cancel
            </Button>
            <Button disabled={!amount || submitting} onClick={handleActionSubmit}>
              {submitting ? "Saving..." : "Submit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function BookingCancellationSettlementSection({
  cancellation,
  payablePaidAmount = 0,
  onUpdated,
}: {
  cancellation: any;
  payablePaidAmount?: number;
  onUpdated: () => void;
}) {
  const { isAgencyOwner, hasStaffPermission } = useAuth();
  const canViewFinance = isAgencyOwner || hasStaffPermission("FINANCE", "view");
  const canDisburse = isAgencyOwner || hasStaffPermission("FINANCE", "supplierDisbursements");
  const canRefundCustomer = isAgencyOwner || hasStaffPermission("PAYMENTS", "refund");

  const [expanded, setExpanded] = useState(false);
  const [activeAction, setActiveAction] = useState<{
    type: "SUPPLIER_REFUND" | "APPLY_CREDIT" | "CUSTOMER_REFUND";
    receiptId?: string;
  } | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"CASH_BANK" | "SUPPLIER_CREDIT">("CASH_BANK");
  const [targetPayableId, setTargetPayableId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (!cancellation) return null;

  const expectedSup = Number(cancellation.expectedRefund ?? 0);
  const receivedSup = (cancellation.refundReceipts || []).reduce(
    (sum: number, r: any) => sum + Number(r.amount || 0),
    0
  );
  const remainingSupPaise = Math.max(
    0,
    Math.round(expectedSup * 100) - Math.round(receivedSup * 100)
  );
  const remainingSup = remainingSupPaise / 100;

  let supplierRefundValidationError: string | null = null;
  if (activeAction?.type === "SUPPLIER_REFUND") {
    if (remainingSupPaise <= 0) {
      supplierRefundValidationError = "No remaining expected supplier refund is left to record.";
    } else if (amount.trim()) {
      const num = Number(amount.trim());
      if (!Number.isFinite(num)) {
        supplierRefundValidationError = "Enter a valid refund amount.";
      } else {
        const paise = Math.round(num * 100);
        if (Math.abs(num * 100 - paise) > 1e-6) {
          supplierRefundValidationError = "Amount cannot have more than 2 decimal places.";
        } else if (paise < 1) {
          supplierRefundValidationError = "Refund amount must be at least ₹0.01.";
        } else if (paise > remainingSupPaise) {
          supplierRefundValidationError = `Amount cannot exceed remaining expected refund (₹${remainingSup.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}).`;
        }
      }
    }
  }
  const supStatus = cancellation.refundStatus || "NO_REFUND";
  const supMethod = cancellation.refundMethod || "NO_REFUND";
  const origPayable = Number(cancellation.originalAmount ?? 0);
  const penalty = Number(cancellation.cancellationPenalty ?? 0);
  const custApproved = Number(cancellation.customerRefundApproved ?? 0);
  const custPaid = (cancellation.customerPayments || []).reduce(
    (sum: number, p: any) => sum + Number(p.refundedAmount || 0),
    0
  );

  const creditReceipts = (cancellation.refundReceipts || []).filter(
    (r: any) => r.method === "SUPPLIER_CREDIT"
  );
  const totalCredit = creditReceipts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
  const totalCreditApplied = creditReceipts.reduce(
    (s: number, r: any) =>
      s + (r.creditApplications || []).reduce((a: number, app: any) => a + Number(app.amount || 0), 0),
    0
  );
  const eligibleCreditReceipt = creditReceipts.find((r: any) => {
    const applied = (r.creditApplications || []).reduce(
      (a: number, app: any) => a + Number(app.amount || 0),
      0
    );
    return Number(r.amount || 0) - applied > 0;
  });

  const handleSubmit = async () => {
    if (!activeAction || submitting) return;
    if (activeAction.type === "SUPPLIER_REFUND" && (supplierRefundValidationError || !amount.trim())) {
      setActionError(supplierRefundValidationError || "Refund amount must be at least ₹0.01.");
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      let url = "";
      let body: Record<string, any> = {};
      if (activeAction.type === "SUPPLIER_REFUND") {
        url = `/api/finance/cancellations/${cancellation.id}/refunds`;
        body = {
          amount: Number(amount),
          method,
          referenceNumber: referenceNumber.trim(),
          notes: notes.trim() || undefined,
        };
      } else if (activeAction.type === "APPLY_CREDIT") {
        url = `/api/finance/cancellations/credits/${activeAction.receiptId}/apply`;
        body = {
          targetPayableId: targetPayableId.trim(),
          amount: Number(amount),
          notes: notes.trim() || undefined,
        };
      } else {
        url = `/api/finance/cancellations/${cancellation.id}/customer-refunds`;
        body = {
          amount: Number(amount),
          paymentMethod: "BANK_TRANSFER",
          referenceNumber: referenceNumber.trim() || undefined,
          notes: notes.trim() || undefined,
        };
      }

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error?.message || json?.error || "Action failed");
      }

      invalidateApiCache(["/api/operations", "/api/finance", "/api/payments", "/api/bookings", "/api/dashboard"]);
      setActiveAction(null);
      setAmount("");
      setTargetPayableId("");
      setReferenceNumber("");
      setNotes("");
      onUpdated();
    } catch (err: any) {
      setActionError(err?.message || "Action failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-rose-200/80 bg-rose-50/30 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex items-center gap-2 font-semibold text-slate-800 hover:text-slate-950 cursor-pointer"
        >
          <span>{expanded ? "▾" : "▸"} Cancellation &amp; Supplier Settlement</span>
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700 border border-rose-200">
            {supStatus}
          </span>
          {cancellation.reinstatedAt && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
              Historical (Reinstated)
            </span>
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canDisburse && supMethod !== "NO_REFUND" && supStatus !== "RECEIVED" && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 bg-white text-xs"
              onClick={() => {
                setActionError(null);
                setMethod(supMethod === "SUPPLIER_CREDIT" ? "SUPPLIER_CREDIT" : "CASH_BANK");
                setExpanded(true);
                setActiveAction({ type: "SUPPLIER_REFUND" });
              }}
            >
              <Wallet className="mr-1 h-3 w-3" />
              Record Supplier Refund
            </Button>
          )}
          {canDisburse && eligibleCreditReceipt && cancellation.supplierId && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 bg-white text-xs"
              onClick={() => {
                setActionError(null);
                setExpanded(true);
                setActiveAction({ type: "APPLY_CREDIT", receiptId: eligibleCreditReceipt.id });
              }}
            >
              <CheckCircle2 className="mr-1 h-3 w-3" />
              Apply Supplier Credit
            </Button>
          )}
          {canRefundCustomer && custApproved > custPaid && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 bg-white text-xs"
              onClick={() => {
                setActionError(null);
                setExpanded(true);
                setActiveAction({ type: "CUSTOMER_REFUND" });
              }}
            >
              <CreditCard className="mr-1 h-3 w-3" />
              Record Customer Refund
            </Button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2.5 border-t border-rose-200/70 pt-2.5 text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-slate-500">Reason:</span>{" "}
              <span className="font-medium text-slate-900">{cancellation.reason}</span>
              {cancellation.cancellationRef && (
                <span className="ml-2 text-slate-500">(Ref: {cancellation.cancellationRef})</span>
              )}
            </div>
            <span className="text-slate-500">
              Cancelled: {new Date(cancellation.cancelledAt).toLocaleDateString()}
            </span>
          </div>

          {canViewFinance && (
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-white p-2.5 border border-slate-200/80 sm:grid-cols-3 md:grid-cols-6">
              <div>
                <div className="text-[10px] text-slate-500">Original Payable</div>
                <div className="font-semibold">₹{origPayable.toLocaleString("en-IN")}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Original Paid</div>
                <div className="font-semibold">₹{payablePaidAmount.toLocaleString("en-IN")}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Expected Refund</div>
                <div className="font-semibold">₹{expectedSup.toLocaleString("en-IN")}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Penalty</div>
                <div className="font-semibold">₹{penalty.toLocaleString("en-IN")}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Actual Received</div>
                <div className="font-semibold text-emerald-700">₹{receivedSup.toLocaleString("en-IN")}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Remaining Expected</div>
                <div className="font-semibold text-amber-700">₹{remainingSup.toLocaleString("en-IN")}</div>
              </div>
              {totalCredit > 0 && (
                <div className="col-span-2 sm:col-span-3 md:col-span-6 border-t border-slate-100 pt-1.5 text-[11px]">
                  <span className="text-slate-500">Supplier Credit:</span>{" "}
                  <span className="font-semibold">₹{totalCredit.toLocaleString("en-IN")}</span> received •{" "}
                  <span className="font-semibold">₹{totalCreditApplied.toLocaleString("en-IN")}</span> applied
                </div>
              )}
            </div>
          )}

          {canViewFinance && (cancellation.refundReceipts?.length || 0) > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Supplier Refund Receipts ({cancellation.refundReceipts.length})
              </div>
              <div className="space-y-1">
                {cancellation.refundReceipts.map((r: any) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 border border-slate-200/70"
                  >
                    <span>
                      <span className="font-semibold">₹{Number(r.amount).toLocaleString("en-IN")}</span> ({r.method}) • Ref:{" "}
                      <span className="font-mono">{r.referenceNumber}</span>
                    </span>
                    <span className="text-slate-500">
                      {new Date(r.receivedAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Dialog open={!!activeAction} onOpenChange={(o) => !o && !submitting && setActiveAction(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {activeAction?.type === "SUPPLIER_REFUND" && "Record Supplier Refund"}
              {activeAction?.type === "APPLY_CREDIT" && "Apply Supplier Credit"}
              {activeAction?.type === "CUSTOMER_REFUND" && "Record Customer Refund"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-sm">
            {actionError && (
              <div className="rounded bg-red-50 p-2 text-xs text-red-700">{actionError}</div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Amount (₹) *</label>
              <Input
                type="number"
                min={activeAction?.type === "SUPPLIER_REFUND" ? "0.01" : "0"}
                max={
                  activeAction?.type === "SUPPLIER_REFUND" && remainingSup > 0
                    ? remainingSup.toFixed(2)
                    : undefined
                }
                step="0.01"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (actionError) setActionError(null);
                }}
                placeholder="Enter amount"
              />
              {activeAction?.type === "SUPPLIER_REFUND" && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Min: ₹0.01 • Remaining max: ₹
                  {remainingSup.toLocaleString("en-IN", {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}
                </p>
              )}
              {supplierRefundValidationError && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {supplierRefundValidationError}
                </p>
              )}
            </div>
            {activeAction?.type === "SUPPLIER_REFUND" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Method *</label>
                <Select value={method} onValueChange={(v) => setMethod(v as any)}>
                  <SelectTrigger className="w-full bg-white text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH_BANK">Cash / Bank Refund</SelectItem>
                    <SelectItem value="SUPPLIER_CREDIT">Supplier Credit</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {activeAction?.type === "APPLY_CREDIT" ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Target Supplier Payable ID *
                </label>
                <Input
                  value={targetPayableId}
                  onChange={(e) => setTargetPayableId(e.target.value)}
                  placeholder="Enter target payable ID"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Reference Number {activeAction?.type === "SUPPLIER_REFUND" ? "*" : ""}
                </label>
                <Input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="UTR / Bank ref / Credit note #"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Notes (Optional)</label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Settlement remarks"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveAction(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              disabled={
                !amount ||
                Number(amount) <= 0 ||
                (activeAction?.type === "SUPPLIER_REFUND" &&
                  (!!supplierRefundValidationError ||
                    remainingSupPaise <= 0 ||
                    !referenceNumber.trim())) ||
                (activeAction?.type === "APPLY_CREDIT" && !targetPayableId.trim()) ||
                submitting
              }
              onClick={handleSubmit}
            >
              {submitting ? "Saving..." : "Submit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
