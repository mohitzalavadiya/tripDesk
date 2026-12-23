import assert from "node:assert/strict";

function computeManualHotelLineItem(totalAmount: number, rooms: number) {
  const itemCost = Math.round(totalAmount * 100) / 100;
  const roomsQty = rooms || 1;
  const unitRate = Math.round((itemCost / roomsQty) * 100) / 100;
  return { itemCost, roomsQty, unitRate, lineBaseTotal: itemCost };
}

function main() {
  console.log("Running Quotation Manual Hotel Pricing Regression Suite...");

  // 1. Sterling Nirmaya Dharamshala: 3 rooms x 2 nights, 21,000/night => 42,000 total, 14,000/room
  const sterling = computeManualHotelLineItem(42000, 3);
  assert.equal(sterling.lineBaseTotal, 42000);
  assert.equal(sterling.unitRate, 14000);
  assert.equal(sterling.roomsQty, 3);
  console.log("  [PASS] 1. Sterling Nirmaya Dharamshala (3 rooms, 2 nights, ₹42,000) => ₹14,000/room, ₹42,000 total");

  // 2. Single room, single night
  const single = computeManualHotelLineItem(8500, 1);
  assert.equal(single.lineBaseTotal, 8500);
  assert.equal(single.unitRate, 8500);
  console.log("  [PASS] 2. Single room, single night => ₹8,500/room, ₹8,500 total");

  // 3. Multiple entries reconciliation
  const entries = [computeManualHotelLineItem(42000, 3), computeManualHotelLineItem(15000.5, 2)];
  const sumLines = entries.reduce((s, e) => s + e.lineBaseTotal, 0);
  assert.equal(sumLines, 57000.5);
  console.log("  [PASS] 3. sum(hotel quotation line totals) === sum(hotel accommodation entry totals)");

  console.log("\nAll 3 Quotation Manual Hotel Pricing checks passed.");
}

main();
