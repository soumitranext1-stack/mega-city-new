/**
 * Pure, deterministic Master Craftsman economy, catalog, upgrades,
 * city contracts, and transaction ledger.
 * Zero side effects — tested directly via node:test so double input,
 * interruptions, cancellations, upgrades, and save migrations stay
 * provably consistent.
 */

export type ProductId = 'stool' | 'table' | 'chair';
export type UpgradeId = 'precision_tools' | 'cargo_handcart' | 'showroom_lease';
export type TimeOfDay = 'morning' | 'golden' | 'dusk';

export interface ProductDef {
  id: ProductId;
  name: string;
  shortName: string;
  oakCost: number;
  steelCost: number;
  hardwareCost: number;
  durationSec: number;
  baseSalePrice: number;
  accentHex: string;
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  cost: number;
  summary: string;
}

export interface CityContract {
  id: number;
  landmarkId: string;
  buyerName: string;
  productId: ProductId;
  bonusPayout: number;
}

export interface LedgerEntry {
  id: number;
  label: string;
  deltaCapital: number;
  deltaOak: number;
  deltaSteel: number;
  deltaGoods: number;
}

export interface RankInfo {
  title: string;
  tier: number;
  nextThreshold: number | null;
  progress: number;
}

export interface CraftState {
  capital: number;
  oak: number;
  steel: number;
  /** Crafted finished inventory counts by product id */
  inventory: Record<ProductId, number>;
  /** Legacy alias kept in sync with inventory.stool for HUD compatibility */
  stools: number;
  upgrades: UpgradeId[];
  activeContract: CityContract;
  nextContractId: number;
  craftedTotal: number;
  soldTotal: number;
  contractsCompleted: number;
  totalRevenue: number;
  nextLedgerId: number;
  ledger: LedgerEntry[];
}

export const PRODUCTS: Record<ProductId, ProductDef> = {
  stool: {
    id: 'stool',
    name: 'Oak Stool',
    shortName: 'Stool',
    oakCost: 2,
    steelCost: 0,
    hardwareCost: 40,
    durationSec: 2.2,
    baseSalePrice: 180,
    accentHex: '#C9742A',
  },
  table: {
    id: 'table',
    name: 'Workshop Table',
    shortName: 'Table',
    oakCost: 4,
    steelCost: 1,
    hardwareCost: 95,
    durationSec: 3.0,
    baseSalePrice: 430,
    accentHex: '#1F7A8C',
  },
  chair: {
    id: 'chair',
    name: 'Crestview Lounge Chair',
    shortName: 'Chair',
    oakCost: 5,
    steelCost: 2,
    hardwareCost: 160,
    durationSec: 3.6,
    baseSalePrice: 790,
    accentHex: '#C5A25D',
  },
};

export const PRODUCT_ORDER: readonly ProductId[] = ['stool', 'table', 'chair'];

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  precision_tools: {
    id: 'precision_tools',
    name: 'Precision Joinery Tools',
    cost: 650,
    summary: '35% faster crafting & +15% sale value',
  },
  cargo_handcart: {
    id: 'cargo_handcart',
    name: 'Reinforced Handcart',
    cost: 900,
    summary: '+10 material capacity & +8 finished goods slots',
  },
  showroom_lease: {
    id: 'showroom_lease',
    name: 'Harbor Showroom Lease',
    cost: 1600,
    summary: '+25% premium retail margin across all buyers',
  },
};

export const UPGRADE_ORDER: readonly UpgradeId[] = [
  'precision_tools',
  'cargo_handcart',
  'showroom_lease',
];

export const ECONOMY_CONFIG = {
  startingCapital: 2500,
  startingOak: 2,
  startingSteel: 1,
  baseMaxOakCarry: 12,
  baseMaxSteelCarry: 8,
  baseMaxGoodsCarry: 12,
  oakBundleQty: 2,
  steelBundleQty: 1,
  steelBundleCost: 35,
  // Legacy constants kept for reference
  maxOakCarry: 12,
  maxStoolsCarry: 12,
  craftOakCost: 2,
  craftHardwareCost: 40,
  craftDurationSec: 2.2,
  stoolSalePrice: 180,
  maxLedgerEntries: 8,
  saveStorageKey: 'megacity_craft_save_v1',
} as const;

const CONTRACT_TEMPLATES: ReadonlyArray<{
  landmarkId: string;
  buyerName: string;
  productId: ProductId;
  bonusPayout: number;
}> = [
  { landmarkId: 'harbor_arcade', buyerName: 'Oak & Loom', productId: 'stool', bonusPayout: 75 },
  { landmarkId: 'alder_residences', buyerName: 'Alder St. Homes', productId: 'table', bonusPayout: 145 },
  { landmarkId: 'crestview_villa', buyerName: 'Crestview Estates', productId: 'chair', bonusPayout: 260 },
  { landmarkId: 'meridian_tower', buyerName: 'Meridian Exchange', productId: 'table', bonusPayout: 165 },
  { landmarkId: 'harbor_arcade', buyerName: 'Cafe Verde', productId: 'stool', bonusPayout: 85 },
  { landmarkId: 'crestview_villa', buyerName: 'Terrace Penthouse', productId: 'chair', bonusPayout: 290 },
];

export const RANK_TIERS: ReadonlyArray<{ title: string; minRevenue: number }> = [
  { title: 'Apprentice', minRevenue: 0 },
  { title: 'Journeyman', minRevenue: 400 },
  { title: 'Artisan', minRevenue: 1200 },
  { title: 'Master Craftsman', minRevenue: 2800 },
  { title: 'City Guildmaster', minRevenue: 5500 },
];

export function makeContract(contractId: number): CityContract {
  const tpl = CONTRACT_TEMPLATES[Math.abs(contractId - 1) % CONTRACT_TEMPLATES.length];
  return {
    id: contractId,
    landmarkId: tpl.landmarkId,
    buyerName: tpl.buyerName,
    productId: tpl.productId,
    bonusPayout: tpl.bonusPayout,
  };
}

export function getTotalGoods(state: CraftState): number {
  return state.inventory.stool + state.inventory.table + state.inventory.chair;
}

export function getCarryLimits(state: CraftState): {
  maxOak: number;
  maxSteel: number;
  maxGoods: number;
} {
  const hasCart = state.upgrades.includes('cargo_handcart');
  return {
    maxOak: ECONOMY_CONFIG.baseMaxOakCarry + (hasCart ? 10 : 0),
    maxSteel: ECONOMY_CONFIG.baseMaxSteelCarry + (hasCart ? 8 : 0),
    maxGoods: ECONOMY_CONFIG.baseMaxGoodsCarry + (hasCart ? 8 : 0),
  };
}

export function getCraftDuration(state: CraftState, productId: ProductId): number {
  const base = PRODUCTS[productId].durationSec;
  return state.upgrades.includes('precision_tools') ? Math.round(base * 0.65 * 10) / 10 : base;
}

export function getSalePrice(state: CraftState, productId: ProductId): number {
  const base = PRODUCTS[productId].baseSalePrice;
  let mult = 1;
  if (state.upgrades.includes('precision_tools')) mult += 0.15;
  if (state.upgrades.includes('showroom_lease')) mult += 0.25;
  return Math.round(base * mult);
}

export function getCraftsmanRank(totalRevenue: number): RankInfo {
  let tier = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (totalRevenue >= RANK_TIERS[i].minRevenue) tier = i;
  }
  const currentMin = RANK_TIERS[tier].minRevenue;
  const next = tier + 1 < RANK_TIERS.length ? RANK_TIERS[tier + 1] : null;
  const progress = next
    ? Math.max(0, Math.min(1, (totalRevenue - currentMin) / (next.minRevenue - currentMin)))
    : 1;
  return {
    title: RANK_TIERS[tier].title,
    tier: tier + 1,
    nextThreshold: next ? next.minRevenue : null,
    progress,
  };
}

export function createInitialCraftState(): CraftState {
  return {
    capital: ECONOMY_CONFIG.startingCapital,
    oak: ECONOMY_CONFIG.startingOak,
    steel: ECONOMY_CONFIG.startingSteel,
    inventory: { stool: 0, table: 0, chair: 0 },
    stools: 0,
    upgrades: [],
    activeContract: makeContract(1),
    nextContractId: 2,
    craftedTotal: 0,
    soldTotal: 0,
    contractsCompleted: 0,
    totalRevenue: 0,
    nextLedgerId: 1,
    ledger: [
      {
        id: 0,
        label: 'Starter workshop kit',
        deltaCapital: 0,
        deltaOak: ECONOMY_CONFIG.startingOak,
        deltaSteel: ECONOMY_CONFIG.startingSteel,
        deltaGoods: 0,
      },
    ],
  };
}

function appendLedger(state: CraftState, entry: Omit<LedgerEntry, 'id'>): CraftState {
  const full: LedgerEntry = { ...entry, id: state.nextLedgerId };
  return {
    ...state,
    nextLedgerId: state.nextLedgerId + 1,
    ledger: [full, ...state.ledger].slice(0, ECONOMY_CONFIG.maxLedgerEntries),
  };
}

export function canGatherOak(state: CraftState): { ok: boolean; reason?: string } {
  const { maxOak } = getCarryLimits(state);
  if (state.oak >= maxOak) {
    return { ok: false, reason: `Carrying max oak (${maxOak}). Craft furniture first.` };
  }
  return { ok: true };
}

export function gatherOak(state: CraftState, sourceLabel = 'Timber bundle'): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  const check = canGatherOak(state);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const { maxOak } = getCarryLimits(state);
  const added = Math.min(ECONOMY_CONFIG.oakBundleQty, maxOak - state.oak);
  const next = appendLedger(
    { ...state, oak: state.oak + added },
    { label: sourceLabel, deltaCapital: 0, deltaOak: added, deltaSteel: 0, deltaGoods: 0 },
  );
  return { state: next, changed: true };
}

export function canGatherSteel(state: CraftState): { ok: boolean; reason?: string } {
  const { maxSteel } = getCarryLimits(state);
  if (state.steel >= maxSteel) {
    return { ok: false, reason: `Carrying max steel (${maxSteel}). Craft furniture first.` };
  }
  if (state.capital < ECONOMY_CONFIG.steelBundleCost) {
    return { ok: false, reason: `Need $${ECONOMY_CONFIG.steelBundleCost} for steel brackets.` };
  }
  return { ok: true };
}

export function gatherSteel(state: CraftState, sourceLabel = 'Northgate steel rack'): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  const check = canGatherSteel(state);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const { maxSteel } = getCarryLimits(state);
  const added = Math.min(ECONOMY_CONFIG.steelBundleQty, maxSteel - state.steel);
  const next = appendLedger(
    {
      ...state,
      capital: state.capital - ECONOMY_CONFIG.steelBundleCost,
      steel: state.steel + added,
    },
    {
      label: sourceLabel,
      deltaCapital: -ECONOMY_CONFIG.steelBundleCost,
      deltaOak: 0,
      deltaSteel: added,
      deltaGoods: 0,
    },
  );
  return { state: next, changed: true };
}

export function canCraftProduct(
  state: CraftState,
  productId: ProductId,
): { ok: boolean; reason?: string } {
  const p = PRODUCTS[productId];
  if (state.oak < p.oakCost) {
    return { ok: false, reason: `Need ${p.oakCost} oak planks.` };
  }
  if (state.steel < p.steelCost) {
    return { ok: false, reason: `Need ${p.steelCost} steel bracket${p.steelCost > 1 ? 's' : ''} (Northgate Depot).` };
  }
  if (state.capital < p.hardwareCost) {
    return { ok: false, reason: `Need $${p.hardwareCost} for brass hardware.` };
  }
  const { maxGoods } = getCarryLimits(state);
  if (getTotalGoods(state) >= maxGoods) {
    return { ok: false, reason: `Inventory full (${maxGoods} items). Deliver or sell first.` };
  }
  return { ok: true };
}

export function canCraftStool(state: CraftState): { ok: boolean; reason?: string } {
  return canCraftProduct(state, 'stool');
}

/** Commits crafting output only once timed workbench action completes cleanly. */
export function completeCraftProduct(
  state: CraftState,
  productId: ProductId,
): { state: CraftState; changed: boolean; reason?: string } {
  const check = canCraftProduct(state, productId);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const p = PRODUCTS[productId];
  const nextInv: Record<ProductId, number> = {
    ...state.inventory,
    [productId]: state.inventory[productId] + 1,
  };
  const next = appendLedger(
    {
      ...state,
      capital: state.capital - p.hardwareCost,
      oak: state.oak - p.oakCost,
      steel: state.steel - p.steelCost,
      inventory: nextInv,
      stools: nextInv.stool,
      craftedTotal: state.craftedTotal + 1,
    },
    {
      label: `Crafted ${p.name}`,
      deltaCapital: -p.hardwareCost,
      deltaOak: -p.oakCost,
      deltaSteel: -p.steelCost,
      deltaGoods: 1,
    },
  );
  return { state: next, changed: true };
}

export function completeCraftStool(state: CraftState): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  return completeCraftProduct(state, 'stool');
}

export function canSellProduct(
  state: CraftState,
  productId: ProductId,
): { ok: boolean; reason?: string } {
  if ((state.inventory[productId] ?? 0) < 1) {
    return { ok: false, reason: `No ${PRODUCTS[productId].name} in stock. Craft one at the Workshop.` };
  }
  return { ok: true };
}

export function canSellStool(state: CraftState): { ok: boolean; reason?: string } {
  return canSellProduct(state, 'stool');
}

export function sellProduct(
  state: CraftState,
  productId: ProductId,
  buyerLabel = 'Sold to Oak & Loom',
): { state: CraftState; changed: boolean; payout: number; reason?: string } {
  const check = canSellProduct(state, productId);
  if (!check.ok) return { state, changed: false, payout: 0, reason: check.reason };
  const payout = getSalePrice(state, productId);
  const nextInv: Record<ProductId, number> = {
    ...state.inventory,
    [productId]: state.inventory[productId] - 1,
  };
  const next = appendLedger(
    {
      ...state,
      capital: state.capital + payout,
      inventory: nextInv,
      stools: nextInv.stool,
      soldTotal: state.soldTotal + 1,
      totalRevenue: state.totalRevenue + payout,
    },
    {
      label: buyerLabel,
      deltaCapital: payout,
      deltaOak: 0,
      deltaSteel: 0,
      deltaGoods: -1,
    },
  );
  return { state: next, changed: true, payout };
}

export function sellStool(state: CraftState, buyerLabel = 'Sold to Oak & Loom'): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  const r = sellProduct(state, 'stool', buyerLabel);
  return { state: r.state, changed: r.changed, reason: r.reason };
}

export function canFulfillContract(
  state: CraftState,
  landmarkId: string,
): { ok: boolean; reason?: string } {
  const c = state.activeContract;
  if (c.landmarkId !== landmarkId) {
    return { ok: false, reason: `Deliver to ${c.buyerName}.` };
  }
  if ((state.inventory[c.productId] ?? 0) < 1) {
    return { ok: false, reason: `Craft 1 ${PRODUCTS[c.productId].name} to fulfill this order.` };
  }
  return { ok: true };
}

export function fulfillContract(
  state: CraftState,
  landmarkId: string,
): { state: CraftState; changed: boolean; payout: number; reason?: string } {
  const check = canFulfillContract(state, landmarkId);
  if (!check.ok) return { state, changed: false, payout: 0, reason: check.reason };
  const c = state.activeContract;
  const payout = getSalePrice(state, c.productId) + c.bonusPayout;
  const nextInv: Record<ProductId, number> = {
    ...state.inventory,
    [c.productId]: state.inventory[c.productId] - 1,
  };
  const next = appendLedger(
    {
      ...state,
      capital: state.capital + payout,
      inventory: nextInv,
      stools: nextInv.stool,
      soldTotal: state.soldTotal + 1,
      contractsCompleted: state.contractsCompleted + 1,
      totalRevenue: state.totalRevenue + payout,
      activeContract: makeContract(state.nextContractId),
      nextContractId: state.nextContractId + 1,
    },
    {
      label: `Contract: ${c.buyerName} (+$${c.bonusPayout} bonus)`,
      deltaCapital: payout,
      deltaOak: 0,
      deltaSteel: 0,
      deltaGoods: -1,
    },
  );
  return { state: next, changed: true, payout };
}

export function canPurchaseUpgrade(
  state: CraftState,
  upgradeId: UpgradeId,
): { ok: boolean; reason?: string } {
  if (state.upgrades.includes(upgradeId)) {
    return { ok: false, reason: 'Already owned.' };
  }
  const def = UPGRADES[upgradeId];
  if (state.capital < def.cost) {
    return { ok: false, reason: `Need $${def.cost.toLocaleString()}.` };
  }
  return { ok: true };
}

export function purchaseUpgrade(
  state: CraftState,
  upgradeId: UpgradeId,
): { state: CraftState; changed: boolean; reason?: string } {
  const check = canPurchaseUpgrade(state, upgradeId);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const def = UPGRADES[upgradeId];
  const next = appendLedger(
    {
      ...state,
      capital: state.capital - def.cost,
      upgrades: [...state.upgrades, upgradeId],
    },
    {
      label: `Upgrade: ${def.name}`,
      deltaCapital: -def.cost,
      deltaOak: 0,
      deltaSteel: 0,
      deltaGoods: 0,
    },
  );
  return { state: next, changed: true };
}

/** Safe JSON deserialization with bounds checking & legacy v1 migration. */
export function parseCraftState(raw: string | null): CraftState {
  if (!raw) return createInitialCraftState();
  try {
    const parsed = JSON.parse(raw) as Partial<CraftState> & {
      inventory?: Partial<Record<ProductId, number>>;
    };
    const num = (v: unknown, fallback: number, min: number, max: number): number =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(min, Math.min(max, Math.floor(v)))
        : fallback;

    const upgrades = Array.isArray(parsed.upgrades)
      ? Array.from(
          new Set(
            parsed.upgrades.filter(
              (u): u is UpgradeId =>
                u === 'precision_tools' || u === 'cargo_handcart' || u === 'showroom_lease',
            ),
          ),
        )
      : [];

    const hasCart = upgrades.includes('cargo_handcart');
    const maxOak = ECONOMY_CONFIG.baseMaxOakCarry + (hasCart ? 10 : 0);
    const maxSteel = ECONOMY_CONFIG.baseMaxSteelCarry + (hasCart ? 8 : 0);
    const maxGoods = ECONOMY_CONFIG.baseMaxGoodsCarry + (hasCart ? 8 : 0);

    const legacyStools = num(parsed.stools, 0, 0, maxGoods);
    const inv: Record<ProductId, number> = {
      stool: num(parsed.inventory?.stool, legacyStools, 0, maxGoods),
      table: num(parsed.inventory?.table, 0, 0, maxGoods),
      chair: num(parsed.inventory?.chair, 0, 0, maxGoods),
    };

    const nextContractId = num(parsed.nextContractId, 2, 2, 999_999);
    const rawContract = parsed.activeContract;
    const activeContract: CityContract =
      rawContract &&
      typeof rawContract === 'object' &&
      typeof rawContract.landmarkId === 'string' &&
      typeof rawContract.buyerName === 'string' &&
      (rawContract.productId === 'stool' ||
        rawContract.productId === 'table' ||
        rawContract.productId === 'chair')
        ? {
            id: num(rawContract.id, 1, 1, 999_999),
            landmarkId: rawContract.landmarkId,
            buyerName: rawContract.buyerName,
            productId: rawContract.productId,
            bonusPayout: num(rawContract.bonusPayout, 75, 0, 50_000),
          }
        : makeContract(1);

    const ledger = Array.isArray(parsed.ledger)
      ? (parsed.ledger as unknown[])
          .filter(
            (e): e is Record<string, unknown> =>
              !!e && typeof e === 'object' && typeof (e as Record<string, unknown>).label === 'string',
          )
          .map((e, idx): LedgerEntry => ({
            id: num(e.id, idx, 0, 99_999_999),
            label: String(e.label),
            deltaCapital: typeof e.deltaCapital === 'number' && Number.isFinite(e.deltaCapital) ? Math.round(e.deltaCapital) : 0,
            deltaOak: typeof e.deltaOak === 'number' && Number.isFinite(e.deltaOak) ? Math.round(e.deltaOak) : 0,
            deltaSteel: typeof e.deltaSteel === 'number' && Number.isFinite(e.deltaSteel) ? Math.round(e.deltaSteel) : 0,
            deltaGoods:
              typeof e.deltaGoods === 'number' && Number.isFinite(e.deltaGoods)
                ? Math.round(e.deltaGoods)
                : typeof e.deltaStools === 'number' && Number.isFinite(e.deltaStools)
                  ? Math.round(e.deltaStools)
                  : 0,
          }))
          .slice(0, ECONOMY_CONFIG.maxLedgerEntries)
      : createInitialCraftState().ledger;

    return {
      capital: num(parsed.capital, ECONOMY_CONFIG.startingCapital, 0, 99_999_999),
      oak: num(parsed.oak, ECONOMY_CONFIG.startingOak, 0, maxOak),
      steel: num(parsed.steel, ECONOMY_CONFIG.startingSteel, 0, maxSteel),
      inventory: inv,
      stools: inv.stool,
      upgrades,
      activeContract,
      nextContractId,
      craftedTotal: num(parsed.craftedTotal, 0, 0, 999_999),
      soldTotal: num(parsed.soldTotal, 0, 0, 999_999),
      contractsCompleted: num(parsed.contractsCompleted, 0, 0, 999_999),
      totalRevenue: num(parsed.totalRevenue, 0, 0, 99_999_999),
      nextLedgerId: num(parsed.nextLedgerId, ledger.length + 1, 1, 99_999_999),
      ledger,
    };
  } catch {
    return createInitialCraftState();
  }
}
