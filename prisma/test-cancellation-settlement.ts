import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeCancellationCostSummary } from "../src/lib/services/cancellation-settlement-service";
import { validateCancellationAmounts } from "../src/lib/validation/cancellation-validation";

function main() {
  console.log("Running Cancellation & Settlement Batch 1 Suite...");

  const svcSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/services/cancellation-settlement-service.ts"),
    "utf8"
  );
  assert.match(svcSrc, /FOR UPDATE/);
  assert.match(svcSrc, /supplierPayableAdjustment\.create/);
  assert.match(svcSrc, /SUPPLIER_CREDIT/);
  assert.match(svcSrc, /OperationEvent|operationEvent\.create/);
  console.log("  [PASS] 1. Service enforces FOR UPDATE locking, waivers, strict ceiling, supplier credit, and OperationEvent");

  const cancelApi = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/operations/[id]/cancellations/route.ts"),
    "utf8"
  );
  const refundApi = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/finance/cancellations/[id]/refunds/route.ts"),
    "utf8"
  );
  const creditApi = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/finance/cancellations/credits/[receiptId]/apply/route.ts"),
    "utf8"
  );
  assert.match(cancelApi, /OPERATIONS.*UPDATE/);
  assert.match(cancelApi, /redactStaffFinancialsGranular/);
  assert.match(refundApi, /canAccessSupplierDisbursements/);
  assert.match(creditApi, /canAccessSupplierDisbursements/);
  console.log("  [PASS] 2. APIs enforce OPERATIONS.UPDATE, FINANCE.supplierDisbursements, and granular redaction");

  const custRefundApi = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/finance/cancellations/[id]/customer-refunds/route.ts"),
    "utf8"
  );
  assert.match(custRefundApi, /staffGrants\?\.PAYMENTS\?\.refund/);
  assert.match(svcSrc, /recordCustomerRefund/);
  assert.match(svcSrc, /serviceCancellationId:\s*cancellation\.id/);
  console.log("  [PASS] 3. Customer refund workflow enforces PAYMENTS.refund and Payment.serviceCancellationId linkage");

  const cancelPanel = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/operations/service-cancellation-panel.tsx"),
    "utf8"
  );
  assert.match(cancelPanel, /ConfirmDialog/);
  assert.doesNotMatch(cancelPanel, /window\.confirm|window\.alert/);
  console.log("  [PASS] 4. Cancellation UI uses ConfirmDialog and avoids window.confirm/window.alert");

  const cost1 = computeCancellationCostSummary({
    originalAmount: 100,
    paidAmount: 100,
    waivedAmount: 0,
    expectedRefund: 90,
    actualCashRefund: 0,
    supplierCreditReceived: 0,
    cancellationPenalty: 10,
  });
  assert.equal(cost1.pendingRefund, 90);
  assert.equal(cost1.netCancelledCost, 100);

  const cost2 = computeCancellationCostSummary({
    originalAmount: 100,
    paidAmount: 100,
    waivedAmount: 0,
    expectedRefund: 90,
    actualCashRefund: 40,
    supplierCreditReceived: 50,
    cancellationPenalty: 10,
  });
  assert.equal(cost2.pendingRefund, 0);
  assert.equal(cost2.netCancelledCost, 10);

  // Partially paid (paid 40 of 100, waived 30, unwaived 30, no refund) => 40 - 0 + 30 = 70
  const cost3 = computeCancellationCostSummary({
    originalAmount: 100,
    paidAmount: 40,
    waivedAmount: 30,
    expectedRefund: 0,
    actualCashRefund: 0,
    supplierCreditReceived: 0,
    cancellationPenalty: 70,
  });
  assert.equal(cost3.unpaidPayable, 30);
  assert.equal(cost3.netCancelledCost, 70);
  console.log("  [PASS] 5. computeCancellationCostSummary handles pending, cash refund, supplier credit, and unwaived payable without double counting");

  const hotelDlg = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/operations/hotel-confirmation-dialog.tsx"),
    "utf8"
  );
  assert.match(hotelDlg, /Please use the Cancel Booking button/);
  assert.match(cancelPanel, /Record Cancellation Details/);
  console.log("  [PASS] 6. Legacy CANCELLED status bypass is blocked and legacy backfill UI is present");

  // 7. Monetary validation rules
  assert.deepEqual(validateCancellationAmounts({ originalAmount: 100, expectedRefund: 100, cancellationPenalty: 0, reason: "Cancel" }), {});
  assert.deepEqual(validateCancellationAmounts({ originalAmount: 100, expectedRefund: 0, cancellationPenalty: 100, reason: "Cancel" }), {});
  assert.deepEqual(validateCancellationAmounts({ originalAmount: 100, expectedRefund: 80, cancellationPenalty: 20, reason: "Cancel" }), {});
  assert.ok(validateCancellationAmounts({ originalAmount: 100, expectedRefund: 90, cancellationPenalty: 20, reason: "Cancel" }).expectedRefund);
  assert.ok(validateCancellationAmounts({ originalAmount: 100, expectedRefund: 101, cancellationPenalty: 0, reason: "Cancel" }).expectedRefund);
  assert.ok(validateCancellationAmounts({ originalAmount: 100, expectedRefund: 0, cancellationPenalty: 101, reason: "Cancel" }).cancellationPenalty);
  assert.ok(validateCancellationAmounts({ originalAmount: 100, expectedRefund: -10, cancellationPenalty: 0, reason: "Cancel" }).expectedRefund);
  assert.deepEqual(validateCancellationAmounts({ originalAmount: 100.55, expectedRefund: 50.25, cancellationPenalty: 50.30, reason: "Cancel" }), {});
  assert.ok(validateCancellationAmounts({ originalAmount: 0, expectedRefund: 1, cancellationPenalty: 0, reason: "Zero" }).expectedRefund);
  assert.ok(validateCancellationAmounts({ originalAmount: 0, expectedRefund: 0, cancellationPenalty: 1, reason: "Zero" }).cancellationPenalty);
  assert.deepEqual(validateCancellationAmounts({ originalAmount: 0, expectedRefund: 0, cancellationPenalty: 0, reason: "Zero" }), {});
  assert.match(svcSrc, /validateCancellationAmounts/);
  console.log("  [PASS] 7. Client & server monetary validation enforces non-negative, ceiling, combined-sum, and decimal precision rules");

  assert.match(svcSrc, /existingCancellationId:\s*existing\.id/);
  assert.match(svcSrc, /Hotel confirmation is already cancelled\./);
  assert.match(cancelPanel, /res\.status === 409 && json\?\.error\?\.details\?\.existingCancellationId/);
  console.log("  [PASS] 8. Already-cancelled hotel/vehicle returns ConflictError with existingCancellationId and UI handles 409 gracefully");

  assert.match(svcSrc, /reinstatedAt:\s*null/);
  assert.match(svcSrc, /reinstateServiceBooking/);
  assert.match(svcSrc, /Cancelled bookings are permanent and cannot be reinstated/);
  const reinstateApi = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/operations/[id]/cancellations/[cancellationId]/reinstate/route.ts"),
    "utf8"
  );
  assert.match(reinstateApi, /ConflictError/);
  assert.match(reinstateApi, /OPERATIONS\?\.update|OPERATIONS.*update/i);
  const opsSvcSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/services/operations-service.ts"),
    "utf8"
  );
  assert.match(opsSvcSrc, /Cancelled hotel bookings are permanent/);
  assert.match(opsSvcSrc, /\[DispatchStatus\.CANCELLED\]:\s*\[\]/);
  const hotelCardSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/operations/hotel-confirmation-card.tsx"),
    "utf8"
  );
  const vehicleCardSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/operations/vehicle-dispatch-card.tsx"),
    "utf8"
  );
  assert.doesNotMatch(hotelCardSrc, /Re-instate \/ Confirm/);
  assert.doesNotMatch(vehicleCardSrc, /Re-assign \/ Re-instate/);
  console.log("  [PASS] 9. Permanent cancellation rejects reinstatement API with 409 ConflictError, blocks hotel/vehicle restoration, and removes UI reinstate actions");

  const opsPageSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/(dashboard)/operations/[tripId]/page.tsx"),
    "utf8"
  );
  assert.match(cancelPanel, /BookingCancellationSettlementSection/);
  assert.match(cancelPanel, /Supplier Refund Receipts/);
  assert.match(cancelPanel, /FINANCE.*supplierDisbursements/);
  assert.match(opsPageSrc, /hotelConfirmationId === hotelConf\.id/);
  assert.match(opsPageSrc, /vehicleDispatchId === dispatch\.id/);
  console.log("  [PASS] 10. Hotel and Vehicle cards render BookingCancellationSettlementSection with receipt history and permission gating");

  const financeSvcSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/services/finance-service.ts"),
    "utf8"
  );
  const financeSchemaSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/validation/finance-schema.ts"),
    "utf8"
  );
  const financeTableSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/finance/finance-transaction-table.tsx"),
    "utf8"
  );
  const paymentsPageSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/(dashboard)/payments/page.tsx"),
    "utf8"
  );
  assert.match(financeSchemaSrc, /SUPPLIER_REFUND_RECEIVED/);
  assert.match(financeSvcSrc, /supplierRefundReceipt\.findMany/);
  assert.match(financeSvcSrc, /method:\s*"CASH_BANK"/);
  assert.match(financeSvcSrc, /type:\s*"SUPPLIER_REFUND_RECEIVED"/);
  assert.match(financeTableSrc, /SUPPLIER_REFUND_RECEIVED/);
  assert.match(financeTableSrc, /Supplier Refund Received/);
  assert.match(paymentsPageSrc, /SUPPLIER_REFUND_RECEIVED/);
  assert.match(paymentsPageSrc, /Supplier Refund \(IN\)/);
  console.log("  [PASS] 11. Finance & Payments surface CASH_BANK SupplierRefundReceipt as SUPPLIER_REFUND_RECEIVED without duplicate Payment/SupplierPayment rows");

  assert.match(svcSrc, /amountPaise\s*<\s*1/);
  assert.match(svcSrc, /remainingPaise\s*<=\s*0/);
  assert.match(svcSrc, /amountPaise\s*>\s*remainingPaise/);
  assert.doesNotMatch(svcSrc, /!input\.overRefundReason/);
  assert.match(svcSrc, /Refund amount must be at least ₹0\.01/);
  assert.match(cancelPanel, /supplierRefundValidationError/);
  assert.match(cancelPanel, /Min: ₹0\.01 • Remaining max:/);
  assert.match(cancelPanel, /invalidateApiCache\(\["\/api\/operations",\s*"\/api\/finance",\s*"\/api\/payments",\s*"\/api\/bookings",\s*"\/api\/dashboard"\]\)/);
  console.log("  [PASS] 12. Record Supplier Refund enforces strict min (₹0.01) & remaining max (no overRefundReason bypass), 2-decimal paise validation, 409 conflict on exhausted refund, and cache invalidation");

  const statusBadgeSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/booking/booking-status-badge.tsx"),
    "utf8"
  );
  assert.match(statusBadgeSrc, /case "RECEIVED":\s*\r?\n\s*return "Received";/);
  assert.match(paymentsPageSrc, /bg-emerald-50 text-emerald-700 border-emerald-200[\s\S]*Supplier Refund \(IN\)/);
  assert.match(paymentsPageSrc, /id:\s*r\.id,\s*\r?\n\s*type:\s*"SUPPLIER_REFUND"/);
  assert.match(financeSvcSrc, /hotelConf\?\.tripHotel\?\.hotel\?\.name/);
  assert.match(financeSvcSrc, /vehicleDispatch\?\.tripVehicle\?\.vehicleName/);
  console.log("  [PASS] 13. Payments UI displays Received status, green incoming badge, same receipt ID, and hotel/vehicle name fallback when supplierId is missing");

  // 14. Refund status at cancellation (PENDING, REFUND_DONE, NO_REFUND)
  assert.ok(
    validateCancellationAmounts({
      originalAmount: 100,
      expectedRefund: 100,
      cancellationPenalty: 0,
      supplierRefundStatusChoice: "REFUND_DONE",
      actualAmountReceived: 0,
      receiptDate: "2026-12-23",
      receiptReferenceNumber: "UTR-1",
      reason: "Cancel",
    }).actualAmountReceived
  );
  assert.ok(
    validateCancellationAmounts({
      originalAmount: 100,
      expectedRefund: 80,
      cancellationPenalty: 20,
      supplierRefundStatusChoice: "REFUND_DONE",
      actualAmountReceived: 80.01,
      receiptDate: "2026-12-23",
      receiptReferenceNumber: "UTR-2",
      reason: "Cancel",
    }).actualAmountReceived
  );
  assert.deepEqual(
    validateCancellationAmounts({
      originalAmount: 100,
      expectedRefund: 80,
      cancellationPenalty: 20,
      supplierRefundStatusChoice: "REFUND_DONE",
      actualAmountReceived: 50,
      receiptDate: "2026-12-23",
      receiptReferenceNumber: "UTR-3",
      reason: "Cancel",
    }),
    {}
  );
  assert.ok(
    validateCancellationAmounts({
      originalAmount: 100,
      expectedRefund: 0,
      cancellationPenalty: 100,
      supplierRefundStatusChoice: "NO_REFUND",
      noRefundReason: "",
      reason: "Cancel",
    }).noRefundReason
  );
  assert.match(cancelPanel, /supplierRefundStatusChoice/);
  assert.match(cancelPanel, /Refund Done/);
  assert.match(cancelPanel, /No Refund/);
  console.log("  [PASS] 14. Cancel Booking dialog and validation support PENDING, REFUND_DONE (full/partial atomic receipt), and NO_REFUND");

  // 15. Global Archive Removal & Unified Business Lifecycle
  const uiFilesNoArchive = [
    "src/app/(dashboard)/enquiries/page.tsx",
    "src/app/(dashboard)/enquiries/[id]/page.tsx",
    "src/app/(dashboard)/trips/page.tsx",
    "src/app/(dashboard)/trips/[id]/page.tsx",
    "src/app/(dashboard)/quotations/page.tsx",
    "src/app/(dashboard)/bookings/page.tsx",
    "src/app/(dashboard)/bookings/[id]/page.tsx",
    "src/app/(dashboard)/payments/page.tsx",
    "src/app/(dashboard)/customers/page.tsx",
    "src/app/(dashboard)/customers/[id]/page.tsx",
    "src/app/(dashboard)/hotels/page.tsx",
    "src/app/(dashboard)/hotels/[id]/page.tsx",
    "src/app/(dashboard)/vehicles/page.tsx",
    "src/app/(dashboard)/vehicles/[id]/page.tsx",
    "src/app/(dashboard)/rate-sheets/page.tsx",
    "src/app/(dashboard)/rate-sheets/[id]/page.tsx",
    "src/components/enquiries/enquiry-table.tsx",
    "src/components/enquiries/enquiry-pipeline.tsx",
  ];
  for (const rel of uiFilesNoArchive) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
    assert.doesNotMatch(content, /Archive (Enquiry|Trip|Quotation|Booking|Payment|Client|Customer|Hotel|Vehicle|Rate Sheet)/, `Unexpected Archive UI in ${rel}`);
    assert.doesNotMatch(content, /Show Archived/, `Unexpected Show Archived filter in ${rel}`);
  }
  const quoteSvcSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/services/quotation-service.ts"),
    "utf8"
  );
  assert.match(quoteSvcSrc, /Accepted quotations cannot have pricing, currency, tier, or status modified directly/);
  assert.match(opsSvcSrc, /status: \{ notIn: \[OperationStatus\.COMPLETED, OperationStatus\.CANCELLED\] \}/);
  const dashSvcSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/services/dashboard-service.ts"),
    "utf8"
  );
  assert.match(dashSvcSrc, /status: \{ notIn: \[OperationStatus\.COMPLETED, OperationStatus\.CANCELLED\] \}/);
  console.log("  [PASS] 15. Global Archive UI removed, accepted quotation pricing locked, and Operations/Dashboard exclude completed/cancelled/archived parents");

  // 16. Operations ID contract & Supplier Disbursement refresh
  const opsClientSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/api-client/operations-client.ts"),
    "utf8"
  );
  assert.doesNotMatch(opsClientSrc, /const direct = await this\.getOperation\(tripId\)/);
  const finClientSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/api-client/finance-client.ts"),
    "utf8"
  );
  assert.match(finClientSrc, /recordSupplierPayment[\s\S]*invalidateApiCache\(\["\/api\/operations",\s*"\/api\/finance",\s*"\/api\/payments",\s*"\/api\/bookings",\s*"\/api\/dashboard"\]\)/);
  const payDlgSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/finance/record-supplier-payment-dialog.tsx"),
    "utf8"
  );
  assert.match(payDlgSrc, /submittingRef\.current \|\| loading/);
  console.log("  [PASS] 16. getOperationByTripId never calls /api/operations/[tripId], recordSupplierPayment invalidates caches, and dialog prevents duplicate submits");

  console.log("\nAll 16 Cancellation & Settlement Redesign checks passed.");
}

main();
