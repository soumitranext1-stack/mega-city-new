/**
 * Pure deterministic math for the infinite Alpine terrain, ridged mountain peaks,
 * lakeside basin, slope-based biome weights, and endless chunk streaming grid.
 * Zero Three.js / DOM imports so Node unit tests run directly.
 */

export const ALPINE_CONFIG = {
  /** Mega City flat square plateau half-extent (city roads/buildings sit inside ±244). */
  cityHalfExtent: 244,
  /** Width of smooth blend from city plateau into rolling foothills/mountains. */
  cityBlendWidth: 46,
  /** World water level for the hero Alpine Lake & shoreline wet-stone band. */
  waterLevel: -1.6,
  /** Center and radii of the hero Alpine Lake framing the northern valley. */
  lakeCenterX: 0,
  lakeCenterZ: -332,
  lakeRadiusX: 60,
  lakeRadiusZ: 44,
  /** Waterfall impact zone on the north shore directly beneath the vertical cliff. */
  waterfallX: -12,
  waterfallZ: -372,
  /** Infinite procedural chunk streaming cell size (meters). */
  chunkSize: 80,
  /** Number of infinite terrain chunks streamed outward around the player (radius 3 => 7x7 grid). */
  streamRadius: 3,
} as const;

export interface SurfaceWeights {
  snow: number;
  rock: number;
  moss: number;
  grass: number;
  wetStone: number;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D hash in [0, 1). */
export function alpineHash2(x: number, y: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);
}

/** Smooth 2D value noise in [0, 1]. */
export function alpineNoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = alpineHash2(ix, iy);
  const b = alpineHash2(ix + 1, iy);
  const c = alpineHash2(ix, iy + 1);
  const d = alpineHash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Soft fractal Brownian motion in [0, 1] for rolling hills and gullies. */
export function alpineFbm2(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * alpineNoise2(x * freq, y * freq);
    norm += amp;
    // Slight domain rotation reduces axis-aligned grid artifacts
    const nx = x * 0.866 - y * 0.5;
    const ny = x * 0.5 + y * 0.866;
    x = nx;
    y = ny;
    amp *= 0.5;
    freq *= 2.04;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Ridged multifractal noise in [0, 1] producing sharp alpine ridges, crests, and V-shaped gullies
 * rather than smooth rounded bumps.
 */
export function ridgedFbm2(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.55;
  let weight = 1.0;
  let norm = 0;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    let n = alpineNoise2(x * freq, y * freq);
    // Sharp crease at 0.5 -> inverted ridge peak
    n = 1.0 - Math.abs(n * 2.0 - 1.0);
    n = n * n;
    n *= weight;
    weight = Math.max(0.18, Math.min(1.0, n * 1.85));
    sum += n * amp;
    norm += amp;
    const nx = x * 0.8 - y * 0.6;
    const ny = x * 0.6 + y * 0.8;
    x = nx;
    y = ny;
    amp *= 0.48;
    freq *= 2.11;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Samples deterministic infinite alpine terrain height at any world (x, z).
 * - Flat city plateau inside Mega City (|x|, |z| <= 244)
 * - Hero Alpine Lake basin carved smoothly below WATER_LEVEL north of the city
 * - Soft fractal foothills blending into dramatic sharp ridged mountain peaks infinitely outward
 */
export function sampleAlpineHeight(x: number, z: number): {
  height: number;
  ridge: number;
  inLake: boolean;
} {
  const half = ALPINE_CONFIG.cityHalfExtent;
  const blend = ALPINE_CONFIG.cityBlendWidth;

  // Distance outside the square Mega City plateau
  const edgeDx = Math.max(0, Math.abs(x) - half);
  const edgeDz = Math.max(0, Math.abs(z) - half);
  const cityDist = Math.hypot(edgeDx, edgeDz);
  if (cityDist <= 0.001) {
    return { height: 0, ridge: 0, inLake: false };
  }
  const cityMask = smoothstep(0, blend, cityDist);

  // Soft fractal rolling hills + micro gully erosion
  const hills = alpineFbm2(x * 0.0055 + 4.2, z * 0.0055 - 2.7, 4);
  const gullies = Math.abs(alpineFbm2(x * 0.019 - 7.1, z * 0.019 + 3.5, 3) - 0.5) * 2.0;

  // Sharp ridged multifractal mountain peaks
  const ridge = ridgedFbm2(x * 0.0038 + 11.3, z * 0.0038 + 6.9, 5);
  const ridgeDetail = ridgedFbm2(x * 0.014 - 3.4, z * 0.014 + 9.2, 3);

  // Mountain amplitude grows nicely past the foothills into dramatic infinite alpine ranges
  const mountainRamp = smoothstep(35, 195, cityDist);
  let h =
    (hills - 0.34) * 18.0 +
    Math.pow(ridge, 1.35) * (24.0 + mountainRamp * 72.0) +
    ridgeDetail * (4.0 + mountainRamp * 12.0) -
    (1.0 - gullies) * (3.5 + mountainRamp * 8.0);

  // Hero northern alpine valley & lake basin (x ~ 0, z ~ -332)
  const ldx = (x - ALPINE_CONFIG.lakeCenterX) / ALPINE_CONFIG.lakeRadiusX;
  const ldz = (z - ALPINE_CONFIG.lakeCenterZ) / ALPINE_CONFIG.lakeRadiusZ;
  const shoreWarp = (alpineFbm2(x * 0.032 + 2.1, z * 0.032 - 5.4, 3) - 0.5) * 0.24;
  const lakeEllip = Math.hypot(ldx, ldz) + shoreWarp;

  let inLake = false;
  if (lakeEllip < 1.65) {
    // Flatten gentle grassy meadow & shoreline around the lake so cabin/dock/trees ground cleanly
    const meadowMask = 1.0 - smoothstep(0.92, 1.65, lakeEllip);
    const meadowHeight = 1.4 + (hills - 0.5) * 2.8;
    h = h * (1.0 - meadowMask) + meadowHeight * meadowMask;

    // Carve lake bowl down to -6.8m below waterline (-1.6m)
    if (lakeEllip < 1.08) {
      const bowl = 1.0 - smoothstep(0.28, 1.08, lakeEllip);
      const bedNoise = (alpineFbm2(x * 0.08, z * 0.08, 3) - 0.5) * 1.1;
      const bedY = ALPINE_CONFIG.waterLevel - 0.4 - bowl * 4.8 + bedNoise * (0.4 + bowl * 0.6);
      const carveT = 1.0 - smoothstep(0.84, 1.08, lakeEllip);
      h = h * (1.0 - carveT) + bedY * carveT;
      if (h < ALPINE_CONFIG.waterLevel) inLake = true;
    }
  }

  // Raised alpine cliff shelf behind the north waterfall edge (z < -374), low enough for ridged peaks to soar behind it!
  if (z < -362 && Math.abs(x + 12) < 92) {
    const xFade = 1.0 - smoothstep(38, 92, Math.abs(x + 12));
    const zRise = smoothstep(-366, -396, z);
    const summit = 22.0 + ridge * 26.0 + (hills - 0.5) * 8.0;
    const blendCliff = xFade * zRise;
    h = h * (1.0 - blendCliff) + Math.max(h, summit) * blendCliff;
  }

  // Keep a small flat landing apron for the lakeside timber cabin on the east shore
  const cabDx = x - 26;
  const cabDz = z - -304;
  const cabDist = Math.hypot(cabDx, cabDz);
  if (cabDist < 22) {
    const pad = 1.0 - smoothstep(9, 22, cabDist);
    h = h * (1.0 - pad) + 0.9 * pad;
  }

  return { height: h * cityMask, ridge, inLake };
}

/** Computes terrain surface normal via central finite difference. */
export function sampleAlpineNormal(x: number, z: number, step = 1.2): {
  x: number;
  y: number;
  z: number;
} {
  const hL = sampleAlpineHeight(x - step, z).height;
  const hR = sampleAlpineHeight(x + step, z).height;
  const hD = sampleAlpineHeight(x, z - step).height;
  const hU = sampleAlpineHeight(x, z + step).height;
  const nx = hL - hR;
  const ny = 2.0 * step;
  const nz = hD - hU;
  const invLen = 1.0 / Math.max(1e-6, Math.hypot(nx, ny, nz));
  return { x: nx * invLen, y: ny * invLen, z: nz * invLen };
}

/**
 * Classifies ground material weights by height and slope (normalY):
 * - Snow only on high, flat places
 * - Bare rock on steep walls
 * - Wet dark stones right at the waterline
 * - Moss & grass on gentle lower/mid slopes
 */
export function classifySurfaceWeights(
  height: number,
  normalY: number,
  waterLevel: number = ALPINE_CONFIG.waterLevel,
): SurfaceWeights {
  const relH = height - waterLevel;
  const flat = smoothstep(0.62, 0.88, normalY);
  const steep = 1.0 - smoothstep(0.45, 0.78, normalY);

  // Wet dark stone right around & just below the waterline
  const wetBand = 1.0 - smoothstep(0.0, 2.2, Math.abs(relH - 0.15));
  const submerged = smoothstep(0.4, -0.8, relH);
  const wetStone = Math.max(wetBand * 0.92, submerged);

  // Snow ONLY on high AND flat places
  const snowHeight = smoothstep(14.0, 31.0, relH);
  const snow = snowHeight * flat * (1.0 - wetStone);

  // Bare rock on steep walls & high jagged crests
  const highRock = smoothstep(18.0, 34.0, relH) * (1.0 - flat);
  const rock = Math.max(steep * 0.96, highRock) * (1.0 - wetStone * 0.75) * (1.0 - snow * 0.85);

  // Grass & moss on lower gentle slopes
  const vegBase = Math.max(0, 1.0 - wetStone - snow - rock);
  const mossFactor = smoothstep(0.55, 0.85, relH / 16.0);
  const moss = vegBase * (0.28 + mossFactor * 0.44);
  const grass = Math.max(0, vegBase - moss);

  const total = snow + rock + moss + grass + wetStone;
  if (total <= 1e-6) return { snow: 0, rock: 0, moss: 0, grass: 1, wetStone: 0 };
  return {
    snow: snow / total,
    rock: rock / total,
    moss: moss / total,
    grass: grass / total,
    wetStone: wetStone / total,
  };
}

/** Deterministic string key for an infinite terrain chunk grid cell. */
export function alpineChunkKey(cx: number, cz: number): string {
  return `a_${cx}_${cz}`;
}

/** Converts world (x, z) to infinite terrain chunk indices. */
export function worldToAlpineChunk(
  x: number,
  z: number,
  chunkSize: number = ALPINE_CONFIG.chunkSize,
): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / chunkSize),
    cz: Math.floor(z / chunkSize),
  };
}

/**
 * Returns true if the given infinite chunk overlaps the central Mega City plateau
 * (so we skip spawning duplicate procedural mountains directly over downtown streets).
 */
export function isChunkInsideCityCore(
  cx: number,
  cz: number,
  chunkSize: number = ALPINE_CONFIG.chunkSize,
): boolean {
  const minX = cx * chunkSize;
  const maxX = minX + chunkSize;
  const minZ = cz * chunkSize;
  const maxZ = minZ + chunkSize;
  const coreHalf = ALPINE_CONFIG.cityHalfExtent - 16;
  return maxX > -coreHalf && minX < coreHalf && maxZ > -coreHalf && minZ < coreHalf;
}

/** Lists all infinite chunk coordinates within Chebyshev radius around the player. */
export function getInfiniteChunkCoords(
  playerX: number,
  playerZ: number,
  radius: number = ALPINE_CONFIG.streamRadius,
  chunkSize: number = ALPINE_CONFIG.chunkSize,
): Array<{ cx: number; cz: number; key: string }> {
  const center = worldToAlpineChunk(playerX, playerZ, chunkSize);
  const out: Array<{ cx: number; cz: number; key: string }> = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = center.cx + dx;
      const cz = center.cz + dz;
      out.push({ cx, cz, key: alpineChunkKey(cx, cz) });
    }
  }
  return out;
}

/** Deterministic PRNG (Mulberry32) for repeatable per-chunk vegetation placement. */
export function createSeededRng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CABIN_TRANSFORM = {
  x: 26,
  y: 0.9,
  z: -308,
  rotY: -Math.PI * 0.68,
  floorY: 1.99,
  porchY: 2.04,
} as const;

export const DOCK_TRANSFORM = {
  x: 21,
  y: ALPINE_CONFIG.waterLevel + 0.52,
  z: -310,
  rotY: -Math.PI * 0.68,
  deckY: ALPINE_CONFIG.waterLevel + 0.64,
} as const;

interface LocalBox2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Exact solid cabin walls + porch posts + interior furniture in cabin local space.
 * Open doorway gap spans lx in [-0.72, +0.72] at lz = +3.1 so the player walks right in & out!
 */
const CABIN_LOCAL_BOXES: readonly LocalBox2D[] = [
  // Back wall
  { minX: -4.16, maxX: 4.16, minZ: -3.26, maxZ: -2.96 },
  // Left wall
  { minX: -4.16, maxX: -3.86, minZ: -3.26, maxZ: 3.26 },
  // Right wall
  { minX: 3.86, maxX: 4.16, minZ: -3.26, maxZ: 3.26 },
  // Front wall split cleanly around open doorway (x in [-0.72, 0.72])
  { minX: -4.16, maxX: -0.72, minZ: 2.96, maxZ: 3.26 },
  { minX: 0.72, maxX: 4.16, minZ: 2.96, maxZ: 3.26 },
  // Open door resting flat against inside left wall
  { minX: -1.94, maxX: -0.76, minZ: 2.82, maxZ: 3.04 },
  // 4 porch roof support posts
  { minX: -3.96, maxX: -3.64, minZ: 5.29, maxZ: 5.61 },
  { minX: -1.51, maxX: -1.19, minZ: 5.29, maxZ: 5.61 },
  { minX: 1.19, maxX: 1.51, minZ: 5.29, maxZ: 5.61 },
  { minX: 3.64, maxX: 3.96, minZ: 5.29, maxZ: 5.61 },
  // Interior stone fireplace & hearth (right wall)
  { minX: 2.58, maxX: 3.95, minZ: -1.32, maxZ: 1.02 },
  // Interior timber bed (back-left)
  { minX: -3.46, maxX: -1.84, minZ: -2.78, maxZ: -0.52 },
  // Interior vintage drawer nightstand (between bed & bookshelf)
  { minX: -1.72, maxX: -0.92, minZ: -2.92, maxZ: -2.32 },
  // Interior wooden bookshelf (back wall)
  { minX: -0.22, maxX: 1.14, minZ: -2.96, maxZ: -2.28 },
  // Interior rustic wooden table (center rug)
  { minX: -0.68, maxX: 0.24, minZ: -0.26, maxZ: 0.62 },
  // Interior cozy armchair (angled toward fireplace)
  { minX: 1.44, maxX: 2.26, minZ: -1.76, maxZ: -0.94 },
];

export function worldToCabinLocal(wx: number, wz: number): { lx: number; lz: number } {
  const dx = wx - CABIN_TRANSFORM.x;
  const dz = wz - CABIN_TRANSFORM.z;
  const c = Math.cos(CABIN_TRANSFORM.rotY);
  const s = Math.sin(CABIN_TRANSFORM.rotY);
  return {
    lx: dx * c - dz * s,
    lz: dx * s + dz * c,
  };
}

export function cabinLocalToWorld(lx: number, lz: number): { wx: number; wz: number } {
  const c = Math.cos(CABIN_TRANSFORM.rotY);
  const s = Math.sin(CABIN_TRANSFORM.rotY);
  return {
    wx: CABIN_TRANSFORM.x + lx * c + lz * s,
    wz: CABIN_TRANSFORM.z - lx * s + lz * c,
  };
}

export function worldToDockLocal(wx: number, wz: number): { lx: number; lz: number } {
  const dx = wx - DOCK_TRANSFORM.x;
  const dz = wz - DOCK_TRANSFORM.z;
  const c = Math.cos(DOCK_TRANSFORM.rotY);
  const s = Math.sin(DOCK_TRANSFORM.rotY);
  return {
    lx: dx * c - dz * s,
    lz: dx * s + dz * c,
  };
}

/**
 * Resolves circle-vs-AABB collision in cabin local space so the player cannot walk through
 * cabin walls, chimney/fireplace, porch posts, bed, table, drawer, bookshelf, or armchair,
 * while still walking seamlessly in & out through the open doorway!
 */
export function resolveCabinCollisions(
  wx: number,
  wz: number,
  radius: number,
): { x: number; z: number } {
  // Fast reject when player is well outside the cabin & porch footprint
  if (Math.hypot(wx - CABIN_TRANSFORM.x, wz - CABIN_TRANSFORM.z) > 8.5) {
    return { x: wx, z: wz };
  }

  let { lx, lz } = worldToCabinLocal(wx, wz);

  // Two passes resolve tight corners cleanly (e.g. door jamb + side wall)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < CABIN_LOCAL_BOXES.length; i++) {
      const b = CABIN_LOCAL_BOXES[i];
      const closestX = Math.max(b.minX, Math.min(b.maxX, lx));
      const closestZ = Math.max(b.minZ, Math.min(b.maxZ, lz));
      const dx = lx - closestX;
      const dz = lz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radius * radius) continue;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        lx += (dx / dist) * push;
        lz += (dz / dist) * push;
      } else {
        // Center is inside box: push out toward nearest face
        const dL = lx - b.minX;
        const dR = b.maxX - lx;
        const dB = lz - b.minZ;
        const dF = b.maxZ - lz;
        const m = Math.min(dL, dR, dB, dF);
        if (m === dL) lx = b.minX - radius;
        else if (m === dR) lx = b.maxX + radius;
        else if (m === dB) lz = b.minZ - radius;
        else lz = b.maxZ + radius;
      }
    }
  }

  const out = cabinLocalToWorld(lx, lz);
  return { x: out.wx, z: out.wz };
}

/** Returns true if world (wx, wz) sits strictly inside the enclosed cabin interior room. */
export function isInsideCabinRoom(wx: number, wz: number): boolean {
  if (Math.hypot(wx - CABIN_TRANSFORM.x, wz - CABIN_TRANSFORM.z) > 6.0) return false;
  const { lx, lz } = worldToCabinLocal(wx, wz);
  return lx >= -3.96 && lx <= 3.96 && lz >= -3.05 && lz <= 3.12;
}

/** Returns walkable height override when standing on cabin floor, front porch, stairs, or lake dock. */
export function sampleCabinOrDockGroundY(wx: number, wz: number, terrainY: number): number | null {
  // Check cabin interior, front porch & wooden steps
  if (Math.hypot(wx - CABIN_TRANSFORM.x, wz - CABIN_TRANSFORM.z) <= 8.2) {
    const { lx, lz } = worldToCabinLocal(wx, wz);
    if (lx >= -3.98 && lx <= 3.98 && lz >= -3.08 && lz <= 3.18) {
      return CABIN_TRANSFORM.floorY;
    }
    if (lx >= -4.35 && lx <= 4.35 && lz > 3.18 && lz <= 5.75) {
      return CABIN_TRANSFORM.porchY;
    }
    if (lx >= -1.25 && lx <= 1.25 && lz > 5.75 && lz <= 7.05) {
      const t = Math.max(0, Math.min(1, (lz - 5.75) / 1.3));
      return CABIN_TRANSFORM.porchY * (1 - t) + terrainY * t;
    }
  }

  // Check wooden lakeside dock extending over the Alpine Lake
  if (Math.hypot(wx - DOCK_TRANSFORM.x, wz - DOCK_TRANSFORM.z) <= 15.0) {
    const { lx, lz } = worldToDockLocal(wx, wz);
    if (lx >= -1.68 && lx <= 1.68 && lz >= -0.7 && lz <= 13.3) {
      return DOCK_TRANSFORM.deckY;
    }
  }

  return null;
}

/**
 * Returns the minimum safe camera Y above terrain/water at any world position
 * so the third-person camera never clips underground on slopes, hills, or shorelines.
 */
export function sampleMinCameraFloorY(wx: number, wz: number): number {
  if (Math.abs(wx) <= ALPINE_CONFIG.cityHalfExtent && Math.abs(wz) <= ALPINE_CONFIG.cityHalfExtent) {
    return 0.45;
  }
  const terrainY = sampleAlpineHeight(wx, wz).height;
  return Math.max(terrainY, ALPINE_CONFIG.waterLevel) + 0.46;
}

