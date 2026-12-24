import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { classifyActivityInclusion, sanitizePdfActivityName } from "../src/lib/utils/accommodation-format";

function main() {
  console.log("Running Sightseeing Classification & Two-Panel PDF Suite...");

  assert.equal(classifyActivityInclusion({ type: "INCLUDED" }), "INCLUDED");
  assert.equal(classifyActivityInclusion({ type: "EXCLUDED" }), "EXCLUDED");
  assert.equal(classifyActivityInclusion({ type: null, isIncluded: true }), "INCLUDED");
  assert.equal(classifyActivityInclusion({ type: null, isIncluded: false }), "EXCLUDED");
  assert.equal(classifyActivityInclusion({}), "UNKNOWN");
  assert.equal(classifyActivityInclusion({ type: "OPTIONAL" }), "UNKNOWN");

  console.log("  [PASS] Explicit INCLUDED, EXCLUDED, legacy boolean, and UNKNOWN (no default-to-INCLUDED)");

  const authPdfSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/quotations/[id]/pdf/route.ts"),
    "utf8"
  );
  const publicPdfSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/quotations/public/[token]/pdf/route.ts"),
    "utf8"
  );
  assert.match(authPdfSrc, /type:\s*ta\.type\s*\|\|\s*null/);
  assert.match(publicPdfSrc, /type:\s*ta\.type\s*\|\|\s*null/);
  console.log("  [PASS] Both authenticated and public PDF routes propagate TripActivity.type");

  // Activity name sanitization
  assert.equal(sanitizePdfActivityName("Fort Aguada & Sinquerim Fort Visit"), "Fort Aguada & Sinquerim Fort Visit");
  assert.equal(sanitizePdfActivityName("Café Tour"), "Café Tour");
  assert.equal(sanitizePdfActivityName("जयपुर सिटी टूर"), "जयपुर सिटी टूर");
  assert.equal(sanitizePdfActivityName("🚤 Butterfly Beach & Dolphin Boat Trip"), "Butterfly Beach & Dolphin Boat Trip");
  assert.equal(sanitizePdfActivityName("■ Sunset Cruise"), "Sunset Cruise");
  console.log("  [PASS] sanitizePdfActivityName preserves English, accented, and multilingual names while stripping decorative icons");
}

main();
