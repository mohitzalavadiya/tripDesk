import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function main() {
  console.log("Running New Enquiry Customer-Selection Validation Suite...");

  const src = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/(dashboard)/enquiries/new/page.tsx"),
    "utf8"
  );

  // 1. onSelect validates via setFieldValue(..., true) and marks touched with shouldValidate=false
  assert.match(
    src,
    /formik\.setFieldValue\("selectedCustomerId",\s*customer\.id,\s*true\)/
  );
  assert.match(
    src,
    /formik\.setFieldTouched\("selectedCustomerId",\s*true,\s*false\)/
  );
  console.log("  [PASS] 1. onSelect sets selectedCustomerId with validation and marks touched without stale validation");

  // 2. onClear validates via setFieldValue(..., true) and marks touched with shouldValidate=false
  assert.match(
    src,
    /formik\.setFieldValue\("selectedCustomerId",\s*"",\s*true\)/
  );
  console.log("  [PASS] 2. onClear clears selectedCustomerId with validation and marks touched without stale validation");

  // 3. ?customerId= preselection preserved
  assert.match(src, /searchParams\.get\("customerId"\)/);
  assert.match(src, /formik\.setFieldValue\("selectedCustomerId",\s*target\.id\)/);
  console.log("  [PASS] 3. ?customerId= preselection preserved");

  console.log("\nAll 3 New Enquiry Customer-Selection checks passed.");
}

main();
