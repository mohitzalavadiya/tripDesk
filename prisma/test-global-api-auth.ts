import assert from "node:assert/strict";
import { ZodError, z } from "zod";
import {
  ForbiddenError,
  handleApiError,
  UnauthorizedError,
} from "../src/lib/api/errors";
import {
  getProjectRefFromUrl,
  isProjectAuthCookie,
} from "../src/lib/supabase/middleware";
import { bookingQuerySchema } from "../src/lib/validation/booking-schema";
import { paymentQuerySchema } from "../src/lib/validation/payment-schema";

async function main() {
  console.log("Running Global API & Auth Cookie Regression Suite...");

  // 1. Project-scoped Supabase cookie matching
  const url = "https://nsqarlegqxymqfyvfrjw.supabase.co";
  assert.equal(getProjectRefFromUrl(url), "nsqarlegqxymqfyvfrjw");
  assert.equal(isProjectAuthCookie("sb-nsqarlegqxymqfyvfrjw-auth-token", url), true);
  assert.equal(isProjectAuthCookie("sb-nsqarlegqxymqfyvfrjw-auth-token.0", url), true);
  assert.equal(isProjectAuthCookie("sb-bohmjazeyjtjklmvzqko-auth-token", url), false);
  assert.equal(isProjectAuthCookie("sb-bohmjazeyjtjklmvzqko-auth-token.1", url), false);
  console.log("  [PASS] 1. Supabase middleware cookie matching is strictly scoped to configured project ref");

  // 2. handleApiError status codes & secret-free responses
  const r401 = handleApiError(new UnauthorizedError());
  assert.equal(r401.status, 401);

  const r403 = handleApiError(new ForbiddenError());
  assert.equal(r403.status, 403);

  let zErr: ZodError | null = null;
  try {
    z.object({ page: z.number().int().positive() }).parse({ page: -1 });
  } catch (e) {
    zErr = e as ZodError;
  }
  const r400 = handleApiError(zErr);
  assert.equal(r400.status, 400);

  const r404 = handleApiError({ code: "P2025" });
  assert.equal(r404.status, 404);

  const r409 = handleApiError({ code: "P2002", meta: { target: ["email"] } });
  assert.equal(r409.status, 409);

  const r500 = handleApiError(new Error("postgresql://secret:pass@db/prod"));
  assert.equal(r500.status, 500);
  const body500 = await r500.json();
  assert.equal(body500.success, false);
  assert.equal(body500.error.code, "INTERNAL_ERROR");
  assert.ok(body500.error.requestId);
  assert.doesNotMatch(JSON.stringify(body500), /postgresql:\/\/|secret:pass/);
  console.log("  [PASS] 2. handleApiError returns 401/403/400/404/409/500 with requestId and no secret leakage");

  // 3. Bookings & Payments query validation
  const validBooking = bookingQuerySchema.safeParse({
    page: "1",
    limit: "20",
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  assert.equal(validBooking.success, true);

  const invalidBookingSort = bookingQuerySchema.safeParse({
    sortBy: "nonExistentField",
  });
  assert.equal(invalidBookingSort.success, false);

  const validPayment = paymentQuerySchema.safeParse({
    limit: "100",
    sortBy: "paymentDate",
    sortOrder: "desc",
  });
  assert.equal(validPayment.success, true);

  const invalidPaymentSort = paymentQuerySchema.safeParse({
    sortBy: "sqlInjectionField",
  });
  assert.equal(invalidPaymentSort.success, false);
  console.log("  [PASS] 3. Bookings and Payments query schemas validate sortBy/sortOrder/pagination safely");

  console.log("\nAll 3 Global API & Auth Cookie checks passed.");
}

main();
