export type WeatherType = 'clear' | 'rain' | 'snow' | 'fog' | 'storm';
export type WeatherMode = 'auto' | WeatherType;

export interface GraphicsSettings {
  /** Multiplier on scene exponential fog density (0 = off, 1 = default, 3 = dense). */
  fogDensity: number;
  /** Multiplier on directional sun/moon light intensity. */
  sunIntensity: number;
  /** Multiplier on hemisphere sky/ground ambient fill intensity. */
  ambientIntensity: number;
  /** Film color grade exposure multiplier. */
  exposure: number;
  /** Post-processing bloom pass strength. */
  bloomStrength: number;
  /** Enables or disables sun shadow map rendering. */
  shadowsEnabled: boolean;
  /** Shows or hides the live FPS counter overlay on the HUD. */
  showFps: boolean;
  /** 'auto' cycles dynamically; otherwise locks to the selected weather. */
  weatherMode: WeatherMode;
  /** Intensity multiplier for weather particles and atmospheric tint. */
  weatherIntensity: number;
}

export interface WeatherPresetNumeric {
  fogMultiplier: number;
  sunMultiplier: number;
  hemiMultiplier: number;
  rimMultiplier: number;
  envMultiplier: number;
  exposureMultiplier: number;
  skyTintStrength: number;
  cloudBoost: number;
  overcast: number;
  rainRate: number;
  snowRate: number;
  windSpeed: number;
  lightningChance: number;
  hazeOpacityScale: number;
  windowGlowBoost: number;
  lampGlowBoost: number;
}

export interface WeatherPreset extends WeatherPresetNumeric {
  id: WeatherType;
  label: string;
  shortLabel: string;
  skyTopTint: number;
  skyHorizonTint: number;
  fogTint: number;
  minDurationSec: number;
  maxDurationSec: number;
}

export const GRAPHICS_STORAGE_KEY = 'megacity.graphics.v1';

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  fogDensity: 1.0,
  sunIntensity: 1.0,
  ambientIntensity: 1.0,
  exposure: 0.96,
  bloomStrength: 0.16,
  shadowsEnabled: true,
  showFps: false,
  weatherMode: 'auto',
  weatherIntensity: 1.0,
};

export const WEATHER_ORDER: readonly WeatherType[] = ['clear', 'fog', 'rain', 'snow', 'storm'];
export const WEATHER_MODE_ORDER: readonly WeatherMode[] = ['auto', ...WEATHER_ORDER];

export const WEATHER_PRESETS: Record<WeatherType, WeatherPreset> = {
  clear: {
    id: 'clear',
    label: 'Clear Sky',
    shortLabel: 'Clear',
    skyTopTint: 0x3b6cb8,
    skyHorizonTint: 0xe6c8b8,
    fogTint: 0xd8c8be,
    fogMultiplier: 1.0,
    sunMultiplier: 1.0,
    hemiMultiplier: 1.0,
    rimMultiplier: 1.0,
    envMultiplier: 1.0,
    exposureMultiplier: 1.0,
    skyTintStrength: 0.0,
    cloudBoost: 0.0,
    overcast: 0.0,
    rainRate: 0.0,
    snowRate: 0.0,
    windSpeed: 1.0,
    lightningChance: 0.0,
    hazeOpacityScale: 1.0,
    windowGlowBoost: 0.0,
    lampGlowBoost: 0.0,
    minDurationSec: 42,
    maxDurationSec: 65,
  },
  fog: {
    id: 'fog',
    label: 'Dense Fog',
    shortLabel: 'Fog',
    skyTopTint: 0x6f7f94,
    skyHorizonTint: 0xaab6c4,
    fogTint: 0xb2becb,
    fogMultiplier: 4.8,
    sunMultiplier: 0.52,
    hemiMultiplier: 1.08,
    rimMultiplier: 0.65,
    envMultiplier: 0.62,
    exposureMultiplier: 1.02,
    skyTintStrength: 0.72,
    cloudBoost: 0.45,
    overcast: 0.65,
    rainRate: 0.0,
    snowRate: 0.0,
    windSpeed: 0.7,
    lightningChance: 0.0,
    hazeOpacityScale: 2.35,
    windowGlowBoost: 0.45,
    lampGlowBoost: 1.6,
    minDurationSec: 32,
    maxDurationSec: 50,
  },
  rain: {
    id: 'rain',
    label: 'Light Rain',
    shortLabel: 'Rain',
    skyTopTint: 0x35475e,
    skyHorizonTint: 0x6d7f94,
    fogTint: 0x738498,
    fogMultiplier: 2.6,
    sunMultiplier: 0.42,
    hemiMultiplier: 0.92,
    rimMultiplier: 0.85,
    envMultiplier: 0.55,
    exposureMultiplier: 0.98,
    skyTintStrength: 0.68,
    cloudBoost: 0.62,
    overcast: 0.74,
    rainRate: 0.75,
    snowRate: 0.0,
    windSpeed: 3.4,
    lightningChance: 0.0,
    hazeOpacityScale: 1.45,
    windowGlowBoost: 0.7,
    lampGlowBoost: 2.1,
    minDurationSec: 36,
    maxDurationSec: 56,
  },
  snow: {
    id: 'snow',
    label: 'Snowfall',
    shortLabel: 'Snow',
    skyTopTint: 0x5c7391,
    skyHorizonTint: 0xc2d0e0,
    fogTint: 0xc6d3e2,
    fogMultiplier: 2.9,
    sunMultiplier: 0.62,
    hemiMultiplier: 1.18,
    rimMultiplier: 0.88,
    envMultiplier: 0.82,
    exposureMultiplier: 1.04,
    skyTintStrength: 0.58,
    cloudBoost: 0.55,
    overcast: 0.58,
    rainRate: 0.0,
    snowRate: 0.88,
    windSpeed: 2.2,
    lightningChance: 0.0,
    hazeOpacityScale: 1.55,
    windowGlowBoost: 0.4,
    lampGlowBoost: 1.5,
    minDurationSec: 38,
    maxDurationSec: 58,
  },
  storm: {
    id: 'storm',
    label: 'Thunderstorm',
    shortLabel: 'Storm',
    skyTopTint: 0x1b2433,
    skyHorizonTint: 0x3b495c,
    fogTint: 0x3e4c5e,
    fogMultiplier: 3.5,
    sunMultiplier: 0.24,
    hemiMultiplier: 0.64,
    rimMultiplier: 0.72,
    envMultiplier: 0.36,
    exposureMultiplier: 0.94,
    skyTintStrength: 0.88,
    cloudBoost: 0.9,
    overcast: 0.92,
    rainRate: 1.0,
    snowRate: 0.0,
    windSpeed: 6.2,
    lightningChance: 0.14,
    hazeOpacityScale: 1.7,
    windowGlowBoost: 1.15,
    lampGlowBoost: 3.2,
    minDurationSec: 26,
    maxDurationSec: 44,
  },
};

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function isWeatherMode(v: unknown): v is WeatherMode {
  return typeof v === 'string' && (WEATHER_MODE_ORDER as readonly string[]).includes(v);
}

/** Parses and validates persisted graphics settings, falling back safely on bad data. */
export function parseGraphicsSettings(raw: string | null): GraphicsSettings {
  if (!raw) return { ...DEFAULT_GRAPHICS_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof GraphicsSettings, unknown>>;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_GRAPHICS_SETTINGS };
    return {
      fogDensity: clamp(parsed.fogDensity as number, 0, 3, DEFAULT_GRAPHICS_SETTINGS.fogDensity),
      sunIntensity: clamp(parsed.sunIntensity as number, 0.2, 2.2, DEFAULT_GRAPHICS_SETTINGS.sunIntensity),
      ambientIntensity: clamp(parsed.ambientIntensity as number, 0.2, 2.0, DEFAULT_GRAPHICS_SETTINGS.ambientIntensity),
      exposure: clamp(parsed.exposure as number, 0.5, 1.6, DEFAULT_GRAPHICS_SETTINGS.exposure),
      bloomStrength: clamp(parsed.bloomStrength as number, 0, 1.0, DEFAULT_GRAPHICS_SETTINGS.bloomStrength),
      shadowsEnabled:
        typeof parsed.shadowsEnabled === 'boolean'
          ? parsed.shadowsEnabled
          : DEFAULT_GRAPHICS_SETTINGS.shadowsEnabled,
      showFps:
        typeof parsed.showFps === 'boolean'
          ? parsed.showFps
          : DEFAULT_GRAPHICS_SETTINGS.showFps,
      weatherMode: isWeatherMode(parsed.weatherMode)
        ? parsed.weatherMode
        : DEFAULT_GRAPHICS_SETTINGS.weatherMode,
      weatherIntensity: clamp(
        parsed.weatherIntensity as number,
        0.2,
        1.5,
        DEFAULT_GRAPHICS_SETTINGS.weatherIntensity,
      ),
    };
  } catch {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
}

/** Picks the next weather in the auto cycle, avoiding repeating the current state. */
export function pickNextWeather(current: WeatherType, rng: number): WeatherType {
  const safeRng = Math.max(0, Math.min(0.999999, Number.isFinite(rng) ? rng : 0));
  const candidates = WEATHER_ORDER.filter((w) => w !== current);
  // Subtle natural weighting favoring clear & light precipitation over constant storms
  const weights: Record<WeatherType, number> = {
    clear: 0.34,
    snow: 0.22,
    rain: 0.2,
    fog: 0.14,
    storm: 0.1,
  };
  let total = 0;
  for (const c of candidates) total += weights[c];
  let acc = 0;
  const target = safeRng * total;
  for (const c of candidates) {
    acc += weights[c];
    if (target <= acc) return c;
  }
  return candidates[candidates.length - 1];
}

/** Returns duration in seconds for a weather phase given a uniform random value in [0, 1]. */
export function getWeatherDuration(weather: WeatherType, rng: number): number {
  const p = WEATHER_PRESETS[weather];
  const r = Math.max(0, Math.min(1, Number.isFinite(rng) ? rng : 0.5));
  return p.minDurationSec + (p.maxDurationSec - p.minDurationSec) * r;
}

/** Smoothly cycles WeatherMode forward: auto -> clear -> fog -> rain -> snow -> storm -> auto. */
export function cycleWeatherMode(current: WeatherMode): WeatherMode {
  const idx = WEATHER_MODE_ORDER.indexOf(current);
  return WEATHER_MODE_ORDER[(idx + 1) % WEATHER_MODE_ORDER.length];
}

/** Smoothly interpolates numeric weather parameters between two weather presets. */
export function blendWeatherParams(
  from: WeatherType,
  to: WeatherType,
  alpha: number,
): WeatherPresetNumeric {
  const t = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  const a = WEATHER_PRESETS[from];
  const b = WEATHER_PRESETS[to];
  const lerp = (x: number, y: number) => x + (y - x) * t;
  return {
    fogMultiplier: lerp(a.fogMultiplier, b.fogMultiplier),
    sunMultiplier: lerp(a.sunMultiplier, b.sunMultiplier),
    hemiMultiplier: lerp(a.hemiMultiplier, b.hemiMultiplier),
    rimMultiplier: lerp(a.rimMultiplier, b.rimMultiplier),
    envMultiplier: lerp(a.envMultiplier, b.envMultiplier),
    exposureMultiplier: lerp(a.exposureMultiplier, b.exposureMultiplier),
    skyTintStrength: lerp(a.skyTintStrength, b.skyTintStrength),
    cloudBoost: lerp(a.cloudBoost, b.cloudBoost),
    overcast: lerp(a.overcast, b.overcast),
    rainRate: lerp(a.rainRate, b.rainRate),
    snowRate: lerp(a.snowRate, b.snowRate),
    windSpeed: lerp(a.windSpeed, b.windSpeed),
    lightningChance: lerp(a.lightningChance, b.lightningChance),
    hazeOpacityScale: lerp(a.hazeOpacityScale, b.hazeOpacityScale),
    windowGlowBoost: lerp(a.windowGlowBoost, b.windowGlowBoost),
    lampGlowBoost: lerp(a.lampGlowBoost, b.lampGlowBoost),
  };
}

/** Computes effective Three.js FogExp2 density from base quality fog, weather multiplier, and user slider. */
export function computeEffectiveFogDensity(
  baseFogDensity: number,
  weatherFogMultiplier: number,
  userFogMultiplier: number,
): number {
  const user = Math.max(0, Math.min(3, Number.isFinite(userFogMultiplier) ? userFogMultiplier : 1));
  if (user <= 0.001) return 0;
  const base = Math.max(0, baseFogDensity);
  const weather = Math.max(0.2, weatherFogMultiplier);
  return Math.min(0.032, base * weather * user);
}

/** Computes a crisp smoothed FPS integer from recent frame-time samples (in ms). */
export function computeFpsValue(frameTimesMs: ArrayLike<number>): number {
  if (frameTimesMs.length === 0) return 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < frameTimesMs.length; i++) {
    const ms = frameTimesMs[i];
    if (Number.isFinite(ms) && ms >= 2 && ms <= 15000) {
      sum += ms;
      count++;
    }
  }
  if (count === 0) return 0;
  const avgMs = sum / count;
  return Math.max(1, Math.min(240, Math.round(1000 / avgMs)));
}

/** Realistic double-pulse storm lightning flash brightness curve (timer in seconds since strike). */
export function computeLightningFlash(elapsedSinceStrike: number): number {
  if (elapsedSinceStrike < 0 || elapsedSinceStrike > 0.65) return 0;
  if (elapsedSinceStrike < 0.06) return elapsedSinceStrike / 0.06;
  if (elapsedSinceStrike < 0.14) return 1.0 - ((elapsedSinceStrike - 0.06) / 0.08) * 0.72;
  if (elapsedSinceStrike < 0.2) return 0.28 + ((elapsedSinceStrike - 0.14) / 0.06) * 0.58;
  const decay = (elapsedSinceStrike - 0.2) / 0.45;
  return Math.max(0, 0.86 * (1 - decay) * (1 - decay));
}
