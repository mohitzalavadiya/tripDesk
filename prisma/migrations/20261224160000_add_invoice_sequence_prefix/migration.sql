-- AlterTable: Add agency-level base invoice prefix
ALTER TABLE "agencies" ADD COLUMN "invoicePrefix" TEXT;

-- AlterTable: Add financialYear to invoice_sequences
ALTER TABLE "invoice_sequences" ADD COLUMN "financialYear" TEXT;

-- Backfill existing sequence rows using Asia/Kolkata calendar date of updatedAt
-- Indian FY: 1 April -> 31 March (e.g., 2026-04-01..2027-03-31 => '26-27')
UPDATE "invoice_sequences"
SET "financialYear" = CASE
  WHEN EXTRACT(MONTH FROM ("updatedAt" AT TIME ZONE 'Asia/Kolkata')) >= 4 THEN
    RIGHT(EXTRACT(YEAR FROM ("updatedAt" AT TIME ZONE 'Asia/Kolkata'))::TEXT, 2)
    || '-' ||
    RIGHT((EXTRACT(YEAR FROM ("updatedAt" AT TIME ZONE 'Asia/Kolkata')) + 1)::TEXT, 2)
  ELSE
    RIGHT((EXTRACT(YEAR FROM ("updatedAt" AT TIME ZONE 'Asia/Kolkata')) - 1)::TEXT, 2)
    || '-' ||
    RIGHT(EXTRACT(YEAR FROM ("updatedAt" AT TIME ZONE 'Asia/Kolkata'))::TEXT, 2)
END
WHERE "financialYear" IS NULL;

-- Make financialYear required
ALTER TABLE "invoice_sequences" ALTER COLUMN "financialYear" SET NOT NULL;

-- Drop old single-agency unique index and create composite (agencyId, financialYear) unique index
DROP INDEX IF EXISTS "invoice_sequences_agencyId_key";
CREATE UNIQUE INDEX "invoice_sequences_agencyId_financialYear_key" ON "invoice_sequences"("agencyId", "financialYear");
