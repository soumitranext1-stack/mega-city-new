import * as THREE from 'three';

function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.35, 'rgba(240, 248, 255, 0.85)');
    grad.addColorStop(0.7, 'rgba(215, 230, 248, 0.25)');
    grad.addColorStop(1.0, 'rgba(200, 220, 245, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface WeatherParticleSystem {
  group: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    rainAmount: number,
    snowAmount: number,
    windSpeed: number,
  ) => void;
  dispose: () => void;
}

const BOX_W = 42;
const BOX_H = 26;
const BOX_D = 42;

/**
 * Single-draw-call camera-wrapped rain streaks (LineSegments) and drifting snowflakes (Points).
 * Zero per-frame allocations; wraps seamlessly around the camera across the entire city.
 */
export function createWeatherParticleSystem(
  rainCount = 1600,
  snowCount = 1200,
): WeatherParticleSystem {
  const group = new THREE.Group();
  group.name = 'dynamic_weather_particles';

  // --- Rain Streaks (LineSegments) ---
  const rainBaseX = new Float32Array(rainCount);
  const rainBaseY = new Float32Array(rainCount);
  const rainBaseZ = new Float32Array(rainCount);
  const rainSpeed = new Float32Array(rainCount);
  const rainLen = new Float32Array(rainCount);
  const rainPos = new Float32Array(rainCount * 2 * 3);

  for (let i = 0; i < rainCount; i++) {
    rainBaseX[i] = (Math.random() - 0.5) * BOX_W;
    rainBaseY[i] = Math.random() * BOX_H;
    rainBaseZ[i] = (Math.random() - 0.5) * BOX_D;
    rainSpeed[i] = 22 + Math.random() * 12;
    rainLen[i] = 1.15 + Math.random() * 0.8;
  }

  const rainGeo = new THREE.BufferGeometry();
  const rainAttr = new THREE.BufferAttribute(rainPos, 3);
  rainAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainAttr);

  const rainMat = new THREE.LineBasicMaterial({
    color: 0xdcebff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  rainLines.renderOrder = 6;
  group.add(rainLines);

  // --- Snowflakes (Points) ---
  const snowBaseX = new Float32Array(snowCount);
  const snowBaseY = new Float32Array(snowCount);
  const snowBaseZ = new Float32Array(snowCount);
  const snowFallSpeed = new Float32Array(snowCount);
  const snowPhase = new Float32Array(snowCount);
  const snowPos = new Float32Array(snowCount * 3);

  for (let i = 0; i < snowCount; i++) {
    snowBaseX[i] = (Math.random() - 0.5) * BOX_W;
    snowBaseY[i] = Math.random() * BOX_H;
    snowBaseZ[i] = (Math.random() - 0.5) * BOX_D;
    snowFallSpeed[i] = 1.7 + Math.random() * 1.4;
    snowPhase[i] = Math.random() * Math.PI * 2;
  }

  const snowGeo = new THREE.BufferGeometry();
  const snowAttr = new THREE.BufferAttribute(snowPos, 3);
  snowAttr.setUsage(THREE.DynamicDrawUsage);
  snowGeo.setAttribute('position', snowAttr);

  const snowTex = createSnowflakeTexture();
  const snowMat = new THREE.PointsMaterial({
    map: snowTex,
    color: 0xf8fbff,
    size: 0.48,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.visible = false;
  snowPoints.renderOrder = 6;
  group.add(snowPoints);

  const wrap = (v: number, span: number): number => {
    const half = span * 0.5;
    let r = (v + half) % span;
    if (r < 0) r += span;
    return r - half;
  };

  return {
    group,
    update: (dt, elapsed, cameraPos, rainAmount, snowAmount, windSpeed) => {
      const clampedRain = Math.max(0, Math.min(1.5, rainAmount));
      const clampedSnow = Math.max(0, Math.min(1.5, snowAmount));

      // --- Update Rain ---
      if (clampedRain > 0.02) {
        rainLines.visible = true;
        const activeRain = Math.min(rainCount, Math.max(120, Math.floor(rainCount * Math.min(1, clampedRain))));
        rainGeo.setDrawRange(0, activeRain * 2);
        rainMat.opacity = Math.min(0.84, 0.36 + clampedRain * 0.38);

        const windX = windSpeed * 0.9;
        const windZ = windSpeed * 0.38;
        const baseYMin = Math.max(-2, cameraPos.y - 8);

        for (let i = 0; i < activeRain; i++) {
          const spd = rainSpeed[i];
          rainBaseX[i] = wrap(rainBaseX[i] + windX * dt - cameraPos.x, BOX_W) + cameraPos.x;
          rainBaseZ[i] = wrap(rainBaseZ[i] + windZ * dt - cameraPos.z, BOX_D) + cameraPos.z;
          rainBaseY[i] -= spd * dt;
          if (rainBaseY[i] < baseYMin) {
            rainBaseY[i] = baseYMin + BOX_H - (baseYMin - rainBaseY[i]) % BOX_H;
          } else if (rainBaseY[i] > baseYMin + BOX_H) {
            rainBaseY[i] = baseYMin + (rainBaseY[i] - baseYMin) % BOX_H;
          }

          const x = rainBaseX[i];
          const y = rainBaseY[i];
          const z = rainBaseZ[i];
          const l = rainLen[i] * (0.85 + Math.min(0.8, clampedRain * 0.45));
          const sx = windX * 0.055 * l;
          const sz = windZ * 0.055 * l;
          const off = i * 6;
          rainPos[off] = x;
          rainPos[off + 1] = y;
          rainPos[off + 2] = z;
          rainPos[off + 3] = x - sx;
          rainPos[off + 4] = y + l;
          rainPos[off + 5] = z - sz;
        }
        rainAttr.needsUpdate = true;
      } else {
        rainLines.visible = false;
        rainMat.opacity = 0;
      }

      // --- Update Snow ---
      if (clampedSnow > 0.02) {
        snowPoints.visible = true;
        const activeSnow = Math.min(snowCount, Math.max(90, Math.floor(snowCount * Math.min(1, clampedSnow))));
        snowGeo.setDrawRange(0, activeSnow);
        snowMat.opacity = Math.min(0.92, 0.25 + clampedSnow * 0.56);

        const baseYMin = Math.max(-2, cameraPos.y - 6);
        for (let i = 0; i < activeSnow; i++) {
          const ph = snowPhase[i];
          const swayX = Math.sin(elapsed * 0.9 + ph) * 1.15 + windSpeed * 0.55;
          const swayZ = Math.cos(elapsed * 0.72 + ph * 1.3) * 0.95 + windSpeed * 0.22;
          snowBaseX[i] = wrap(snowBaseX[i] + swayX * dt - cameraPos.x, BOX_W) + cameraPos.x;
          snowBaseZ[i] = wrap(snowBaseZ[i] + swayZ * dt - cameraPos.z, BOX_D) + cameraPos.z;
          snowBaseY[i] -= snowFallSpeed[i] * dt;
          if (snowBaseY[i] < baseYMin) {
            snowBaseY[i] = baseYMin + BOX_H;
          } else if (snowBaseY[i] > baseYMin + BOX_H) {
            snowBaseY[i] = baseYMin + (snowBaseY[i] - baseYMin) % BOX_H;
          }

          const off = i * 3;
          snowPos[off] = snowBaseX[i];
          snowPos[off + 1] = snowBaseY[i];
          snowPos[off + 2] = snowBaseZ[i];
        }
        snowAttr.needsUpdate = true;
      } else {
        snowPoints.visible = false;
        snowMat.opacity = 0;
      }
    },
    dispose: () => {
      rainGeo.dispose();
      rainMat.dispose();
      snowGeo.dispose();
      snowMat.dispose();
      snowTex.dispose();
    },
  };
}
