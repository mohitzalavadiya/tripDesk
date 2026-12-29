-- AlterTable
ALTER TABLE "agencies" ADD COLUMN "bankName" TEXT,
ADD COLUMN "accountHolderName" TEXT,
ADD COLUMN "accountNumber" TEXT,
ADD COLUMN "ifscCode" TEXT,
ADD COLUMN "bankBranch" TEXT,
ADD COLUMN "defaultInvoiceTerms" TEXT;
