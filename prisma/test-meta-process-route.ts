import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET, POST } from "../src/app/api/integrations/meta/process/route";
import { metaLeadIngestionService } from "../src/lib/services/meta-lead-ingestion-service";

async function run() {
  const originalSecret = process.env.CRON_SECRET;
  const originalProcessBatch = metaLeadIngestionService.processPendingBatch;
  const validSecret = "synthetic_cron_secret_at_least_32_chars_long";

  let batchCallCount = 0;
  let lastBatchSize: number | undefined;

  // Stub worker so tests NEVER touch staging DB or process real leads
  metaLeadIngestionService.processPendingBatch = async (options) => {
    batchCallCount += 1;
    lastBatchSize = options?.batchSize;
    return {
      claimed: 0,
      processed: 0,
      retried: 0,
      failed: 0,
      skippedDuplicates: 0,
      prunedPayloads: 0,
    };
  };

  try {
    // 1. Missing CRON_SECRET fails closed for both GET and POST
    delete process.env.CRON_SECRET;
    for (const [label, handler] of [
      ["GET", GET],
      ["POST", POST],
    ] as const) {
      const res = await handler(
        new NextRequest("https://staging.yourtraveldesk.in/api/integrations/meta/process", {
          method: label,
          headers: { authorization: `Bearer ${validSecret}` },
        })
      );
      assert.equal(res.status, 401, `${label} must fail closed when CRON_SECRET is missing`);
    }
    assert.equal(batchCallCount, 0);

    // 2. Short CRON_SECRET (< 16 chars) fails closed for both GET and POST
    process.env.CRON_SECRET = "too_short";
    for (const [label, handler] of [
      ["GET", GET],
      ["POST", POST],
    ] as const) {
      const res = await handler(
        new NextRequest("https://staging.yourtraveldesk.in/api/integrations/meta/process", {
          method: label,
          headers: { authorization: "Bearer too_short" },
        })
      );
      assert.equal(res.status, 401, `${label} must reject short CRON_SECRET`);
    }
    assert.equal(batchCallCount, 0);

    // 3. Invalid secret rejected for both GET and POST (Bearer & x-cron-secret)
    process.env.CRON_SECRET = validSecret;
    for (const [label, handler] of [
      ["GET", GET],
      ["POST", POST],
    ] as const) {
      const resBearer = await handler(
        new NextRequest("https://staging.yourtraveldesk.in/api/integrations/meta/process", {
          method: label,
          headers: { authorization: "Bearer wrong_secret_value_1234567890" },
        })
      );
      assert.equal(resBearer.status, 401);

      const resHeader = await handler(
        new NextRequest("https://staging.yourtraveldesk.in/api/integrations/meta/process", {
          method: label,
          headers: { "x-cron-secret": "wrong_secret_value_1234567890" },
        })
      );
      assert.equal(resHeader.status, 401);
    }
    assert.equal(batchCallCount, 0);

    // 4. Authorized GET with Bearer token returns 200 and empty summary
    const okGet = await GET(
      new NextRequest("https://staging.yourtraveldesk.in/api/integrations/meta/process?batchSize=10", {
        method: "GET",
        headers: { authorization: `Bearer ${validSecret}` },
      })
    );
    assert.equal(okGet.status, 200);
    const getJson = (await okGet.json()) as { success: boolean; data: { claimed: number } };
    assert.equal(getJson.success, true);
    assert.equal(getJson.data.claimed, 0);
    assert.equal(lastBatchSize, 10);

    // 5. Authorized POST with x-cron-secret header returns 200 and empty summary
    const okPost = await POST(
      new NextRequest("https://staging.yourtraveldesk.in/api/integrations/meta/process", {
        method: "POST",
        headers: { "x-cron-secret": validSecret },
      })
    );
    assert.equal(okPost.status, 200);
    const postJson = (await okPost.json()) as { success: boolean; data: { claimed: number } };
    assert.equal(postJson.success, true);
    assert.equal(postJson.data.claimed, 0);
    assert.equal(lastBatchSize, 20);
    assert.equal(batchCallCount, 2);

    console.log("META_PROCESS_ROUTE_TESTS: PASS (5/5 groups)");
  } finally {
    metaLeadIngestionService.processPendingBatch = originalProcessBatch;
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalSecret;
    }
  }
}

run();
