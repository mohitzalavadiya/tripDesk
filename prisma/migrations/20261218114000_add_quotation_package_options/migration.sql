-- CreateEnum
CREATE TYPE "PackageOptionType" AS ENUM ('DELUXE', 'PREMIUM', 'LUXURY');

-- AlterTable
ALTER TABLE "quotation_items" ADD COLUMN     "packageOptionId" TEXT;

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "packageOptionId" TEXT;

-- CreateTable
CREATE TABLE "quotation_package_options" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "packageType" "PackageOptionType" NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "markupAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxableAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "cgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "igstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "finalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "isAccepted" BOOLEAN NOT NULL DEFAULT false,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quotation_package_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quotation_package_options_agencyId_idx" ON "quotation_package_options"("agencyId");

-- CreateIndex
CREATE INDEX "quotation_package_options_quotationId_idx" ON "quotation_package_options"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_package_options_quotationId_packageType_key" ON "quotation_package_options"("quotationId", "packageType");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_package_options_id_quotationId_agencyId_key" ON "quotation_package_options"("id", "quotationId", "agencyId");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_id_agencyId_key" ON "quotations"("id", "agencyId");

-- CreateIndex
CREATE INDEX "quotation_items_packageOptionId_idx" ON "quotation_items"("packageOptionId");

-- CreateIndex
CREATE INDEX "bookings_packageOptionId_idx" ON "bookings"("packageOptionId");

-- AddForeignKey
ALTER TABLE "quotation_package_options" ADD CONSTRAINT "quotation_package_options_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_package_options" ADD CONSTRAINT "quotation_package_options_quotationId_agencyId_fkey" FOREIGN KEY ("quotationId", "agencyId") REFERENCES "quotations"("id", "agencyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_packageOptionId_fkey" FOREIGN KEY ("packageOptionId") REFERENCES "quotation_package_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_packageOptionId_quotationId_agencyId_fkey" FOREIGN KEY ("packageOptionId", "quotationId", "agencyId") REFERENCES "quotation_package_options"("id", "quotationId", "agencyId") ON DELETE RESTRICT ON UPDATE CASCADE;
