import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import {
  classifyMetaImportStatus,
  formatMetaImportPlatformLabel,
  getMetaImportDisplayTitle,
  getMetaImportStatusMeta,
} from "../src/lib/meta/meta-import-status";

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test("classifies lead with both customerId and enquiryId as IMPORTED", () => {
  const status = classifyMetaImportStatus({
    customerId: "cust_123",
    enquiryId: "enq_456",
  });
  assert.equal(status, "IMPORTED");
  const meta = getMetaImportStatusMeta(status);
  assert.equal(meta.label, "Customer & Enquiry");
  assert.equal(meta.tone, "emerald");
});

test("classifies lead with only enquiryId as ENQUIRY_ONLY", () => {
  const status = classifyMetaImportStatus({
    customerId: null,
    enquiryId: "enq_456",
  });
  assert.equal(status, "ENQUIRY_ONLY");
  assert.equal(getMetaImportStatusMeta(status).label, "Enquiry linked");
});

test("classifies lead with only customerId as CUSTOMER_ONLY", () => {
  const status = classifyMetaImportStatus({
    customerId: "cust_123",
    enquiryId: null,
  });
  assert.equal(status, "CUSTOMER_ONLY");
  assert.equal(getMetaImportStatusMeta(status).label, "Customer linked");
});

test("classifies lead with no linked CRM records as ATTRIBUTION_ONLY", () => {
  assert.equal(classifyMetaImportStatus({ customerId: null, enquiryId: null }), "ATTRIBUTION_ONLY");
  assert.equal(classifyMetaImportStatus({}), "ATTRIBUTION_ONLY");
  assert.equal(
    classifyMetaImportStatus({ customerId: "   ", enquiryId: "" }),
    "ATTRIBUTION_ONLY"
  );
  const meta = getMetaImportStatusMeta("ATTRIBUTION_ONLY");
  assert.equal(meta.label, "Attribution only");
  assert.equal(meta.tone, "slate");
});

test("meta-lead-ads-card does not hardcode 'Attribution only' as section header", () => {
  const cardPath = path.resolve(__dirname, "../src/components/settings/meta-lead-ads-card.tsx");
  const source = fs.readFileSync(cardPath, "utf8");
  assert.ok(!source.includes(">Attribution only<"), "Hardcoded header label should be removed");
  assert.ok(source.includes("No personal lead data shown"));
  assert.ok(source.includes("classifyMetaImportStatus"));
  assert.ok(source.includes("getMetaImportStatusMeta"));
});

test("meta-integration-service selects customerId and computes importStatus without raw PII", () => {
  const svcPath = path.resolve(__dirname, "../src/lib/services/meta-integration-service.ts");
  const source = fs.readFileSync(svcPath, "utf8");
  assert.ok(source.includes("classifyMetaImportStatus(item)"));
  assert.ok(!source.includes("rawFieldDataJson: true"));
});

test("production scheduler workflow YAML is valid, safe, and preserves manual fallback", () => {
  const wfPath = path.resolve(
    __dirname,
    "../.github/workflows/meta-lead-processing-production.yml"
  );
  const raw = fs.readFileSync(wfPath, "utf8");
  const parsed = yaml.load(raw) as {
    on?: { schedule?: Array<{ cron?: string }>; workflow_dispatch?: unknown };
    permissions?: Record<string, unknown>;
    concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  };
  assert.ok(parsed.on && "workflow_dispatch" in parsed.on, "workflow_dispatch must remain enabled");
  assert.equal(parsed.on.schedule?.[0]?.cron, "*/5 * * * *");
  assert.deepEqual(parsed.permissions, {});
  assert.equal(parsed.concurrency?.["cancel-in-progress"], false);
  assert.ok(raw.includes("https://app.yourtraveldesk.in/api/integrations/meta/process"));
  assert.ok(raw.includes("secrets.META_PRODUCTION_CRON_SECRET"));
  assert.ok(!raw.includes("staging.yourtraveldesk.in"));
});

test("formats platform labels without exposing raw UNKNOWN", () => {
  assert.equal(formatMetaImportPlatformLabel("UNKNOWN"), "Meta Lead");
  assert.equal(formatMetaImportPlatformLabel("unknown"), "Meta Lead");
  assert.equal(formatMetaImportPlatformLabel(""), "Meta Lead");
  assert.equal(formatMetaImportPlatformLabel("   "), "Meta Lead");
  assert.equal(formatMetaImportPlatformLabel(null), "Meta Lead");
  assert.equal(formatMetaImportPlatformLabel(undefined), "Meta Lead");
  assert.equal(formatMetaImportPlatformLabel("FACEBOOK"), "Facebook");
  assert.equal(formatMetaImportPlatformLabel("INSTAGRAM"), "Instagram");
});

test("resolves safe import display titles for missing, blank, UNKNOWN, and available names", () => {
  assert.equal(getMetaImportDisplayTitle({ campaignName: null, adName: null }), "Meta Lead");
  assert.equal(getMetaImportDisplayTitle({ campaignName: "", adName: "   " }), "Meta Lead");
  assert.equal(getMetaImportDisplayTitle({ campaignName: "UNKNOWN", adName: "unknown" }), "Meta Lead");
  assert.equal(
    getMetaImportDisplayTitle({ campaignName: "Goa Winter Campaign", adName: "Ad 1" }),
    "Goa Winter Campaign"
  );
  assert.equal(
    getMetaImportDisplayTitle({ campaignName: "  ", adName: "Dubai Offer Reel" }),
    "Dubai Offer Reel"
  );
  assert.equal(
    getMetaImportDisplayTitle({ campaignName: "UNKNOWN", adName: "Kerala Package Ad" }),
    "Kerala Package Ad"
  );
});

test("meta-lead-ads-card uses safe platform and display title helpers", () => {
  const cardPath = path.resolve(__dirname, "../src/components/settings/meta-lead-ads-card.tsx");
  const source = fs.readFileSync(cardPath, "utf8");
  assert.ok(source.includes("formatMetaImportPlatformLabel(item.platform)"));
  assert.ok(source.includes("getMetaImportDisplayTitle(item)"));
  assert.ok(!source.includes("{item.platform}"));
});

console.log(`\nTotal passed: ${passed}`);
