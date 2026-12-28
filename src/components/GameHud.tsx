import { useEffect, useRef } from 'react';
import {
  ArrowUp,
  Building2,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Compass,
  Hand,
  Home,
  Moon,
  Mountain,
  Pause,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getCraftsmanRank,
  getTotalGoods,
  PRODUCTS,
  type TimeOfDay,
} from '../game/economy';
import { type HudSnapshot } from '../game/engine';
import { WEATHER_PRESETS, type WeatherType } from '../game/weather';
import { DISTRICTS, LANDMARKS, ROAD_LINES } from '../game/world/districts';

interface GameHudProps {
  hud: HudSnapshot;
  showTouchControls: boolean;
  graphicsOpen: boolean;
  onPause: () => void;
  onToggleMute: () => void;
  onCycleTime: () => void;
  onCycleWeather: () => void;
  onToggleGraphics: () => void;
  onToggleZone: () => void;
  onGoCabin: () => void;
  onInteract: () => void;
  onJump: () => void;
  onVirtualMove: (x: number, y: number) => void;
  onVirtualRun: (run: boolean) => void;
  onTouchLook: (dx: number, dy: number) => void;
}

const WEATHER_ICON_MAP: Record<WeatherType, typeof Sun> = {
  clear: Sun,
  fog: CloudFog,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

const TIME_META: Record<TimeOfDay, { label: string; icon: typeof Sun }> = {
  morning: { label: 'Morning', icon: Sun },
  golden: { label: 'Golden', icon: Sunrise },
  dusk: { label: 'Dusk', icon: Moon },
};

/** Crisp Canvas2D minimap rendered from live district roads, landmark roles, active contract target, and player heading. */
function MiniMap({ hud }: { hud: HudSnapshot }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const contractLmId = hud.craftState.activeContract.landmarkId;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const size = 96;
    const scale = size / 220;
    const cx = size * 0.5;
    const cz = size * 0.5;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#141E2B';
    ctx.fillRect(0, 0, size, size);

    // Subtle district blocks
    for (const d of DISTRICTS) {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(
        cx + d.minX * scale,
        cz + d.minZ * scale,
        (d.maxX - d.minX) * scale,
        (d.maxZ - d.minZ) * scale,
      );
    }

    // Road arteries
    ctx.strokeStyle = '#4C5B6E';
    ctx.lineWidth = 5;
    for (const r of ROAD_LINES) {
      ctx.beginPath();
      ctx.moveTo(cx + r * scale, 0);
      ctx.lineTo(cx + r * scale, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, cz + r * scale);
      ctx.lineTo(size, cz + r * scale);
      ctx.stroke();
    }

    // Central park green square
    ctx.fillStyle = 'rgba(92,138,74,0.45)';
    ctx.fillRect(cx - 22 * scale, cz - 22 * scale, 44 * scale, 44 * scale);

    // Landmark pins with role-coded shapes
    for (const lm of LANDMARKS) {
      const lx = cx + lm.x * scale;
      const lz = cz + lm.z * scale;
      const isTarget = lm.id === contractLmId;

      if (isTarget) {
        ctx.strokeStyle = '#FFD166';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(lx, lz, 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = lm.accentHex;
      if (lm.id === 'artisan_workshop') {
        ctx.fillRect(lx - 2.6, lz - 2.6, 5.2, 5.2);
      } else if (lm.id === 'timber_depot') {
        ctx.beginPath();
        ctx.moveTo(lx, lz - 3.3);
        ctx.lineTo(lx + 3.3, lz);
        ctx.lineTo(lx, lz + 3.3);
        ctx.lineTo(lx - 3.3, lz);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(lx, lz, isTarget ? 3 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Compact North label
    ctx.fillStyle = 'rgba(246,243,237,0.68)';
    ctx.font = 'bold 8px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 9);

    // Player chevron
    const px = cx + hud.playerX * scale;
    const pz = cz + hud.playerZ * scale;
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-hud.playerYaw + Math.PI);
    ctx.fillStyle = '#F6F3ED';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(3.8, 3.8);
    ctx.lineTo(0, 1.8);
    ctx.lineTo(-3.8, 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [hud.playerX, hud.playerZ, hud.playerYaw, contractLmId]);

  return (
    <canvas
      ref={canvasRef}
      width={96}
      height={96}
      className="w-18 h-18 sm:w-22 sm:h-22 shrink-0"
      style={{
        borderRadius: '4px',
        border: '1px solid rgba(255,255,255,0.18)',
      }}
      aria-hidden="true"
    />
  );
}

export function GameHud({
  hud,
  showTouchControls,
  graphicsOpen,
  onPause,
  onToggleMute,
  onCycleTime,
  onCycleWeather,
  onToggleGraphics,
  onToggleZone,
  onGoCabin,
  onInteract,
  onJump,
  onVirtualMove,
  onVirtualRun,
  onTouchLook,
}: GameHudProps) {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyKnobRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const lookPointerId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const contract = hud.craftState.activeContract;
  const contractLm = LANDMARKS.find((l) => l.id === contract.landmarkId);
  const contractDist = contractLm
    ? Math.round(Math.hypot(contractLm.x - hud.playerX, contractLm.z - hud.playerZ))
    : 0;
  const hasContractItem = (hud.craftState.inventory[contract.productId] ?? 0) > 0;
  const totalGoods = getTotalGoods(hud.craftState);
  const rank = getCraftsmanRank(hud.craftState.totalRevenue);
  const timeInfo = TIME_META[hud.timeOfDay];
  const TimeIcon = timeInfo.icon;
  const WeatherIcon = WEATHER_ICON_MAP[hud.activeWeather];
  const weatherLabel =
    hud.graphicsSettings.weatherMode === 'auto'
      ? `Auto · ${WEATHER_PRESETS[hud.activeWeather].shortLabel}`
      : WEATHER_PRESETS[hud.activeWeather].shortLabel;
  const fpsColor =
    hud.fps >= 50 ? '#6EE7B7' : hud.fps >= 30 ? '#FFD166' : '#F87171';
  const craftingProduct = PRODUCTS[hud.craftingProductId];

  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    const knob = joyKnobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const maxR = rect.width * 0.36;
    let dx = clientX - (rect.left + rect.width * 0.5);
    let dy = clientY - (rect.top + rect.height * 0.5);
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    onVirtualMove(dx / maxR, -dy / maxR);
  };

  const resetJoystick = () => {
    joyPointerId.current = null;
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    onVirtualMove(0, 0);
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none safe-inset flex flex-col justify-between">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-3">
        {/* Left: Minimap + District + Compact Active Contract Strip */}
        <div className="flex flex-col gap-1.5">
          <div
            className="flex items-center gap-2.5 p-2 pr-3"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '5px',
            }}
          >
            <MiniMap hud={hud} />
            <div className="min-w-[104px]">
              <div
                className="text-[9px] font-semibold uppercase tracking-[0.16em]"
                style={{ color: hud.districtAccent }}
              >
                {rank.title}
              </div>
              <div className="font-display text-lg sm:text-xl leading-tight font-bold tracking-wide text-[#F6F3ED] whitespace-nowrap">
                {hud.districtShort}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#B7C2D0] font-mono-num">
                <Compass className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{hud.compass}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {hud.playerX}, {hud.playerZ}
                </span>
              </div>
            </div>
          </div>

          <div
            className="px-2.5 py-1.5 text-[10px] sm:text-[11px] flex items-center justify-between gap-3"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              borderLeft: `3px solid ${hasContractItem ? '#FFD166' : '#C9742A'}`,
              borderTop: '1px solid rgba(255,255,255,0.1)',
              borderRight: '1px solid rgba(255,255,255,0.1)',
              borderBottom: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '3px',
            }}
            data-testid="hud-contract"
          >
            <div className="flex items-center gap-2 min-w-0 truncate text-[#F6F3ED]">
              <span className="uppercase tracking-[0.12em] text-[#CBA65C] font-semibold shrink-0">
                Order
              </span>
              <span className="font-medium truncate">
                1 {PRODUCTS[contract.productId].shortName} → {contract.buyerName}
              </span>
            </div>
            <span className="font-mono-num text-[#FFD166] shrink-0">
              {contractDist}m · +${contract.bonusPayout}
            </span>
          </div>

          <div
            className="self-start px-2.5 py-1.5"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.84)',
              borderLeft: '3px solid #60A5FA',
              borderTop: '1px solid rgba(255,255,255,0.12)',
              borderRight: '1px solid rgba(255,255,255,0.12)',
              borderBottom: '1px solid rgba(255,255,255,0.12)',
              borderRadius: '4px',
            }}
            data-testid="hud-chunk-streaming"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#93C5FD]">
                Chunk Streaming
              </span>
              <span className="font-mono-num text-[10px] text-[#E2E8F0]">
                ({hud.chunkX}, {hud.chunkZ}) · {hud.distanceMeters}m
              </span>
            </div>
            <div className="text-[10px] text-[#CBD5E1] leading-snug">
              Chalte rhao, duniya khatam nahi hogi!
            </div>
          </div>

          {hud.graphicsSettings.showFps && (
            <div
              className="self-start px-2.5 py-1 flex items-center gap-2 text-[11px] font-mono-num font-semibold"
              style={{
                backgroundColor: 'rgba(16, 24, 36, 0.86)',
                border: '1px solid rgba(255,255,255,0.16)',
                borderRadius: '4px',
              }}
              data-testid="hud-fps"
              aria-label={`Frames per second: ${hud.fps}`}
            >
              <span className="text-[#9EACC0] text-[10px] tracking-wider uppercase">
                FPS
              </span>
              <span style={{ color: fpsColor }}>
                {hud.fps > 0 ? hud.fps : '--'}
              </span>
            </div>
          )}
        </div>

        {/* Right: Resources + Utility Buttons */}
        <div className="flex items-start gap-2 pointer-events-auto">
          <div
            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-right flex items-center gap-2.5 sm:gap-4"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '5px',
            }}
          >
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                Oak
              </div>
              <div className="font-mono-num text-xs sm:text-sm font-medium text-[#F6F3ED]" data-testid="hud-oak">
                {hud.craftState.oak}
              </div>
            </div>
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                Steel
              </div>
              <div className="font-mono-num text-xs sm:text-sm font-medium text-[#F6F3ED]" data-testid="hud-steel">
                {hud.craftState.steel}
              </div>
            </div>
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                Stock
              </div>
              <div className="font-mono-num text-xs sm:text-sm font-medium text-[#F6F3ED]" data-testid="hud-stools">
                {totalGoods}
              </div>
            </div>
            <div className="pl-2.5 sm:pl-3 border-l border-white/12">
              <div className="text-[9px] uppercase tracking-[0.16em] text-[#CBA65C]">
                Capital
              </div>
              <div className="font-mono-num text-xs sm:text-sm font-semibold text-[#F6F3ED]" data-testid="hud-capital">
                ${hud.craftState.capital.toLocaleString()}
              </div>
            </div>
          </div>

          {hud.inAlpineZone && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onGoCabin();
              }}
              aria-label="Enter Cabin Interior"
              title="Enter Cabin Interior"
              data-testid="cabin-button"
              className="h-9 sm:h-10 px-2.5 flex items-center gap-1.5 text-[#FFD166] hover:bg-white/15 cursor-pointer transition-colors"
              style={{
                backgroundColor: 'rgba(16, 24, 36, 0.82)',
                border: '1px solid rgba(255,140,42,0.55)',
                borderRadius: '5px',
              }}
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span className="hidden md:inline text-[11px] font-medium whitespace-nowrap">
                Cabin
              </span>
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleZone();
            }}
            aria-label={hud.inAlpineZone ? 'Return to City Plaza' : 'Visit Alpine Lake'}
            title={hud.inAlpineZone ? 'Return to City Plaza' : 'Visit Alpine Lake'}
            data-testid="zone-jump-button"
            className="h-9 sm:h-10 px-2.5 flex items-center gap-1.5 text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: hud.inAlpineZone
                ? '1px solid rgba(203,166,92,0.5)'
                : '1px solid rgba(96,165,250,0.45)',
              borderRadius: '5px',
            }}
          >
            {hud.inAlpineZone ? (
              <Building2 className="w-4 h-4 text-[#FFD166]" aria-hidden="true" />
            ) : (
              <Mountain className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
            )}
            <span className="hidden md:inline text-[11px] font-medium whitespace-nowrap">
              {hud.inAlpineZone ? 'City' : 'Alpine'}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleWeather();
            }}
            aria-label={`Change weather (current: ${weatherLabel})`}
            title={`Weather: ${weatherLabel} (V)`}
            data-testid="weather-button"
            className="h-9 sm:h-10 px-2.5 flex items-center gap-1.5 text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            <WeatherIcon className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
            <span className="hidden md:inline text-[11px] font-medium whitespace-nowrap">
              {WEATHER_PRESETS[hud.activeWeather].shortLabel}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleTime();
            }}
            aria-label={`Change lighting (current: ${timeInfo.label})`}
            title={`Lighting: ${timeInfo.label} (T)`}
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            <TimeIcon className="w-4 h-4 text-[#FFD166]" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleGraphics();
            }}
            aria-label="Graphics and weather settings"
            aria-expanded={graphicsOpen}
            title="Graphics Settings (G)"
            data-testid="graphics-button"
            className={`w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center cursor-pointer transition-colors ${
              graphicsOpen ? 'text-white' : 'text-[#F4F1EA] hover:bg-white/15'
            }`}
            style={{
              backgroundColor: graphicsOpen
                ? '#C9742A'
                : 'rgba(16, 24, 36, 0.82)',
              border: graphicsOpen
                ? '1px solid #FFD166'
                : '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game"
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.82)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center-bottom context-sensitive Landmark Interaction Prompt, Craft Bar & Feedback Toast */}
      <div className="flex flex-col items-center gap-2 pb-1">
        {hud.toastMessage && (
          <div
            className="px-4 py-1.5 text-xs font-medium text-[#F6F3ED]"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.92)',
              border: '1px solid rgba(203,166,92,0.55)',
              borderRadius: '4px',
            }}
            role="status"
            data-testid="hud-toast"
          >
            {hud.toastMessage}
          </div>
        )}

        {hud.isCrafting && (
          <div
            className="w-68 p-2.5"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.92)',
              border: `1px solid ${craftingProduct.accentHex}`,
              borderRadius: '5px',
            }}
            data-testid="craft-progress"
          >
            <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#F6F3ED] mb-1.5">
              <span>Crafting {craftingProduct.name}</span>
              <span className="font-mono-num">{Math.round(hud.craftProgress * 100)}%</span>
            </div>
            <div className="w-full h-1.5 bg-white/15 overflow-hidden" style={{ borderRadius: '2px' }}>
              <div
                className="h-full"
                style={{
                  width: `${Math.round(hud.craftProgress * 100)}%`,
                  backgroundColor: craftingProduct.accentHex,
                }}
              />
            </div>
            <div className="mt-1 text-[10px] text-[#B7C2D0] text-center">
              Move to cancel (keeps materials)
            </div>
          </div>
        )}

        {hud.nearbyLandmark && !hud.isCrafting && (
          <button
            type="button"
            onClick={onInteract}
            className="pointer-events-auto flex items-center gap-3 px-4 py-2 text-left cursor-pointer transition-colors hover:brightness-110"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.9)',
              border: `1px solid ${hud.nearbyLandmark.accentHex}`,
              borderRadius: '5px',
            }}
          >
            <span
              className="w-7 h-7 flex items-center justify-center font-mono-num text-xs font-bold text-[#141E2B]"
              style={{ backgroundColor: hud.nearbyLandmark.accentHex, borderRadius: '3px' }}
            >
              E
            </span>
            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                {hud.nearbyLandmark.id === contract.landmarkId
                  ? `Active Contract · ${hud.nearbyLandmark.role}`
                  : hud.nearbyLandmark.role}
              </div>
              <div className="text-sm font-semibold text-[#F6F3ED] whitespace-nowrap">
                {hud.nearbyLandmark.name}
              </div>
            </div>
          </button>
        )}

        {!showTouchControls && (
          <div
            className="text-[11px] font-medium text-[#F6F3ED] tracking-wide px-4 py-1"
            style={{
              background:
                'linear-gradient(90deg, rgba(16,24,36,0) 0%, rgba(16,24,36,0.58) 18%, rgba(16,24,36,0.58) 82%, rgba(16,24,36,0) 100%)',
              textShadow: '0 1px 2px rgba(0,0,0,0.65)',
            }}
          >
            WASD Move · Shift Run · Space Jump · Drag Look · T Light · V Weather · G Graphics · E Inspect · Esc Pause
          </div>
        )}
      </div>

      {/* Desktop compact Jump button (bottom-right) */}
      {!showTouchControls && (
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onJump();
          }}
          aria-label="Jump (Space)"
          data-testid="jump-button"
          className="fixed bottom-5 right-5 z-20 pointer-events-auto flex items-center gap-2 px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-[#F6F3ED] hover:bg-white/15 active:scale-95 cursor-pointer transition-all"
          style={{
            backgroundColor: 'rgba(16, 24, 36, 0.84)',
            border: '1px solid rgba(255,255,255,0.22)',
            borderRadius: '6px',
          }}
        >
          <ArrowUp className="w-4 h-4 text-[#FFD166]" aria-hidden="true" />
          <span>Jump</span>
          <span className="font-mono-num text-[10px] text-[#B7C2D0] pl-1 border-l border-white/15">
            Space
          </span>
        </button>
      )}

      {/* Landscape Mobile Controls */}
      {showTouchControls && (
        <>
          <div
            ref={joyBaseRef}
            className="fixed bottom-6 left-6 z-20 w-26 h-26 flex items-center justify-center pointer-events-auto touch-none"
            style={{
              backgroundColor: 'rgba(16,24,36,0.52)',
              border: '1.5px solid rgba(255,255,255,0.28)',
              borderRadius: '9999px',
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              joyPointerId.current = e.pointerId;
              updateJoystick(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (joyPointerId.current === e.pointerId) {
                updateJoystick(e.clientX, e.clientY);
              }
            }}
            onPointerUp={(e) => {
              if (joyPointerId.current === e.pointerId) resetJoystick();
            }}
            onPointerCancel={resetJoystick}
            aria-label="Movement joystick"
          >
            <div
              ref={joyKnobRef}
              className="w-10 h-10"
              style={{
                backgroundColor: 'rgba(244,241,234,0.84)',
                borderRadius: '9999px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
              }}
            />
          </div>

          <div
            className="fixed bottom-6 right-4 z-10 w-44 h-36 pointer-events-auto touch-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              lookPointerId.current = e.pointerId;
              lookLast.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              if (lookPointerId.current !== e.pointerId) return;
              const dx = e.clientX - lookLast.current.x;
              const dy = e.clientY - lookLast.current.y;
              lookLast.current = { x: e.clientX, y: e.clientY };
              onTouchLook(dx, dy);
            }}
            onPointerUp={() => {
              lookPointerId.current = null;
            }}
            onPointerCancel={() => {
              lookPointerId.current = null;
            }}
            aria-label="Camera look area"
          />

          <div className="fixed bottom-7 right-6 z-20 flex flex-col items-end gap-2.5 pointer-events-auto">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onJump();
              }}
              aria-label="Jump"
              data-testid="jump-button-touch"
              className="w-15 h-15 flex flex-col items-center justify-center text-[10px] font-bold uppercase text-[#F6F3ED] active:scale-95 transition-transform touch-none"
              style={{
                backgroundColor: 'rgba(16,24,36,0.8)',
                border: '1.5px solid rgba(255,209,102,0.55)',
                borderRadius: '9999px',
              }}
            >
              <ArrowUp className="w-5 h-5 text-[#FFD166] -mb-0.5" aria-hidden="true" />
              <span>Jump</span>
            </button>
            <div className="flex items-end gap-3">
              <button
                type="button"
                onPointerDown={() => onVirtualRun(true)}
                onPointerUp={() => onVirtualRun(false)}
                onPointerLeave={() => onVirtualRun(false)}
                className="w-12 h-12 flex items-center justify-center text-[11px] font-semibold uppercase text-[#F4F1EA] touch-none"
                style={{
                  backgroundColor: 'rgba(16,24,36,0.72)',
                  border: '1px solid rgba(255,255,255,0.28)',
                  borderRadius: '9999px',
                }}
              >
                Run
              </button>
              <button
                type="button"
                onClick={onInteract}
                disabled={!hud.nearbyLandmark}
                aria-label={hud.nearbyLandmark ? `Interact with ${hud.nearbyLandmark.name}` : 'Interact'}
                className="w-14 h-14 flex items-center justify-center text-white disabled:opacity-35 transition-opacity"
                style={{
                  backgroundColor: hud.nearbyLandmark ? '#C9742A' : 'rgba(16,24,36,0.68)',
                  border: '1.5px solid rgba(255,255,255,0.34)',
                  borderRadius: '9999px',
                }}
              >
                <Hand className="w-6 h-6" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
