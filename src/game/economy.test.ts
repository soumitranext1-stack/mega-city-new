import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeCraftProduct,
  completeCraftStool,
  createInitialCraftState,
  ECONOMY_CONFIG,
  fulfillContract,
  gatherOak,
  gatherSteel,
  getCarryLimits,
  getCraftDuration,
  getCraftsmanRank,
  getSalePrice,
  parseCraftState,
  PRODUCTS,
  purchaseUpgrade,
  sellStool,
  UPGRADES,
} from './economy.ts';

test('gather -> craft -> sell updates capital, inventory, and ledger consistently', () => {
  const s0 = createInitialCraftState();
  assert.equal(s0.capital, ECONOMY_CONFIG.startingCapital);
  assert.equal(s0.oak, 2);
  assert.equal(s0.steel, 1);
  assert.equal(s0.stools, 0);

  const g1 = gatherOak(s0, 'Workshop lumber rack');
  assert.equal(g1.changed, true);
  assert.equal(g1.state.oak, 4);

  const c1 = completeCraftStool(g1.state);
  assert.equal(c1.changed, true);
  assert.equal(c1.state.oak, 2);
  assert.equal(c1.state.stools, 1);
  assert.equal(c1.state.inventory.stool, 1);
  assert.equal(c1.state.capital, ECONOMY_CONFIG.startingCapital - ECONOMY_CONFIG.craftHardwareCost);
  assert.equal(c1.state.craftedTotal, 1);

  const sold = sellStool(c1.state, 'Sold to Oak & Loom');
  assert.equal(sold.changed, true);
  assert.equal(sold.state.stools, 0);
  assert.equal(sold.state.soldTotal, 1);
  assert.equal(sold.state.totalRevenue, PRODUCTS.stool.baseSalePrice);
  assert.equal(
    sold.state.capital,
    ECONOMY_CONFIG.startingCapital - ECONOMY_CONFIG.craftHardwareCost + ECONOMY_CONFIG.stoolSalePrice,
  );
  assert.equal(sold.state.ledger[0].label, 'Sold to Oak & Loom');
});

test('multi-material crafting for Workshop Table and Crestview Chair', () => {
  let s = createInitialCraftState();
  s = gatherOak(s).state; // 4 oak
  s = gatherOak(s).state; // 6 oak
  const st1 = gatherSteel(s, 'Northgate steel rack'); // 2 steel, -$35
  assert.equal(st1.changed, true);
  s = st1.state;
  assert.equal(s.steel, 2);

  const table = completeCraftProduct(s, 'table'); // costs 4 oak, 1 steel, $95
  assert.equal(table.changed, true);
  assert.equal(table.state.oak, 2);
  assert.equal(table.state.steel, 1);
  assert.equal(table.state.inventory.table, 1);

  // Insufficient oak for chair (needs 5)
  const failChair = completeCraftProduct(table.state, 'chair');
  assert.equal(failChair.changed, false);

  s = gatherOak(table.state).state; // 4 oak
  s = gatherOak(s).state; // 6 oak
  s = gatherSteel(s).state; // 2 steel
  const chair = completeCraftProduct(s, 'chair');
  assert.equal(chair.changed, true);
  assert.equal(chair.state.inventory.chair, 1);
  assert.equal(chair.state.oak, 1);
  assert.equal(chair.state.steel, 0);
});

test('upgrades modify craft speed, carry limits, and sale bonuses', () => {
  let s = createInitialCraftState();
  const baseDur = getCraftDuration(s, 'table');
  const basePrice = getSalePrice(s, 'table');
  const baseLimits = getCarryLimits(s);

  const u1 = purchaseUpgrade(s, 'precision_tools');
  assert.equal(u1.changed, true);
  s = u1.state;
  assert.equal(s.capital, ECONOMY_CONFIG.startingCapital - UPGRADES.precision_tools.cost);
  assert.ok(getCraftDuration(s, 'table') < baseDur);
  assert.ok(getSalePrice(s, 'table') > basePrice);

  // Cannot buy duplicate upgrade
  assert.equal(purchaseUpgrade(s, 'precision_tools').changed, false);

  const u2 = purchaseUpgrade(s, 'cargo_handcart');
  assert.equal(u2.changed, true);
  s = u2.state;
  const cartLimits = getCarryLimits(s);
  assert.ok(cartLimits.maxOak > baseLimits.maxOak);
  assert.ok(cartLimits.maxSteel > baseLimits.maxSteel);
  assert.ok(cartLimits.maxGoods > baseLimits.maxGoods);

  const u3 = purchaseUpgrade(s, 'showroom_lease');
  assert.equal(u3.changed, false); // Not enough capital left ($2500 - $650 - $900 = $950)
});

test('city contract fulfillment pays bonus and advances to next order', () => {
  const s0 = createInitialCraftState();
  assert.equal(s0.activeContract.landmarkId, 'harbor_arcade');
  assert.equal(s0.activeContract.productId, 'stool');

  const crafted = completeCraftStool(s0).state;
  // Wrong landmark fails cleanly
  assert.equal(fulfillContract(crafted, 'alder_residences').changed, false);

  const done = fulfillContract(crafted, 'harbor_arcade');
  assert.equal(done.changed, true);
  assert.equal(done.payout, PRODUCTS.stool.baseSalePrice + s0.activeContract.bonusPayout);
  assert.equal(done.state.contractsCompleted, 1);
  assert.equal(done.state.activeContract.id, 2);
  assert.notEqual(done.state.activeContract.landmarkId, s0.activeContract.landmarkId);
  assert.equal(getCraftsmanRank(done.state.totalRevenue).tier, 1);
  assert.equal(getCraftsmanRank(3000).title, 'Master Craftsman');
});

test('double sell or crafting without oak fails cleanly with no duplicate change', () => {
  const empty = { ...createInitialCraftState(), oak: 0, steel: 0, inventory: { stool: 0, table: 0, chair: 0 }, stools: 0 };
  const c = completeCraftStool(empty);
  assert.equal(c.changed, false);
  assert.equal(c.state.capital, empty.capital);

  const s = sellStool(empty);
  assert.equal(s.changed, false);
  assert.equal(s.state.capital, empty.capital);

  const one = { ...createInitialCraftState(), inventory: { stool: 1, table: 0, chair: 0 }, stools: 1 };
  const s1 = sellStool(one);
  const s2 = sellStool(s1.state);
  assert.equal(s1.changed, true);
  assert.equal(s2.changed, false);
  assert.equal(s2.state.capital, s1.state.capital);
});

test('parseCraftState restores progress, migrates legacy v1 saves, and handles corrupt JSON', () => {
  const legacyV1 = JSON.stringify({
    capital: 3100,
    oak: 6,
    stools: 2,
    craftedTotal: 4,
    soldTotal: 2,
    nextLedgerId: 3,
    ledger: [{ id: 1, label: 'Crafted Oak Stool', deltaCapital: -40, deltaOak: -2, deltaStools: 1 }],
  });
  const migrated = parseCraftState(legacyV1);
  assert.equal(migrated.capital, 3100);
  assert.equal(migrated.inventory.stool, 2);
  assert.equal(migrated.stools, 2);
  assert.equal(migrated.ledger[0].deltaGoods, 1);
  assert.equal(migrated.activeContract.id, 1);

  const fallback = parseCraftState('{not valid json');
  assert.equal(fallback.capital, ECONOMY_CONFIG.startingCapital);
});
