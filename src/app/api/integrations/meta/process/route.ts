import { apiSuccess, handleApiError } from "@/lib/api";
import { metaLeadIngestionService } from "@/lib/services/meta-lead-ingestion-service";
import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function isAuthorizedCronRequest(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) {
    return false;
  }

  const authHeader = request.headers.get("authorization")?.trim();
  const cronHeader = request.headers.get("x-cron-secret")?.trim();

  if (authHeader) {
    const expectedBearer = Buffer.from(`Bearer ${cronSecret}`);
    const providedBearer = Buffer.from(authHeader);
    if (
      providedBearer.length === expectedBearer.length &&
      timingSafeEqual(providedBearer, expectedBearer)
    ) {
      return true;
    }
  }

  if (cronHeader) {
    const expectedSecret = Buffer.from(cronSecret);
    const providedSecret = Buffer.from(cronHeader);
    if (
      providedSecret.length === expectedSecret.length &&
      timingSafeEqual(providedSecret, expectedSecret)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * POST /api/integrations/meta/process
 * Internal scheduled worker endpoint secured by timing-safe `CRON_SECRET`.
 * Claims and processes pending Meta Lead Ads webhook events in bounded batches.
 */
export async function POST(request: NextRequest) {
  try {
    if (!isAuthorizedCronRequest(request)) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Unauthorized cron request." } },
        { status: 401 }
      );
    }

    const batchSizeParam = Number.parseInt(
      request.nextUrl.searchParams.get("batchSize") || "20",
      10
    );
    const batchSize = Number.isFinite(batchSizeParam) ? batchSizeParam : 20;

    const summary = await metaLeadIngestionService.processPendingBatch({
      batchSize,
      prunePayloads: true,
    });

    return apiSuccess(summary);
  } catch (error) {
    return handleApiError(error);
  }
}
