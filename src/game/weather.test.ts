import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blendWeatherParams,
  computeEffectiveFogDensity,
  computeFpsValue,
  computeLightningFlash,
  cycleWeatherMode,
  DEFAULT_GRAPHICS_SETTINGS,
  getWeatherDuration,
  parseGraphicsSettings,
  pickNextWeather,
  WEATHER_ORDER,
  WEATHER_PRESETS,
} from './weather.ts';

test('parseGraphicsSettings returns defaults for null/invalid JSON and clamps out-of-range numbers', () => {
  assert.deepEqual(parseGraphicsSettings(null), DEFAULT_GRAPHICS_SETTINGS);
  assert.deepEqual(parseGraphicsSettings('{bad json'), DEFAULT_GRAPHICS_SETTINGS);

  const clamped = parseGraphicsSettings(
    JSON.stringify({
      fogDensity: 99,
      sunIntensity: -5,
      ambientIntensity: 0.01,
      exposure: 10,
      bloomStrength: -2,
      shadowsEnabled: false,
      showFps: true,
      weatherMode: 'storm',
      weatherIntensity: 8,
    }),
  );
  assert.equal(clamped.fogDensity, 3);
  assert.equal(clamped.sunIntensity, 0.2);
  assert.equal(clamped.ambientIntensity, 0.2);
  assert.equal(clamped.exposure, 1.6);
  assert.equal(clamped.bloomStrength, 0);
  assert.equal(clamped.shadowsEnabled, false);
  assert.equal(clamped.showFps, true);
  assert.equal(clamped.weatherMode, 'storm');
  assert.equal(clamped.weatherIntensity, 1.5);
});

test('parseGraphicsSettings rejects unknown weatherMode safely', () => {
  const parsed = parseGraphicsSettings(JSON.stringify({ weatherMode: 'tornado' }));
  assert.equal(parsed.weatherMode, 'auto');
});

test('pickNextWeather never repeats current weather and spans all weather states', () => {
  for (const current of WEATHER_ORDER) {
    for (let i = 0; i < 20; i++) {
      const next = pickNextWeather(current, i / 20);
      assert.notEqual(next, current);
      assert.ok(WEATHER_ORDER.includes(next));
    }
  }
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    seen.add(pickNextWeather('clear', i / 100));
  }
  assert.equal(seen.size, WEATHER_ORDER.length - 1);
});

test('getWeatherDuration returns bounded duration inside preset range', () => {
  for (const w of WEATHER_ORDER) {
    const p = WEATHER_PRESETS[w];
    assert.equal(getWeatherDuration(w, 0), p.minDurationSec);
    assert.equal(getWeatherDuration(w, 1), p.maxDurationSec);
    const mid = getWeatherDuration(w, 0.5);
    assert.ok(mid >= p.minDurationSec && mid <= p.maxDurationSec);
  }
});

test('cycleWeatherMode wraps cleanly through all modes including auto', () => {
  const seen: string[] = [];
  let mode = cycleWeatherMode('auto') as string;
  assert.equal(mode, 'clear');
  seen.push(mode);
  for (let i = 0; i < 5; i++) {
    mode = cycleWeatherMode(mode as 'auto' | 'clear' | 'fog' | 'rain' | 'snow' | 'storm');
    seen.push(mode);
  }
  assert.equal(seen[seen.length - 1], 'auto');
  assert.equal(new Set(seen).size, 6);
});

test('blendWeatherParams interpolates accurately at endpoints and midpoint', () => {
  const start = blendWeatherParams('clear', 'storm', 0);
  assert.equal(start.rainRate, 0);
  assert.equal(start.fogMultiplier, WEATHER_PRESETS.clear.fogMultiplier);

  const end = blendWeatherParams('clear', 'storm', 1);
  assert.equal(end.rainRate, 1);
  assert.equal(end.fogMultiplier, WEATHER_PRESETS.storm.fogMultiplier);

  const mid = blendWeatherParams('clear', 'storm', 0.5);
  assert.ok(Math.abs(mid.rainRate - 0.5) < 1e-6);
  assert.ok(
    Math.abs(
      mid.fogMultiplier -
        (WEATHER_PRESETS.clear.fogMultiplier + WEATHER_PRESETS.storm.fogMultiplier) * 0.5,
    ) < 1e-6,
  );
});

test('computeEffectiveFogDensity returns 0 when user turns fog off and caps max density', () => {
  assert.equal(computeEffectiveFogDensity(0.002, 3.0, 0), 0);
  const normal = computeEffectiveFogDensity(0.002, 1.0, 1.0);
  assert.ok(Math.abs(normal - 0.002) < 1e-6);
  const foggy = computeEffectiveFogDensity(0.002, 4.0, 2.0);
  assert.ok(foggy > normal);
  assert.equal(computeEffectiveFogDensity(0.05, 5.0, 3.0), 0.032);
});

test('computeFpsValue handles empty, steady, and outlier frame times', () => {
  assert.equal(computeFpsValue([]), 0);
  assert.equal(computeFpsValue([16.666, 16.666, 16.666]), 60);
  assert.equal(computeFpsValue([33.333, 33.333]), 30);
  assert.equal(computeFpsValue([0, -5, 20000, 20]), 50);
  assert.equal(computeFpsValue([2500]), 1);
});

test('computeLightningFlash peaks on strike and decays cleanly to zero', () => {
  assert.equal(computeLightningFlash(-0.1), 0);
  assert.equal(computeLightningFlash(0), 0);
  assert.ok(computeLightningFlash(0.06) > 0.9);
  assert.ok(computeLightningFlash(0.14) < computeLightningFlash(0.2));
  assert.equal(computeLightningFlash(0.7), 0);
});
