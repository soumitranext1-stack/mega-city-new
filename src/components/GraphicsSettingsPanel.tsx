import {
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Gauge,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Sunrise,
  X,
} from 'lucide-react';
import { type QualityPreset, type ResolvedQuality } from '../game/config';
import { type TimeOfDay } from '../game/economy';
import {
  type GraphicsSettings,
  WEATHER_MODE_ORDER,
  WEATHER_PRESETS,
  type WeatherMode,
  type WeatherType,
} from '../game/weather';

interface GraphicsSettingsPanelProps {
  settings: GraphicsSettings;
  activeWeather: WeatherType;
  qualityPreset: QualityPreset;
  resolvedQuality: ResolvedQuality;
  timeOfDay: TimeOfDay;
  fps: number;
  effectiveFogDensity: number;
  onUpdateSettings: (patch: Partial<GraphicsSettings>) => void;
  onResetSettings: () => void;
  onChangeQuality: (preset: QualityPreset) => void;
  onCycleTime: () => void;
  onClose: () => void;
}

const QUALITY_OPTIONS: Array<{ id: QualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
];

const WEATHER_LABELS: Record<WeatherMode, string> = {
  auto: 'Auto',
  clear: 'Clear',
  fog: 'Fog',
  rain: 'Rain',
  snow: 'Snow',
  storm: 'Storm',
};

const WEATHER_ICONS: Record<WeatherMode, typeof Sun> = {
  auto: Sparkles,
  clear: Sun,
  fog: CloudFog,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

const TIME_META: Record<TimeOfDay, { label: string; icon: typeof Sun }> = {
  morning: { label: 'Morning', icon: Sun },
  golden: { label: 'Evening', icon: Sunrise },
  dusk: { label: 'Dusk', icon: Moon },
};

interface SliderRowProps {
  id: string;
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}

function SliderRow({
  id,
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  onChange,
}: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <label htmlFor={id} className="text-[#D4DCE6] font-medium">
          {label}
        </label>
        <span className="font-mono-num text-[#FFD166]">{valueLabel}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 cursor-pointer accent-[#C9742A] bg-white/15 rounded-sm"
      />
    </div>
  );
}

/**
 * Live Graphics & Dynamic Weather control drawer pinned to the top-right perimeter
 * so players can adjust fog, lighting, exposure, bloom, shadows, weather, and FPS live
 * without blocking the center 3D city view. No backdrop-blur over WebGL.
 */
export function GraphicsSettingsPanel({
  settings,
  activeWeather,
  qualityPreset,
  resolvedQuality,
  timeOfDay,
  fps,
  effectiveFogDensity,
  onUpdateSettings,
  onResetSettings,
  onChangeQuality,
  onCycleTime,
  onClose,
}: GraphicsSettingsPanelProps) {
  const timeInfo = TIME_META[timeOfDay];
  const TimeIcon = timeInfo.icon;

  return (
    <aside
      className="fixed top-16 right-3 sm:right-4 z-30 w-72 sm:w-80 max-h-[calc(100vh-5.5rem)] overflow-y-auto pointer-events-auto text-[#F6F3ED]"
      style={{
        backgroundColor: 'rgba(16, 24, 36, 0.94)',
        border: '1px solid rgba(203,166,92,0.42)',
        borderRadius: '6px',
        boxShadow: '0 20px 50px rgba(0,0,0,0.52)',
      }}
      role="region"
      aria-label="Graphics and weather settings"
      data-testid="graphics-settings-panel"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/12">
        <div>
          <h2 className="font-display text-xl font-bold uppercase tracking-wider leading-none">
            Graphics &amp; Weather
          </h2>
          <div className="mt-1 text-[10px] font-mono-num uppercase text-[#9EACC0]">
            Preset: {resolvedQuality} · Fog {(effectiveFogDensity * 1000).toFixed(1)}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close graphics settings"
          className="w-7 h-7 flex items-center justify-center bg-white/8 hover:bg-white/16 text-[#D5DCE4] cursor-pointer transition-colors"
          style={{ borderRadius: '4px' }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Dynamic Weather */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.16em] text-[#CBA65C] font-semibold">
              Dynamic Weather
            </span>
            <span className="text-[10px] font-mono-num text-[#B7C2D0]">
              {settings.weatherMode === 'auto'
                ? `Auto · ${WEATHER_PRESETS[activeWeather].shortLabel}`
                : WEATHER_PRESETS[activeWeather].shortLabel}
            </span>
          </div>
          <div
            className="grid grid-cols-3 gap-1.5"
            role="group"
            aria-label="Select weather mode"
          >
            {WEATHER_MODE_ORDER.map((mode) => {
              const Icon = WEATHER_ICONS[mode];
              const active = settings.weatherMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateSettings({ weatherMode: mode })}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#C9742A] text-white'
                      : 'bg-white/7 text-[#C8D2DE] hover:bg-white/14'
                  }`}
                  style={{ borderRadius: '4px' }}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{WEATHER_LABELS[mode]}</span>
                </button>
              );
            })}
          </div>
          <SliderRow
            id="gfx-weather-intensity"
            label="Weather Intensity"
            valueLabel={`${Math.round(settings.weatherIntensity * 100)}%`}
            min={0.2}
            max={1.5}
            step={0.05}
            value={settings.weatherIntensity}
            onChange={(v) => onUpdateSettings({ weatherIntensity: v })}
          />
        </section>

        {/* Lighting & Fog Sliders */}
        <section className="space-y-2.5 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.16em] text-[#CBA65C] font-semibold">
              Fog &amp; Lighting
            </span>
            <button
              type="button"
              onClick={onCycleTime}
              className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-white/8 hover:bg-white/14 text-[#FFD166] cursor-pointer transition-colors"
              style={{ borderRadius: '4px' }}
            >
              <TimeIcon className="w-3 h-3" aria-hidden="true" />
              <span>{timeInfo.label}</span>
            </button>
          </div>

          <SliderRow
            id="gfx-fog"
            label="Fog Density"
            valueLabel={
              settings.fogDensity <= 0.01
                ? 'Off'
                : `${Math.round(settings.fogDensity * 100)}%`
            }
            min={0}
            max={3}
            step={0.05}
            value={settings.fogDensity}
            onChange={(v) => onUpdateSettings({ fogDensity: v })}
          />
          <SliderRow
            id="gfx-sun"
            label="Sun Light"
            valueLabel={`${Math.round(settings.sunIntensity * 100)}%`}
            min={0.2}
            max={2.2}
            step={0.05}
            value={settings.sunIntensity}
            onChange={(v) => onUpdateSettings({ sunIntensity: v })}
          />
          <SliderRow
            id="gfx-ambient"
            label="Ambient Sky Light"
            valueLabel={`${Math.round(settings.ambientIntensity * 100)}%`}
            min={0.2}
            max={2.0}
            step={0.05}
            value={settings.ambientIntensity}
            onChange={(v) => onUpdateSettings({ ambientIntensity: v })}
          />
          <SliderRow
            id="gfx-exposure"
            label="Brightness (Exposure)"
            valueLabel={settings.exposure.toFixed(2)}
            min={0.5}
            max={1.6}
            step={0.02}
            value={settings.exposure}
            onChange={(v) => onUpdateSettings({ exposure: v })}
          />
          <SliderRow
            id="gfx-bloom"
            label="Bloom Glow"
            valueLabel={
              settings.bloomStrength <= 0.01
                ? 'Off'
                : `${Math.round(settings.bloomStrength * 100)}%`
            }
            min={0}
            max={1.0}
            step={0.02}
            value={settings.bloomStrength}
            onChange={(v) => onUpdateSettings({ bloomStrength: v })}
          />
        </section>

        {/* Toggles: FPS Counter & Shadows */}
        <section className="space-y-2 pt-3 border-t border-white/10">
          <span className="block text-[10px] uppercase tracking-[0.16em] text-[#CBA65C] font-semibold">
            Display &amp; Quality
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={settings.showFps}
              data-testid="toggle-fps"
              onClick={() => onUpdateSettings({ showFps: !settings.showFps })}
              className={`flex items-center justify-between px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                settings.showFps
                  ? 'bg-[#C9742A] text-white'
                  : 'bg-white/7 text-[#D4DCE6] hover:bg-white/14'
              }`}
              style={{ borderRadius: '4px' }}
            >
              <span className="flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                <span>FPS</span>
              </span>
              <span className="font-mono-num text-[10px] uppercase">
                {settings.showFps ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={settings.shadowsEnabled}
              data-testid="toggle-shadows"
              onClick={() =>
                onUpdateSettings({ shadowsEnabled: !settings.shadowsEnabled })
              }
              className={`flex items-center justify-between px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                settings.shadowsEnabled
                  ? 'bg-[#C9742A] text-white'
                  : 'bg-white/7 text-[#D4DCE6] hover:bg-white/14'
              }`}
              style={{ borderRadius: '4px' }}
            >
              <span>Shadows</span>
              <span className="font-mono-num text-[10px] uppercase">
                {settings.shadowsEnabled ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>

          <div
            className="grid grid-cols-4 gap-1 pt-1"
            role="group"
            aria-label="Select graphics quality preset"
          >
            {QUALITY_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={qualityPreset === p.id}
                onClick={() => onChangeQuality(p.id)}
                className={`py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                  qualityPreset === p.id
                    ? 'bg-[#C9742A] text-white'
                    : 'bg-white/7 text-[#C8D2DE] hover:bg-white/14'
                }`}
                style={{ borderRadius: '4px' }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </section>

        {/* Footer Reset */}
        <div className="pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onResetSettings}
            className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium bg-white/7 hover:bg-white/14 text-[#D5DCE4] cursor-pointer transition-colors"
            style={{ borderRadius: '4px' }}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Graphics &amp; Weather</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
