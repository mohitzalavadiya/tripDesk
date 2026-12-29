-- Meta Lead Ads Integration — Phase 1: Foundation & Schema (Strictly Additive)
-- Does NOT modify, drop, or lock any existing business table data.

-- CreateEnum
CREATE TYPE "MetaIntegrationStatus" AS ENUM ('CONNECTED', 'EXPIRED', 'REVOKED', 'DISCONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "MetaLeadEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'IGNORED');

-- CreateEnum
CREATE TYPE "MetaLeadPlatform" AS ENUM ('FACEBOOK', 'INSTAGRAM', 'UNKNOWN');

-- CreateTable
CREATE TABLE "meta_integrations" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "metaUserId" TEXT NOT NULL,
    "metaUserName" TEXT,
    "encryptedUserToken" TEXT,
    "tokenKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "tokenExpiresAt" TIMESTAMP(3),
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "MetaIntegrationStatus" NOT NULL DEFAULT 'CONNECTED',
    "connectedByUserId" TEXT,
    "lastError" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "disconnectedAt" TIMESTAMP(3),
    "disconnectedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_connected_pages" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "pageName" TEXT NOT NULL,
    "encryptedPageToken" TEXT,
    "tokenKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "instagramBusinessId" TEXT,
    "instagramUsername" TEXT,
    "isSubscribed" BOOLEAN NOT NULL DEFAULT false,
    "subscribedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "disconnectedAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_connected_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_lead_forms" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "connectedPageId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "formName" TEXT NOT NULL,
    "metaStatus" TEXT,
    "locale" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "fieldMappingJson" JSONB,
    "lastLeadAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_lead_forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_lead_events" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT,
    "pageId" TEXT NOT NULL,
    "formId" TEXT,
    "leadgenId" TEXT NOT NULL,
    "rawPayloadJson" JSONB NOT NULL,
    "status" "MetaLeadEventStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3),
    "lastError" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_lead_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_lead_imports" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "leadEventId" TEXT NOT NULL,
    "connectedPageId" TEXT NOT NULL,
    "leadFormId" TEXT,
    "leadgenId" TEXT NOT NULL,
    "customerId" TEXT,
    "enquiryId" TEXT,
    "platform" "MetaLeadPlatform" NOT NULL DEFAULT 'UNKNOWN',
    "adId" TEXT,
    "adName" TEXT,
    "adsetId" TEXT,
    "adsetName" TEXT,
    "campaignId" TEXT,
    "campaignName" TEXT,
    "rawFieldDataJson" JSONB,
    "metaCreatedAt" TIMESTAMP(3),
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_lead_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "meta_integrations_agencyId_metaUserId_key" ON "meta_integrations"("agencyId", "metaUserId");
CREATE INDEX "meta_integrations_agencyId_status_idx" ON "meta_integrations"("agencyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "meta_connected_pages_agencyId_pageId_key" ON "meta_connected_pages"("agencyId", "pageId");
-- Partial unique index: strictly ONE active agency owner per Meta Page across all tenants.
-- Disconnecting (setting isActive = false) safely releases the Page for controlled transfer.
CREATE UNIQUE INDEX "meta_connected_pages_active_pageId_key" ON "meta_connected_pages"("pageId") WHERE "isActive" = true;
CREATE INDEX "meta_connected_pages_pageId_isActive_idx" ON "meta_connected_pages"("pageId", "isActive");
CREATE INDEX "meta_connected_pages_agencyId_isActive_idx" ON "meta_connected_pages"("agencyId", "isActive");
CREATE INDEX "meta_connected_pages_integrationId_idx" ON "meta_connected_pages"("integrationId");

-- CreateIndex
CREATE UNIQUE INDEX "meta_lead_forms_connectedPageId_formId_key" ON "meta_lead_forms"("connectedPageId", "formId");
CREATE INDEX "meta_lead_forms_agencyId_isEnabled_idx" ON "meta_lead_forms"("agencyId", "isEnabled");
CREATE INDEX "meta_lead_forms_formId_idx" ON "meta_lead_forms"("formId");

-- CreateIndex
CREATE UNIQUE INDEX "meta_lead_events_leadgenId_key" ON "meta_lead_events"("leadgenId");
CREATE INDEX "meta_lead_events_status_nextRetryAt_idx" ON "meta_lead_events"("status", "nextRetryAt");
CREATE INDEX "meta_lead_events_agencyId_status_idx" ON "meta_lead_events"("agencyId", "status");
CREATE INDEX "meta_lead_events_pageId_receivedAt_idx" ON "meta_lead_events"("pageId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "meta_lead_imports_leadEventId_key" ON "meta_lead_imports"("leadEventId");
CREATE UNIQUE INDEX "meta_lead_imports_leadgenId_key" ON "meta_lead_imports"("leadgenId");
CREATE INDEX "meta_lead_imports_agencyId_importedAt_idx" ON "meta_lead_imports"("agencyId", "importedAt");
CREATE INDEX "meta_lead_imports_agencyId_customerId_idx" ON "meta_lead_imports"("agencyId", "customerId");
CREATE INDEX "meta_lead_imports_agencyId_enquiryId_idx" ON "meta_lead_imports"("agencyId", "enquiryId");
CREATE INDEX "meta_lead_imports_connectedPageId_idx" ON "meta_lead_imports"("connectedPageId");

-- AddForeignKey
ALTER TABLE "meta_integrations" ADD CONSTRAINT "meta_integrations_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_connected_pages" ADD CONSTRAINT "meta_connected_pages_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "meta_connected_pages" ADD CONSTRAINT "meta_connected_pages_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "meta_integrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_lead_forms" ADD CONSTRAINT "meta_lead_forms_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "meta_lead_forms" ADD CONSTRAINT "meta_lead_forms_connectedPageId_fkey" FOREIGN KEY ("connectedPageId") REFERENCES "meta_connected_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_lead_events" ADD CONSTRAINT "meta_lead_events_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_lead_imports" ADD CONSTRAINT "meta_lead_imports_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "meta_lead_imports" ADD CONSTRAINT "meta_lead_imports_leadEventId_fkey" FOREIGN KEY ("leadEventId") REFERENCES "meta_lead_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "meta_lead_imports" ADD CONSTRAINT "meta_lead_imports_connectedPageId_fkey" FOREIGN KEY ("connectedPageId") REFERENCES "meta_connected_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "meta_lead_imports" ADD CONSTRAINT "meta_lead_imports_leadFormId_fkey" FOREIGN KEY ("leadFormId") REFERENCES "meta_lead_forms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "meta_lead_imports" ADD CONSTRAINT "meta_lead_imports_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "meta_lead_imports" ADD CONSTRAINT "meta_lead_imports_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "enquiries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
