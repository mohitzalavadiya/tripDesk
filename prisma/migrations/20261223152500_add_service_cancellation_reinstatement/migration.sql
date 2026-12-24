-- Add reinstatement lifecycle columns to service_cancellations
ALTER TABLE "service_cancellations"
  ADD COLUMN IF NOT EXISTS "reinstatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reinstatedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "reinstatementReason" TEXT;

-- Replace full unique constraints with partial unique indexes for active cancellations only
DROP INDEX IF EXISTS "service_cancellations_agencyId_hotelConfirmationId_key";
DROP INDEX IF EXISTS "service_cancellations_agencyId_vehicleDispatchId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "service_cancellations_active_hotel_key"
  ON "service_cancellations" ("agencyId", "hotelConfirmationId")
  WHERE "reinstatedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "service_cancellations_active_vehicle_key"
  ON "service_cancellations" ("agencyId", "vehicleDispatchId")
  WHERE "reinstatedAt" IS NULL;
