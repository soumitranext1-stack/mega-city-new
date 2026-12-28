/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { DefaultLoadingManager } from 'three';
import { GameHud } from './components/GameHud';
import { GraphicsSettingsPanel } from './components/GraphicsSettingsPanel';
import { LandmarkModal } from './components/LandmarkModal';
import { PauseModal } from './components/PauseModal';
import { RotateOverlay } from './components/RotateOverlay';
import { TitleOverlay } from './components/TitleOverlay';
import { type LandmarkDef, type QualityPreset } from './game/config';
import { createInitialCraftState } from './game/economy';
import { type HudSnapshot, MegaCityEngine } from './game/engine';
import { DEFAULT_GRAPHICS_SETTINGS } from './game/weather';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  districtName: 'Central Park & Civic Plaza',
  districtShort: 'Civic Plaza',
  districtAccent: '#C5A25D',
  compass: 'N',
  playerX: 0,
  playerZ: 27,
  playerYaw: Math.PI,
  speed: 0,
  running: false,
  nearbyLandmark: null,
  activeChunks: 9,
  resolvedQuality: 'balanced',
  qualityPreset: 'auto',
  muted: false,
  isSoftwareGl: false,
  webglLost: false,
  craftState: createInitialCraftState(),
  isCrafting: false,
  craftingProductId: 'stool',
  craftProgress: 0,
  timeOfDay: 'morning',
  toastMessage: null,
  graphicsSettings: DEFAULT_GRAPHICS_SETTINGS,
  activeWeather: 'clear',
  fps: 0,
  effectiveFogDensity: 0.0019,
  chunkX: 0,
  chunkZ: 0,
  streamedAlpineChunks: 0,
  distanceMeters: 27,
  inAlpineZone: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MegaCityEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [activeLandmark, setActiveLandmark] = useState<LandmarkDef | null>(null);
  const [graphicsOpen, setGraphicsOpen] = useState(false);
  const [forceTouch, setForceTouch] = useState(false);
  const [isTouchViewport, setIsTouchViewport] = useState(false);
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [assets, setAssets] = useState({ done: 0, total: 0, failed: 0 });

  useEffect(() => {
    let failed = 0;
    DefaultLoadingManager.onProgress = (_url, done, total) => setAssets({ done, total, failed });
    DefaultLoadingManager.onError = (url) => {
      failed += 1;
      console.warn('Asset failed to load:', url);
      setAssets((s) => ({ ...s, failed }));
    };
  }, []);

  // Detect touch capability and portrait orientation (landscape-first enforcement)
  useEffect(() => {
    const checkViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      setIsTouchViewport(coarse);
      setIsPortraitMobile(h > w && w <= 900);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  // Mount Three.js engine after first painted frame so the loading screen shows instantly
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';
    const viewParam = params.get('view');
    const initialView: 'city' | 'alpine' | 'cabin' =
      viewParam === 'cabin' ? 'cabin' : viewParam === 'alpine' ? 'alpine' : 'city';

    let engine: MegaCityEngine | null = null;
    let cancelled = false;
    let timerId = 0;

    const rafId = requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        try {
          engine = new MegaCityEngine(mount, {
            autostart,
            initialView,
            onHudUpdate: (snap) => setHud(snap),
            onInteractLandmark: (lm) => {
              setActiveLandmark(lm);
              document.body.dataset.lastInteraction = lm.id;
            },
            onReady: () => {
              if (!cancelled) setLoading(false);
            },
          });
          engineRef.current = engine;
        } catch (err) {
          setLoading(false);
          setBootError(err instanceof Error ? err.message : 'Unable to start 3D graphics engine.');
        }
      }, 0);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Global keyboard shortcuts (Enter/Space on Title, Esc/P for Pause, M for Mute, T for Lighting)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (hud.phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        engine.setPhase('playing');
        return;
      }
      if (activeLandmark && (e.code === 'Escape' || e.code === 'Enter')) {
        e.preventDefault();
        setActiveLandmark(null);
        return;
      }
      if (graphicsOpen && e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        setGraphicsOpen(false);
        return;
      }
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        if (hud.phase === 'playing') {
          setGraphicsOpen(false);
          engine.setPhase('paused');
        } else if (hud.phase === 'paused') {
          engine.setPhase('playing');
        }
      }
      if (e.code === 'KeyM' && !e.repeat) {
        engine.setMuted(!hud.muted);
      }
      if (e.code === 'KeyT' && !e.repeat && hud.phase === 'playing') {
        engine.cycleTimeOfDay();
      }
      if (e.code === 'KeyV' && !e.repeat && hud.phase === 'playing') {
        engine.cycleWeatherMode();
      }
      if (e.code === 'KeyG' && !e.repeat && hud.phase === 'playing') {
        setGraphicsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.phase, hud.muted, activeLandmark, graphicsOpen]);

  const showTouchControls = forceTouch || isTouchViewport;

  const handleChangeQuality = (preset: QualityPreset) => {
    engineRef.current?.applyQualityPreset(preset);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#101824]">
      {/* Isolated WebGL canvas mount outside React HUD reconciliation */}
      <div ref={mountRef} className="w-full h-full" />

      {hud.webglLost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 text-center text-[#F4F1EA]"
          style={{ backgroundColor: '#101824' }}
          role="alert"
        >
          <div className="max-w-sm">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wider">
              Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-[#B8C4D2]">
              Your browser temporarily reclaimed WebGL memory. Reload the page if the city does not restore automatically.
            </p>
          </div>
        </div>
      )}

      {bootError && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 text-center text-[#F4F1EA]"
          style={{ backgroundColor: '#101824' }}
          role="alert"
        >
          <div className="max-w-sm">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wider">
              3D View Unavailable
            </h2>
            <p className="mt-2 text-sm text-[#B8C4D2]">{bootError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-5 py-2.5 bg-[#C9742A] hover:bg-[#D98338] text-[#FBF9F5] text-sm font-semibold uppercase tracking-wide cursor-pointer"
              style={{ borderRadius: '4px' }}
            >
              Reload Preview
            </button>
          </div>
        </div>
      )}

      {!bootError && loading && (
        <div
          className="fixed inset-0 z-40 flex flex-col items-center justify-center p-6 text-center text-[#F4F1EA]"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, #1d2d46 0%, #101824 68%, #0a1019 100%)',
          }}
          role="status"
          aria-live="polite"
        >
          <div className="font-display text-5xl sm:text-6xl font-bold tracking-wider uppercase text-[#FBF9F5]">
            MEGA CITY
          </div>
          <p className="mt-2 text-xs sm:text-sm uppercase tracking-[0.28em] text-[#C5A25D]">
            Loading World &amp; Vehicles...
          </p>
          <div className="mt-6 h-1 w-56 overflow-hidden bg-white/10" style={{ borderRadius: '999px' }}>
            <div className="h-full w-2/3 animate-pulse bg-[#C9742A]" />
          </div>
        </div>
      )}

      {!bootError && assets.total > 0 && (assets.done < assets.total || assets.failed > 0) && (
        <div className="pointer-events-none fixed bottom-2 left-2 z-50 rounded bg-black/70 px-3 py-1 text-xs text-white">
          {assets.done < assets.total ? `Assets ${assets.done}/${assets.total}` : ''}
          {assets.failed > 0 ? ` · ${assets.failed} file load nahi hui` : ''}
        </div>
      )}

      {!bootError && !loading && hud.phase === 'title' && (
        <TitleOverlay
          qualityPreset={hud.qualityPreset}
          onStart={() => engineRef.current?.setPhase('playing')}
          onChangeQuality={handleChangeQuality}
        />
      )}

      {hud.phase === 'playing' && (
        <GameHud
          hud={hud}
          showTouchControls={showTouchControls}
          graphicsOpen={graphicsOpen}
          onPause={() => {
            setGraphicsOpen(false);
            engineRef.current?.setPhase('paused');
          }}
          onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
          onCycleTime={() => engineRef.current?.cycleTimeOfDay()}
          onCycleWeather={() => engineRef.current?.cycleWeatherMode()}
          onToggleGraphics={() => setGraphicsOpen((v) => !v)}
          onToggleZone={() => {
            if (hud.inAlpineZone) engineRef.current?.teleportToCity();
            else engineRef.current?.teleportToAlpine();
          }}
          onGoCabin={() => engineRef.current?.teleportToCabin()}
          onInteract={() => engineRef.current?.triggerInteract()}
          onJump={() => engineRef.current?.triggerJump()}
          onVirtualMove={(x, y) => engineRef.current?.setVirtualMove(x, y)}
          onVirtualRun={(run) => engineRef.current?.setVirtualRun(run)}
          onTouchLook={(dx, dy) => engineRef.current?.applyTouchLookDelta(dx, dy)}
        />
      )}

      {hud.phase === 'playing' && graphicsOpen && (
        <GraphicsSettingsPanel
          settings={hud.graphicsSettings}
          activeWeather={hud.activeWeather}
          qualityPreset={hud.qualityPreset}
          resolvedQuality={hud.resolvedQuality}
          timeOfDay={hud.timeOfDay}
          fps={hud.fps}
          effectiveFogDensity={hud.effectiveFogDensity}
          onUpdateSettings={(patch) => engineRef.current?.updateGraphicsSettings(patch)}
          onResetSettings={() => engineRef.current?.resetGraphicsSettings()}
          onChangeQuality={handleChangeQuality}
          onCycleTime={() => engineRef.current?.cycleTimeOfDay()}
          onClose={() => setGraphicsOpen(false)}
        />
      )}

      {hud.phase === 'playing' && activeLandmark && (
        <LandmarkModal
          landmark={activeLandmark}
          craftState={hud.craftState}
          onGatherOak={(src) => engineRef.current?.gatherOakAction(src)}
          onGatherSteel={(src) => engineRef.current?.gatherSteelAction(src)}
          onCraftProduct={(pid) => engineRef.current?.startCraftProductAction(pid)}
          onSellProduct={(pid, buyer) => engineRef.current?.sellProductAction(pid, buyer)}
          onFulfillContract={(lmId) => engineRef.current?.fulfillContractAction(lmId)}
          onPurchaseUpgrade={(uid) => engineRef.current?.purchaseUpgradeAction(uid)}
          onClose={() => setActiveLandmark(null)}
        />
      )}

      {hud.phase === 'paused' && (
        <PauseModal
          qualityPreset={hud.qualityPreset}
          resolvedQuality={hud.resolvedQuality}
          timeOfDay={hud.timeOfDay}
          weatherMode={hud.graphicsSettings.weatherMode}
          showFps={hud.graphicsSettings.showFps}
          muted={hud.muted}
          showTouchControls={forceTouch}
          onResume={() => engineRef.current?.setPhase('playing')}
          onChangeQuality={handleChangeQuality}
          onChangeWeather={(mode) => engineRef.current?.setWeatherMode(mode)}
          onToggleFps={() => engineRef.current?.toggleFpsOverlay()}
          onOpenGraphics={() => {
            engineRef.current?.setPhase('playing');
            setGraphicsOpen(true);
          }}
          onCycleTime={() => engineRef.current?.cycleTimeOfDay()}
          onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
          onToggleTouchControls={() => setForceTouch((v) => !v)}
          onResetPosition={() => {
            engineRef.current?.resetPlayerPosition();
            engineRef.current?.setPhase('playing');
          }}
          onGoAlpine={() => {
            engineRef.current?.teleportToAlpine();
            engineRef.current?.setPhase('playing');
          }}
          onResetProgress={() => {
            engineRef.current?.resetProgress();
            engineRef.current?.setPhase('playing');
          }}
          onReturnTitle={() => {
            setActiveLandmark(null);
            setGraphicsOpen(false);
            engineRef.current?.resetPlayerPosition();
            engineRef.current?.setPhase('title');
          }}
        />
      )}

      {isPortraitMobile && <RotateOverlay />}
    </div>
  );
}
