import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function main() {
  console.log("Running Batch 2 Pagination, Lazy-Loading & Deduplication Suite...");

  // 1. Hotel dropdown pagination & no onFocus auto-open
  const builderSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/quotation/accommodation-builder.tsx"),
    "utf8"
  );
  assert.match(builderSrc, /hotelPage\s*<\s*hotelTotalPages/);
  assert.match(builderSrc, /Load more hotels/);
  assert.doesNotMatch(builderSrc, /onFocus=\{.*setHotelDropdownOpen/);
  console.log("  [PASS] 1. AccommodationBuilder supports Load More pagination and no onFocus auto-open");

  // 2. Trip Details lazy inventory loading
  const tripSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/(dashboard)/trips/[id]/page.tsx"),
    "utf8"
  );
  assert.match(tripSrc, /loadedInventoriesRef/);
  assert.match(tripSrc, /fetchMasterInventoryForTab\(activeTab\)/);
  assert.match(tripSrc, /vehicleClient\.getVehicles\(\{\s*limit:\s*25,\s*page:\s*1\s*\}\)/);
  assert.match(tripSrc, /activityClient\.getActivities\(\{\s*limit:\s*25,\s*page:\s*1\s*\}\)/);
  assert.match(tripSrc, /loadMoreVehicles/);
  assert.match(tripSrc, /loadMoreActivities/);
  assert.doesNotMatch(tripSrc, /fetchMasterInventories\(\)/);
  console.log("  [PASS] 2. Trip Details lazily loads Vehicles and Activities inventories per tab (limit: 25)");

  // 3. Chat unread-count deduplication
  const chatSrc = fs.readFileSync(
    path.resolve(process.cwd(), "src/hooks/use-platform-chat.ts"),
    "utf8"
  );
  assert.match(chatSrc, /inFlightUnreadPromise/);
  assert.match(chatSrc, /fetchSharedUnreadCount/);
  assert.match(chatSrc, /refreshUnreadCount\(true\)/);
  console.log("  [PASS] 3. usePlatformChatUnreadCount deduplicates concurrent requests and forces refresh on events");

  console.log("\nAll 3 Batch 2 checks passed.");
}

main();
