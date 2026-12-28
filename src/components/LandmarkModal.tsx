import { useState } from 'react';
import { type LandmarkDef } from '../game/config';
import {
  canCraftProduct,
  canFulfillContract,
  canGatherOak,
  canGatherSteel,
  canPurchaseUpgrade,
  canSellProduct,
  type CraftState,
  ECONOMY_CONFIG,
  getCarryLimits,
  getCraftDuration,
  getCraftsmanRank,
  getSalePrice,
  getTotalGoods,
  PRODUCT_ORDER,
  type ProductId,
  PRODUCTS,
  UPGRADE_ORDER,
  type UpgradeId,
  UPGRADES,
} from '../game/economy';

interface LandmarkModalProps {
  landmark: LandmarkDef;
  craftState: CraftState;
  onGatherOak: (sourceLabel: string) => void;
  onGatherSteel: (sourceLabel: string) => void;
  onCraftProduct: (productId: ProductId) => void;
  onSellProduct: (productId: ProductId, buyerLabel: string) => void;
  onFulfillContract: (landmarkId: string) => void;
  onPurchaseUpgrade: (upgradeId: UpgradeId) => void;
  onClose: () => void;
}

const BUYER_LANDMARKS = new Set([
  'harbor_arcade',
  'alder_residences',
  'crestview_villa',
  'meridian_tower',
]);

export function LandmarkModal({
  landmark,
  craftState,
  onGatherOak,
  onGatherSteel,
  onCraftProduct,
  onSellProduct,
  onFulfillContract,
  onPurchaseUpgrade,
  onClose,
}: LandmarkModalProps) {
  const [workshopTab, setWorkshopTab] = useState<'craft' | 'upgrades'>('craft');

  const isWorkshop = landmark.id === 'artisan_workshop';
  const isTimberDepot = landmark.id === 'timber_depot';
  const isBuyer = BUYER_LANDMARKS.has(landmark.id);
  const isPlaza = landmark.id === 'founders_fountain';

  const limits = getCarryLimits(craftState);
  const totalGoods = getTotalGoods(craftState);
  const rank = getCraftsmanRank(craftState.totalRevenue);
  const gatherOakCheck = canGatherOak(craftState);
  const gatherSteelCheck = canGatherSteel(craftState);
  const contract = craftState.activeContract;
  const isContractTarget = contract.landmarkId === landmark.id;
  const contractCheck = canFulfillContract(craftState, landmark.id);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 16, 24, 0.58)' }}
      role="dialog"
      aria-modal="true"
      aria-label={landmark.name}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] flex flex-col p-5 text-[#F4F1EA]"
        style={{
          backgroundColor: '#151F2E',
          border: `1px solid ${landmark.accentHex}`,
          borderRadius: '6px',
          boxShadow: '0 22px 52px rgba(0,0,0,0.56)',
        }}
      >
        <div className="flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="text-[11px] tracking-widest uppercase font-semibold" style={{ color: landmark.accentHex }}>
              {landmark.role}
            </div>
            <h2 className="mt-0.5 font-display text-2xl sm:text-3xl font-bold tracking-wide text-white">
              {landmark.name}
            </h2>
          </div>
          <div className="text-right font-mono-num text-[11px] text-[#B7C2D0] shrink-0">
            <div className="text-sm font-semibold text-[#F6F3ED]">
              ${craftState.capital.toLocaleString()}
            </div>
            <div>
              {craftState.oak}/{limits.maxOak} Oak · {craftState.steel}/{limits.maxSteel} Steel
            </div>
            <div>
              {totalGoods}/{limits.maxGoods} Goods
            </div>
          </div>
        </div>

        <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#D0D8E2] shrink-0">
          {landmark.description}
        </p>

        <div className="mt-3 pt-3 border-t border-white/10 overflow-y-auto space-y-3 pr-0.5">
          {/* Active Contract Fulfillment Banner when visiting target buyer */}
          {isContractTarget && (
            <div
              className="p-3 space-y-2"
              style={{
                backgroundColor: 'rgba(203,166,92,0.12)',
                border: '1px solid rgba(255,209,102,0.45)',
                borderRadius: '5px',
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#FFD166] uppercase tracking-wider">
                  Active City Order
                </span>
                <span className="font-mono-num text-[#FFD166]">
                  +${getSalePrice(craftState, contract.productId) + contract.bonusPayout} total
                </span>
              </div>
              <div className="text-xs text-[#F6F3ED]">
                Deliver 1 <strong>{PRODUCTS[contract.productId].name}</strong> to {contract.buyerName} (includes +${contract.bonusPayout} bonus).
              </div>
              <button
                type="button"
                disabled={!contractCheck.ok}
                onClick={() => onFulfillContract(landmark.id)}
                className="w-full py-2 px-3 text-xs font-semibold bg-[#C5A25D] hover:bg-[#D6B46E] disabled:opacity-40 disabled:cursor-not-allowed text-[#141E2B] cursor-pointer transition-colors"
                style={{ borderRadius: '4px' }}
              >
                {contractCheck.ok
                  ? `Deliver ${PRODUCTS[contract.productId].name}`
                  : contractCheck.reason}
              </button>
            </div>
          )}

          {/* Workshop: Tabs for Multi-Product Crafting & Workshop Upgrades */}
          {isWorkshop && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWorkshopTab('craft')}
                  className={`flex-1 py-1.5 text-xs font-semibold uppercase tracking-wide cursor-pointer transition-colors ${
                    workshopTab === 'craft'
                      ? 'bg-[#C9742A] text-white'
                      : 'bg-white/8 text-[#C8D2DE] hover:bg-white/14'
                  }`}
                  style={{ borderRadius: '4px' }}
                >
                  Workbench ({PRODUCT_ORDER.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWorkshopTab('upgrades')}
                  className={`flex-1 py-1.5 text-xs font-semibold uppercase tracking-wide cursor-pointer transition-colors ${
                    workshopTab === 'upgrades'
                      ? 'bg-[#1F7A8C] text-white'
                      : 'bg-white/8 text-[#C8D2DE] hover:bg-white/14'
                  }`}
                  style={{ borderRadius: '4px' }}
                >
                  Upgrades ({craftState.upgrades.length}/{UPGRADE_ORDER.length})
                </button>
              </div>

              {workshopTab === 'craft' && (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={!gatherOakCheck.ok}
                    onClick={() => onGatherOak('Workshop lumber rack')}
                    className="w-full py-2 px-3 flex items-center justify-between text-xs font-semibold bg-white/8 hover:bg-white/14 disabled:opacity-40 disabled:cursor-not-allowed text-[#F4F1EA] cursor-pointer transition-colors"
                    style={{ borderRadius: '4px' }}
                  >
                    <span>Gather +{ECONOMY_CONFIG.oakBundleQty} Oak Planks</span>
                    <span className="font-mono-num text-[#CBA65C]">Free</span>
                  </button>

                  {PRODUCT_ORDER.map((pid) => {
                    const p = PRODUCTS[pid];
                    const check = canCraftProduct(craftState, pid);
                    const duration = getCraftDuration(craftState, pid);
                    const sellVal = getSalePrice(craftState, pid);
                    return (
                      <button
                        key={pid}
                        type="button"
                        disabled={!check.ok}
                        onClick={() => {
                          onCraftProduct(pid);
                          onClose();
                        }}
                        className="w-full p-2.5 flex items-center justify-between gap-2 text-left bg-white/6 hover:bg-white/12 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        style={{
                          borderRadius: '4px',
                          borderLeft: `3px solid ${p.accentHex}`,
                        }}
                      >
                        <div>
                          <div className="text-xs font-semibold text-[#F6F3ED]">
                            Craft {p.name}{' '}
                            <span className="font-mono-num text-[10px] text-[#9EACC0]">
                              ({duration}s · Sells ${sellVal})
                            </span>
                          </div>
                          <div className="text-[11px] text-[#B7C2D0] mt-0.5">
                            {check.ok
                              ? `${p.oakCost} Oak${p.steelCost ? ` · ${p.steelCost} Steel` : ''} · $${p.hardwareCost} hardware`
                              : check.reason}
                          </div>
                        </div>
                        <span className="font-mono-num text-[11px] px-2 py-1 bg-white/10 text-[#F6F3ED] shrink-0" style={{ borderRadius: '3px' }}>
                          {craftState.inventory[pid]} owned
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {workshopTab === 'upgrades' && (
                <div className="space-y-2">
                  {UPGRADE_ORDER.map((uid) => {
                    const u = UPGRADES[uid];
                    const owned = craftState.upgrades.includes(uid);
                    const check = canPurchaseUpgrade(craftState, uid);
                    return (
                      <button
                        key={uid}
                        type="button"
                        disabled={!check.ok}
                        onClick={() => onPurchaseUpgrade(uid)}
                        className="w-full p-2.5 flex items-center justify-between gap-2 text-left bg-white/6 hover:bg-white/12 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        style={{
                          borderRadius: '4px',
                          borderLeft: `3px solid ${owned ? '#6F8F5B' : '#1F7A8C'}`,
                        }}
                      >
                        <div>
                          <div className="text-xs font-semibold text-[#F6F3ED]">{u.name}</div>
                          <div className="text-[11px] text-[#B7C2D0] mt-0.5">{u.summary}</div>
                        </div>
                        <span className="font-mono-num text-xs font-semibold shrink-0 text-[#CBA65C]">
                          {owned ? 'Owned' : `$${u.cost.toLocaleString()}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Northgate Timber & Steel Supply Depot */}
          {isTimberDepot && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={!gatherOakCheck.ok}
                onClick={() => onGatherOak('Northgate timber pickup')}
                className="w-full py-2.5 px-3 flex items-center justify-between text-xs font-semibold bg-white/8 hover:bg-white/14 disabled:opacity-40 disabled:cursor-not-allowed text-[#F4F1EA] cursor-pointer transition-colors"
                style={{ borderRadius: '4px' }}
              >
                <span>Load +{ECONOMY_CONFIG.oakBundleQty} Oak Planks</span>
                <span className="font-mono-num text-[#CBA65C]">Free</span>
              </button>
              <button
                type="button"
                disabled={!gatherSteelCheck.ok}
                onClick={() => onGatherSteel('Northgate steel rack')}
                className="w-full py-2.5 px-3 flex items-center justify-between text-xs font-semibold bg-[#2F6F9F] hover:bg-[#3A81B5] disabled:opacity-40 disabled:cursor-not-allowed text-white cursor-pointer transition-colors"
                style={{ borderRadius: '4px' }}
              >
                <span>Buy +{ECONOMY_CONFIG.steelBundleQty} Steel Bracket</span>
                <span className="font-mono-num">${ECONOMY_CONFIG.steelBundleCost}</span>
              </button>
              {!gatherSteelCheck.ok && (
                <div className="text-[11px] text-[#CBA65C]">{gatherSteelCheck.reason}</div>
              )}
            </div>
          )}

          {/* Direct Retail / District Buyer Selling */}
          {isBuyer && (
            <div className="space-y-2">
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#9EACC0]">
                Sell Finished Goods
              </div>
              {PRODUCT_ORDER.map((pid) => {
                const p = PRODUCTS[pid];
                const check = canSellProduct(craftState, pid);
                const price = getSalePrice(craftState, pid);
                return (
                  <button
                    key={pid}
                    type="button"
                    disabled={!check.ok}
                    onClick={() => onSellProduct(pid, `Sold ${p.shortName} · ${landmark.name}`)}
                    className="w-full py-2 px-3 flex items-center justify-between text-xs font-semibold bg-[#1F7A8C] hover:bg-[#2790A4] disabled:opacity-40 disabled:cursor-not-allowed text-white cursor-pointer transition-colors"
                    style={{ borderRadius: '4px' }}
                  >
                    <span>
                      Sell 1 {p.name} ({craftState.inventory[pid]} in stock)
                    </span>
                    <span className="font-mono-num">+${price}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Founder's Plaza City Craftsman Guild Overview */}
          {isPlaza && (
            <div className="p-3 bg-white/6 space-y-2" style={{ borderRadius: '4px' }}>
              <div className="flex items-center justify-between text-xs">
                <span className="uppercase tracking-widest text-[#CBA65C] font-semibold">
                  Guild Standing: {rank.title}
                </span>
                <span className="font-mono-num text-[#B7C2D0]">
                  {craftState.contractsCompleted} orders · ${craftState.totalRevenue.toLocaleString()} revenue
                </span>
              </div>
              <div className="w-full h-1.5 bg-white/15 overflow-hidden" style={{ borderRadius: '2px' }}>
                <div
                  className="h-full bg-[#C5A25D]"
                  style={{ width: `${Math.round(rank.progress * 100)}%` }}
                />
              </div>
              <div className="text-[11px] text-[#B7C2D0]">
                {rank.nextThreshold
                  ? `Next rank at $${rank.nextThreshold.toLocaleString()} total sales revenue.`
                  : 'Top Guildmaster standing achieved!'}
              </div>
            </div>
          )}

          {/* Recent visible transaction ledger */}
          {craftState.ledger.length > 0 && (
            <div className="pt-2 border-t border-white/10">
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#9EACC0] mb-1.5">
                Recent Ledger
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {craftState.ledger.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between text-[11px] text-[#D0D8E2]"
                  >
                    <span className="truncate pr-2">{entry.label}</span>
                    <span className="font-mono-num shrink-0 text-[#B7C2D0]">
                      {[
                        entry.deltaCapital !== 0
                          ? `${entry.deltaCapital > 0 ? '+' : '-'}$${Math.abs(entry.deltaCapital)}`
                          : null,
                        entry.deltaOak !== 0
                          ? `${entry.deltaOak > 0 ? '+' : ''}${entry.deltaOak} Oak`
                          : null,
                        entry.deltaSteel !== 0
                          ? `${entry.deltaSteel > 0 ? '+' : ''}${entry.deltaSteel} Steel`
                          : null,
                        entry.deltaGoods !== 0
                          ? `${entry.deltaGoods > 0 ? '+' : ''}${entry.deltaGoods} Item`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-white/10 hover:bg-white/18 text-white text-xs font-semibold uppercase tracking-wide cursor-pointer transition-colors"
            style={{ borderRadius: '4px' }}
          >
            Continue Exploring
          </button>
        </div>
      </div>
    </div>
  );
}
