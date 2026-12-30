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

async function handleProcessRequest(request: NextRequest) {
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

/**
 * GET /api/integrations/meta/process
 * Supports Vercel Cron and GET-based schedulers using the exact same CRON_SECRET guard.
 */
export async function GET(request: NextRequest) {
  return handleProcessRequest(request);
}

/**
 * POST /api/integrations/meta/process
 * Internal scheduled worker endpoint (GitHub Actions / external cron / manual invocation)
 * secured by timing-safe `CRON_SECRET`.
 */
export async function POST(request: NextRequest) {
  return handleProcessRequest(request);
}
