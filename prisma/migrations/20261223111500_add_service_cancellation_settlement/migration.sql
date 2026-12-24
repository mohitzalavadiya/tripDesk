-- CreateEnum
CREATE TYPE "CancellationServiceType" AS ENUM ('HOTEL', 'VEHICLE');

-- CreateEnum
CREATE TYPE "ServiceCancellationRefundMethod" AS ENUM ('CASH_BANK', 'SUPPLIER_CREDIT', 'NO_REFUND');

-- CreateEnum
CREATE TYPE "SupplierRefundReceiptMethod" AS ENUM ('CASH_BANK', 'SUPPLIER_CREDIT');

-- CreateEnum
CREATE TYPE "SupplierRefundStatus" AS ENUM ('PENDING', 'PARTIAL', 'RECEIVED', 'REJECTED', 'NO_REFUND');

-- CreateEnum
CREATE TYPE "CustomerRefundStatus" AS ENUM ('NONE', 'PENDING', 'PARTIAL', 'COMPLETED');

-- CreateEnum
CREATE TYPE "SupplierPayableAdjustmentType" AS ENUM ('WAIVER');

-- AlterEnum
BEGIN;
CREATE TYPE "RateInventoryType_new" AS ENUM ('HOTEL');
ALTER TABLE "public"."rate_sheets" ALTER COLUMN "inventoryType" DROP DEFAULT;
ALTER TABLE "rate_sheets" ALTER COLUMN "inventoryType" TYPE "RateInventoryType_new" USING ("inventoryType"::text::"RateInventoryType_new");
ALTER TYPE "RateInventoryType" RENAME TO "RateInventoryType_old";
ALTER TYPE "RateInventoryType_new" RENAME TO "RateInventoryType";
DROP TYPE "public"."RateInventoryType_old";
ALTER TABLE "rate_sheets" ALTER COLUMN "inventoryType" SET DEFAULT 'HOTEL';
COMMIT;

-- DropForeignKey
ALTER TABLE "supplier_payables" DROP CONSTRAINT "supplier_payables_supplierId_fkey";

-- DropForeignKey
ALTER TABLE "supplier_payments" DROP CONSTRAINT "supplier_payments_supplierId_fkey";

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "serviceCancellationId" TEXT;

-- AlterTable
ALTER TABLE "platform_billing_settings" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_chat_conversations" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "user_notifications" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "service_cancellations" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "tripOperationId" TEXT NOT NULL,
    "serviceType" "CancellationServiceType" NOT NULL,
    "hotelConfirmationId" TEXT,
    "vehicleDispatchId" TEXT,
    "supplierPayableId" TEXT,
    "supplierId" TEXT,
    "originalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "cancellationPenalty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "expectedRefund" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "refundMethod" "ServiceCancellationRefundMethod" NOT NULL DEFAULT 'NO_REFUND',
    "refundStatus" "SupplierRefundStatus" NOT NULL DEFAULT 'NO_REFUND',
    "customerCancellationCharge" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "customerRefundApproved" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "customerRefundStatus" "CustomerRefundStatus" NOT NULL DEFAULT 'NONE',
    "reason" TEXT NOT NULL,
    "cancellationRef" TEXT,
    "cancelledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_refund_receipts" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "serviceCancellationId" TEXT NOT NULL,
    "supplierId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "SupplierRefundReceiptMethod" NOT NULL,
    "referenceNumber" TEXT NOT NULL,
    "overRefundReason" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_refund_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_credit_applications" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "supplierRefundReceiptId" TEXT NOT NULL,
    "targetPayableId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdBy" TEXT,

    CONSTRAINT "supplier_credit_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payable_adjustments" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "supplierPayableId" TEXT NOT NULL,
    "serviceCancellationId" TEXT,
    "adjustmentType" "SupplierPayableAdjustmentType" NOT NULL DEFAULT 'WAIVER',
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "adjustedBy" TEXT,
    "adjustedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_payable_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_cancellations_agencyId_tripOperationId_idx" ON "service_cancellations"("agencyId", "tripOperationId");

-- CreateIndex
CREATE UNIQUE INDEX "service_cancellations_agencyId_hotelConfirmationId_key" ON "service_cancellations"("agencyId", "hotelConfirmationId");

-- CreateIndex
CREATE UNIQUE INDEX "service_cancellations_agencyId_vehicleDispatchId_key" ON "service_cancellations"("agencyId", "vehicleDispatchId");

-- CreateIndex
CREATE INDEX "supplier_refund_receipts_agencyId_serviceCancellationId_idx" ON "supplier_refund_receipts"("agencyId", "serviceCancellationId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_refund_receipts_agencyId_referenceNumber_key" ON "supplier_refund_receipts"("agencyId", "referenceNumber");

-- CreateIndex
CREATE INDEX "supplier_credit_applications_agencyId_supplierRefundReceipt_idx" ON "supplier_credit_applications"("agencyId", "supplierRefundReceiptId");

-- CreateIndex
CREATE INDEX "supplier_credit_applications_agencyId_targetPayableId_idx" ON "supplier_credit_applications"("agencyId", "targetPayableId");

-- CreateIndex
CREATE INDEX "supplier_payable_adjustments_agencyId_supplierPayableId_idx" ON "supplier_payable_adjustments"("agencyId", "supplierPayableId");

-- CreateIndex
CREATE INDEX "payments_agencyId_serviceCancellationId_idx" ON "payments"("agencyId", "serviceCancellationId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_serviceCancellationId_fkey" FOREIGN KEY ("serviceCancellationId") REFERENCES "service_cancellations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payables" ADD CONSTRAINT "supplier_payables_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_refund_receipts" ADD CONSTRAINT "supplier_refund_receipts_serviceCancellationId_fkey" FOREIGN KEY ("serviceCancellationId") REFERENCES "service_cancellations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_supplierRefundReceiptId_fkey" FOREIGN KEY ("supplierRefundReceiptId") REFERENCES "supplier_refund_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payable_adjustments" ADD CONSTRAINT "supplier_payable_adjustments_serviceCancellationId_fkey" FOREIGN KEY ("serviceCancellationId") REFERENCES "service_cancellations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

