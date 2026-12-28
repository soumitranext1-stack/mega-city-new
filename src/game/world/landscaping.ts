import * as THREE from 'three';
import { type CityMaterials } from '../materials';
import { type NatureAssetPack } from './externalAssets';
import { bakeObjectImpostor, createNear3DFar2DLod, type ImpostorAsset } from './impostor';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a crisp, seamless manicured-park-lawn CanvasTexture with subtle mowed
 * stripes, dappled sunlight/clover variation, and soft blade clusters that stay rich
 * and detailed even at low anisotropy / far viewing angles (where ultra-fine 1K noise
 * mipmaps flat!).
 */
function createManicuredLawnTexture(seed = 42): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(seed);

  // Base sunlit park turf
  ctx.fillStyle = '#53802f';
  ctx.fillRect(0, 0, size, size);

  // Clear manicured mowed-lawn directional bands (survives distance mipmaps cleanly!)
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(142, 188, 84, 0.34)' : 'rgba(38, 68, 18, 0.28)';
    ctx.fillRect(i * (size / 4), 0, size / 4, size);
  }

  // Organic dappled clover & lush turf patches (large soft shapes resist mip blur)
  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 16 + rng() * 44;
    const light = rng() > 0.46;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, light ? 'rgba(140, 190, 74, 0.28)' : 'rgba(34, 62, 18, 0.28)');
    grad.addColorStop(1, 'rgba(83, 128, 47, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp overlapping grass tuft strokes (tileable micro-to-mid detail visible at eye level)
  for (let i = 0; i < 4800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 7 + rng() * 12;
    const tilt = (rng() - 0.5) * 7;
    const shade = rng();
    if (shade < 0.34) ctx.strokeStyle = 'rgba(32, 60, 16, 0.56)';
    else if (shade < 0.72) ctx.strokeStyle = 'rgba(98, 152, 46, 0.56)';
    else ctx.strokeStyle = 'rgba(164, 208, 96, 0.54)';
    ctx.lineWidth = 1.6 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + tilt, y - len);
    ctx.stroke();
  }

  // Tiny subtle sunlit clover/daisy specks
  for (let i = 0; i < 95; i++) {
    ctx.fillStyle = rng() > 0.35 ? 'rgba(176, 222, 112, 0.52)' : 'rgba(246, 242, 212, 0.6)';
    ctx.beginPath();
    ctx.arc(rng() * size, rng() * size, 1.8 + rng() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Gently arched triple-crossed foliage spray card used only as an instant pre-glTF
 * fallback before the real CC0 Poly Haven `shrub_02` asset finishes loading.
 */
export function createShrubSprayGeometry(width = 0.9, height = 0.72): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const innerAO = new THREE.Color(0x7c9860);
  const outerLit = new THREE.Color(0xf0f7df);
  const tmpCol = new THREE.Color();

  const cardAngles = [0, Math.PI * 0.33, Math.PI * 0.67];
  for (let c = 0; c < cardAngles.length; c++) {
    const yaw = cardAngles[c];
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const tiltOut = c === 0 ? 0.14 : c === 1 ? 0.2 : 0.17;
    const baseV = pos.length / 3;
    const arch = width * 0.14;

    for (let ry = 0; ry <= 2; ry++) {
      const ty = ry / 2;
      const py = ty * height;
      const spread = Math.sin(ty * Math.PI) * arch + ty * tiltOut;
      tmpCol.copy(innerAO).lerp(outerLit, Math.pow(ty, 0.62));

      for (let rx = 0; rx <= 1; rx++) {
        const tx = rx;
        const localX = (tx - 0.5) * width;
        const localZ = spread;
        const wx = localX * cosY + localZ * sinY;
        const wz = -localX * sinY + localZ * cosY;

        pos.push(wx, py, wz);
        const nLen = Math.hypot(wx * 0.35, 1.0, wz * 0.35) || 1;
        norm.push((wx * 0.35) / nLen, 1.0 / nLen, (wz * 0.35) / nLen);
        uv.push(tx, ty);
        col.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }
    idx.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
    idx.push(baseV + 2, baseV + 3, baseV + 4, baseV + 3, baseV + 5, baseV + 4);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Compact 3D volumetric flower geometry (upright tiered lavender spike, or fallback rosette)
 * so lavender planters stay crisp and vivid from walking eye-level.
 */
export function createBlossomGeometry(
  style: 'rosette' | 'spike' = 'spike',
  radius = 0.085,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];

  if (style === 'spike') {
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const yBase = f * 0.17;
      const tierR = radius * (0.72 - f * 0.25);
      const florets = 5;
      for (let i = 0; i < florets; i++) {
        const ang = (i / florets) * Math.PI * 2 + t * 0.65;
        const cx = Math.cos(ang) * tierR * 0.42;
        const cz = Math.sin(ang) * tierR * 0.42;
        const baseV = pos.length / 3;
        const rx = Math.cos(ang) * tierR;
        const rz = Math.sin(ang) * tierR;
        const tx = -Math.sin(ang) * tierR * 0.65;
        const tz = Math.cos(ang) * tierR * 0.65;
        pos.push(
          cx - tx, yBase, cz - tz,
          cx + tx, yBase, cz + tz,
          cx + rx, yBase + 0.045, cz + rz,
          cx, yBase + 0.072, cz,
        );
        for (let k = 0; k < 4; k++) norm.push(Math.cos(ang) * 0.45, 0.85, Math.sin(ang) * 0.45);
        idx.push(baseV, baseV + 2, baseV + 1, baseV, baseV + 3, baseV + 2, baseV + 1, baseV + 2, baseV + 3);
      }
    }
  } else {
    const layers: Array<{ petals: number; r: number; h: number; tilt: number; phase: number }> = [
      { petals: 6, r: radius, h: 0.025, tilt: 0.015, phase: 0 },
      { petals: 5, r: radius * 0.7, h: 0.068, tilt: 0.042, phase: 0.45 },
    ];
    for (const layer of layers) {
      const centerIdx = pos.length / 3;
      pos.push(0, layer.h * 0.4, 0);
      norm.push(0, 1, 0);
      for (let i = 0; i < layer.petals; i++) {
        const ang = (i / layer.petals) * Math.PI * 2 + layer.phase;
        const aL = ang - 0.42;
        const aR = ang + 0.42;
        const baseV = pos.length / 3;
        pos.push(
          Math.cos(aL) * layer.r * 0.65, layer.h + layer.tilt * 0.5, Math.sin(aL) * layer.r * 0.65,
          Math.cos(ang) * layer.r, layer.h + layer.tilt, Math.sin(ang) * layer.r,
          Math.cos(aR) * layer.r * 0.65, layer.h + layer.tilt * 0.5, Math.sin(aR) * layer.r * 0.65,
        );
        norm.push(
          Math.cos(aL) * 0.3, 0.95, Math.sin(aL) * 0.3,
          Math.cos(ang) * 0.35, 0.93, Math.sin(ang) * 0.35,
          Math.cos(aR) * 0.3, 0.95, Math.sin(aR) * 0.3,
        );
        idx.push(centerIdx, baseV + 1, baseV, centerIdx, baseV + 2, baseV + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setIndex(idx);
  return geo;
}

export interface NatureSlot {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  variant: number;
}

export interface PlanterUpgradeHandle {
  group: THREE.Group;
  width: number;
  depth: number;
  flower: 'gold' | 'lavender';
  seed: number;
  fallbackFoliage: THREE.Group;
  fallbackGoldFlowers: THREE.Group | null;
}

/**
 * Upgraded sculpted architectural planter box with stepped granite base,
 * recessed shadow reveal, organic mulch soil, fallback foliage that seamlessly
 * upgrades to real CC0 `shrub_02` + vibrant orange-gold `flower_gazania`
 * (with baked 2D photo impostor LODs), while keeping vivid purple lavender spikes!
 */
export function buildRealisticPlanter(
  mats: CityMaterials,
  shrubLeafMat: THREE.Material,
  opts?: { width?: number; depth?: number; flower?: 'gold' | 'lavender'; seed?: number },
): { group: THREE.Group; upgradeHandle: PlanterUpgradeHandle } {
  const g = new THREE.Group();
  const w = opts?.width ?? 3.2;
  const d = opts?.depth ?? 1.3;
  const flower = opts?.flower ?? 'gold';
  const seed = opts?.seed ?? Math.round(w * 97 + d * 193);
  const rng = mulberry32(seed);
  const isLavender = flower === 'lavender';

  // 1. Stepped architectural stone trough (plinth + reveal band + coping rim)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, 0.12, d - 0.14), mats.granite);
  plinth.position.y = 0.06;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  const reveal = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.06, d - 0.04), mats.paintedSteelDark);
  reveal.position.y = 0.15;
  reveal.receiveShadow = true;
  g.add(reveal);

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), mats.concreteWarm);
  body.position.y = 0.38;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const rimH = 0.09;
  const rimT = 0.18;
  const copingY = 0.625;
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, rimH, rimT), mats.granite);
    rail.position.set(0, copingY, sz * (d * 0.5 - rimT * 0.5 + 0.07));
    rail.castShadow = true;
    rail.receiveShadow = true;
    g.add(rail);
  }
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(rimT, rimH, d - rimT * 2 + 0.14),
      mats.granite,
    );
    rail.position.set(sx * (w * 0.5 - rimT * 0.5 + 0.07), copingY, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    g.add(rail);
  }

  // Recessed organic mulch soil bed
  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(w - rimT * 1.4, 0.08, d - rimT * 1.4),
    mats.dirtSoil,
  );
  soil.position.y = 0.58;
  soil.receiveShadow = true;
  g.add(soil);

  // 2. Fallback shrub sprays (hidden once real CC0 Poly Haven shrub_02 LODs load)
  const fallbackFoliage = new THREE.Group();
  const sprayGeo = createShrubSprayGeometry(0.95, 0.64);
  const sprayCount = Math.max(6, Math.floor(w * 2.5));
  const sprayInst = new THREE.InstancedMesh(sprayGeo, shrubLeafMat, sprayCount);
  sprayInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < sprayCount; i++) {
    const u = (i + 0.5) / sprayCount;
    const px = -w * 0.34 + u * w * 0.68 + (rng() - 0.5) * 0.2;
    const pz = (rng() - 0.5) * (d * 0.36);
    const sc = 0.65 + rng() * 0.32;
    dummy.position.set(px, 0.56, pz);
    dummy.rotation.set((rng() - 0.5) * 0.2, rng() * Math.PI * 2, (rng() - 0.5) * 0.2);
    dummy.scale.set(sc, sc * 0.78, sc);
    dummy.updateMatrix();
    sprayInst.setMatrixAt(i, dummy.matrix);
  }
  sprayInst.instanceMatrix.needsUpdate = true;
  fallbackFoliage.add(sprayInst);
  g.add(fallbackFoliage);

  // 3. Flowers: keep crisp vibrant lavender spikes; gold planter swaps to real flower_gazania!
  let fallbackGoldFlowers: THREE.Group | null = null;
  if (isLavender) {
    const blossomGeo = createBlossomGeometry('spike', 0.084);
    const flowerMat = mats.flowerLavender.clone();
    flowerMat.color.setHex(0xffffff);
    flowerMat.roughness = 0.72;
    flowerMat.side = THREE.DoubleSide;
    const stemGeo = new THREE.CylinderGeometry(0.01, 0.013, 0.36, 4);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x4b7030, roughness: 0.9 });

    const clusterCount = 4;
    const bloomsPerCluster = 7;
    const totalBlooms = clusterCount * bloomsPerCluster;
    const bloomInst = new THREE.InstancedMesh(blossomGeo, flowerMat, totalBlooms);
    bloomInst.userData.localPlanterMat = true;
    const stemInst = new THREE.InstancedMesh(stemGeo, stemMat, totalBlooms);
    stemInst.userData.localPlanterMat = true;
    const tmpColor = new THREE.Color();

    let bIdx = 0;
    for (let c = 0; c < clusterCount; c++) {
      const cx = -w * 0.36 + (c / Math.max(1, clusterCount - 1)) * w * 0.72 + (rng() - 0.5) * 0.16;
      const cz = (rng() - 0.5) * (d * 0.32);
      for (let k = 0; k < bloomsPerCluster; k++) {
        const ang = rng() * Math.PI * 2;
        const rad = rng() * 0.26;
        const bx = cx + Math.cos(ang) * rad;
        const bz = cz + Math.sin(ang) * rad;
        const stemH = 0.36 + rng() * 0.22;
        const bloomY = 0.62 + stemH;

        const tiltX = (rng() - 0.5) * 0.28;
        const tiltZ = (rng() - 0.5) * 0.28;
        dummy.position.set(bx, 0.61 + stemH * 0.5, bz);
        dummy.rotation.set(tiltX * 0.45, ang, tiltZ * 0.45);
        dummy.scale.set(1, stemH / 0.36, 1);
        dummy.updateMatrix();
        stemInst.setMatrixAt(bIdx, dummy.matrix);

        dummy.position.set(bx, bloomY, bz);
        dummy.rotation.set(tiltX, rng() * Math.PI * 2, tiltZ);
        const bScale = 0.96 + rng() * 0.42;
        dummy.scale.set(bScale, bScale, bScale);
        dummy.updateMatrix();
        bloomInst.setMatrixAt(bIdx, dummy.matrix);

        tmpColor.setHSL(0.73 + (rng() - 0.5) * 0.04, 0.72 + rng() * 0.16, 0.55 + rng() * 0.12);
        bloomInst.setColorAt(bIdx, tmpColor);
        bIdx++;
      }
    }
    stemInst.instanceMatrix.needsUpdate = true;
    bloomInst.instanceMatrix.needsUpdate = true;
    if (bloomInst.instanceColor) bloomInst.instanceColor.needsUpdate = true;
    g.add(stemInst);
    g.add(bloomInst);
  } else {
    // Small fallback orange blooms until real flower_gazania loads
    fallbackGoldFlowers = new THREE.Group();
    const rosetteGeo = createBlossomGeometry('rosette', 0.1);
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf48c24,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const inst = new THREE.InstancedMesh(rosetteGeo, goldMat, 14);
    inst.userData.localPlanterMat = true;
    for (let i = 0; i < 14; i++) {
      dummy.position.set((rng() - 0.5) * (w - 0.8), 0.78 + rng() * 0.18, (rng() - 0.5) * (d - 0.55));
      dummy.rotation.set((rng() - 0.5) * 0.4, rng() * Math.PI * 2, (rng() - 0.5) * 0.4);
      dummy.scale.setScalar(0.9 + rng() * 0.35);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    fallbackGoldFlowers.add(inst);
    g.add(fallbackGoldFlowers);
  }

  return {
    group: g,
    upgradeHandle: {
      group: g,
      width: w,
      depth: d,
      flower,
      seed,
      fallbackFoliage,
      fallbackGoldFlowers,
    },
  };
}

export interface LawnPatchSpec {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface LawnLandscapingResult {
  lawnMaterials: Array<{ mat: THREE.MeshStandardMaterial; repeatX: number; repeatY: number }>;
  shrubSlots: NatureSlot[];
  flowerSlots: NatureSlot[];
  grassEdgeSlots: NatureSlot[];
  fallbackGroup: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds sculpted stone-curbed Civic Plaza lawns with crisp lush `Grass005` PBR
 * tiling (NO spiky procedural grass teeth across the center lawn!). Real CC0
 * `shrub_02`, `flower_gazania`, and soft border `grass_bermuda_01` tufts mount
 * into the returned slots with baked 2D photo impostor LODs once assets load.
 */
export function buildRealisticLawns(
  patches: readonly LawnPatchSpec[],
  swH: number,
  mats: CityMaterials,
  shrubLeafMat: THREE.Material,
  getChunk: (x: number, z: number) => THREE.Group,
  exclusionSpots: ReadonlyArray<{ x: number; z: number; rx: number; rz: number }>,
): LawnLandscapingResult {
  const lawnMaterials: Array<{ mat: THREE.MeshStandardMaterial; repeatX: number; repeatY: number }> = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const shrubSlots: NatureSlot[] = [];
  const flowerSlots: NatureSlot[] = [];
  const grassEdgeSlots: NatureSlot[] = [];
  const fallbackMatrices: THREE.Matrix4[] = [];
  const fallbackGroup = new THREE.Group();
  const rng = mulberry32(20261227);
  const dummy = new THREE.Object3D();

  const isExcluded = (px: number, pz: number, extraPad = 0): boolean => {
    for (let i = 0; i < exclusionSpots.length; i++) {
      const e = exclusionSpots[i];
      if (Math.abs(px - e.x) < e.rx + extraPad && Math.abs(pz - e.z) < e.rz + extraPad) {
        return true;
      }
    }
    return false;
  };

  for (const p of patches) {
    const chunk = getChunk(p.x, p.z);

    // Sculpted granite curb border framing each lawn bed
    const curbFrame = new THREE.Mesh(
      new THREE.BoxGeometry(p.w + 0.9, 0.34, p.d + 0.9),
      mats.granite,
    );
    curbFrame.position.set(p.x, swH + 0.17, p.z);
    curbFrame.castShadow = false;
    curbFrame.receiveShadow = true;
    chunk.add(curbFrame);

    // Subtle dark soil mulch ring right inside the stone edge
    const soilTrim = new THREE.Mesh(
      new THREE.BoxGeometry(p.w + 0.12, 0.08, p.d + 0.12),
      mats.dirtSoil,
    );
    soilTrim.position.set(p.x, swH + 0.315, p.z);
    soilTrim.receiveShadow = true;
    chunk.add(soilTrim);

    // Per-lawn grass material with crisp manicured park turf map (survives mipmapping at any angle!)
    const lTex = createManicuredLawnTexture(2026 + Math.round(p.x * 13 + p.z * 7));
    const lMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lTex,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.22,
    });
    const repeatX = Math.max(2, Math.round(p.w / 6.0));
    const repeatY = Math.max(2, Math.round(p.d / 6.0));
    lTex.repeat.set(repeatX, repeatY);
    lawnMaterials.push({ mat: lMat, repeatX, repeatY });
    disposables.push(lMat, lTex);

    const lawn = new THREE.Mesh(new THREE.BoxGeometry(p.w - 0.18, 0.1, p.d - 0.18), lMat);
    lawn.position.set(p.x, swH + 0.33, p.z);
    lawn.receiveShadow = true;
    chunk.add(lawn);

    const lawnTopY = swH + 0.38;

    // Curated corner & border shrubs (real shrub_02 3D near, 2D photo impostor far)
    const cornerOffsets: Array<[number, number]> = [
      [-p.w * 0.4, -p.d * 0.36],
      [p.w * 0.4, -p.d * 0.36],
      [-p.w * 0.4, p.d * 0.36],
      [p.w * 0.4, p.d * 0.36],
      [-p.w * 0.41, 0.0],
      [0, -p.d * 0.38],
      [-p.w * 0.16, p.d * 0.38],
    ];
    for (let ci = 0; ci < cornerOffsets.length; ci++) {
      const [ox, oz] = cornerOffsets[ci];
      const sx = p.x + ox + (rng() - 0.5) * 0.65;
      const sz = p.z + oz + (rng() - 0.5) * 0.55;
      if (isExcluded(sx, sz, 1.35)) continue;

      const sScale = 0.72 + rng() * 0.32;
      shrubSlots.push({
        x: sx,
        y: lawnTopY - 0.08,
        z: sz,
        rotY: rng() * Math.PI * 2,
        scale: sScale,
        variant: ci % 2,
      });

      // Grounded dark soil mulch pad directly under each shrub mound so nothing ever floats
      const mulchPad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68 * sScale, 0.78 * sScale, 0.05, 10),
        mats.dirtSoil,
      );
      mulchPad.position.set(sx, lawnTopY + 0.005, sz);
      mulchPad.receiveShadow = true;
      chunk.add(mulchPad);

      // Pair of overlapping lowered oak foliage sprays forming a full ground-hugging bush core
      for (let sub = 0; sub < 2; sub++) {
        const ang = rng() * Math.PI * 2;
        const off = sub === 0 ? 0 : 0.28;
        dummy.position.set(sx + Math.cos(ang) * off, lawnTopY - 0.16, sz + Math.sin(ang) * off);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(sScale * (1.18 - sub * 0.14), sScale * (0.92 - sub * 0.1), sScale * (1.18 - sub * 0.14));
        dummy.updateMatrix();
        fallbackMatrices.push(dummy.matrix.clone());
      }

      // Soft real Bermuda grass clumps nestled around each shrub collar (NOT spiky teeth in open lawn!)
      const gCount = 4 + Math.floor(rng() * 3);
      for (let k = 0; k < gCount; k++) {
        const ang = (k / gCount) * Math.PI * 2 + (rng() - 0.5) * 0.5;
        const dist = 0.55 + rng() * 0.55;
        const gx = sx + Math.cos(ang) * dist;
        const gz = sz + Math.sin(ang) * dist;
        if (Math.abs(gx - p.x) > p.w * 0.46 || Math.abs(gz - p.z) > p.d * 0.46) continue;
        if (isExcluded(gx, gz, 0.55)) continue;
        grassEdgeSlots.push({
          x: gx,
          y: lawnTopY - 0.015,
          z: gz,
          rotY: rng() * Math.PI * 2,
          scale: 0.9 + rng() * 0.45,
          variant: Math.floor(rng() * 6),
        });
      }

      // Vibrant real orange-gold flower_gazania clusters framing shrub edges
      const fCount = 2 + (rng() > 0.45 ? 1 : 0);
      for (let f = 0; f < fCount; f++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.72 + rng() * 0.65;
        const fx = sx + Math.cos(ang) * dist;
        const fz = sz + Math.sin(ang) * dist;
        if (Math.abs(fx - p.x) > p.w * 0.45 || Math.abs(fz - p.z) > p.d * 0.45) continue;
        if (isExcluded(fx, fz, 0.7)) continue;
        flowerSlots.push({
          x: fx,
          y: lawnTopY - 0.01,
          z: fz,
          rotY: rng() * Math.PI * 2,
          scale: 0.85 + rng() * 0.35,
          variant: f % 2,
        });
      }
    }

    // Soft real Bermuda grass border tufts tucked right along the inner stone curb rim
    const perimStep = 2.1;
    for (let lx = -p.w * 0.44; lx <= p.w * 0.44; lx += perimStep) {
      for (const side of [-1, 1]) {
        const gx = p.x + lx + (rng() - 0.5) * 0.38;
        const gz = p.z + side * (p.d * 0.44) + (rng() - 0.5) * 0.14;
        if (isExcluded(gx, gz, 0.55)) continue;
        grassEdgeSlots.push({
          x: gx,
          y: lawnTopY - 0.015,
          z: gz,
          rotY: rng() * Math.PI * 2,
          scale: 0.8 + rng() * 0.4,
          variant: Math.floor(rng() * 6),
        });
      }
    }
  }

  // Fallback / dense base oak leaf mounds seated low into mulch pads
  if (fallbackMatrices.length > 0) {
    const shrubGeo = createShrubSprayGeometry(1.18, 0.82);
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubLeafMat, fallbackMatrices.length);
    shrubInst.receiveShadow = true;
    for (let i = 0; i < fallbackMatrices.length; i++) {
      shrubInst.setMatrixAt(i, fallbackMatrices[i]);
    }
    shrubInst.instanceMatrix.needsUpdate = true;
    fallbackGroup.add(shrubInst);
    getChunk(0, 0).add(fallbackGroup);
    disposables.push(shrubGeo);
  }

  return { lawnMaterials, shrubSlots, flowerSlots, grassEdgeSlots, fallbackGroup, disposables };
}

/**
 * Populates lawns & planters with real CC0 Poly Haven 3D models up close and
 * offscreen-baked 2D photo impostor billboards at distance (`>= 24–30m`),
 * keeping vertex counts low while delivering crisp photorealistic greenery.
 */
export function mountRealNatureAssets(
  renderer: THREE.WebGLRenderer,
  naturePack: NatureAssetPack,
  lawnRes: LawnLandscapingResult,
  planters: PlanterUpgradeHandle[],
  getChunk: (x: number, z: number) => THREE.Group,
): () => void {
  const impostors: ImpostorAsset[] = [];
  const mounted: THREE.Object3D[] = [];

  // 1. Bake crisp 2D photo impostors once per loaded variant
  const shrubImpostors: ImpostorAsset[] = naturePack.shrubs.map((tpl) =>
    bakeObjectImpostor(renderer, tpl, { size: 256, alphaTest: 0.34, viewElevation: 0.16, lightingBoost: 1.08 }),
  );
  const flowerImpostors: ImpostorAsset[] = naturePack.flowers.map((tpl) =>
    bakeObjectImpostor(renderer, tpl, { size: 256, alphaTest: 0.3, viewElevation: 0.22, lightingBoost: 1.05 }),
  );
  impostors.push(...shrubImpostors, ...flowerImpostors);

  // 2. Populate civic lawn border shrubs: keep lush real-photo oak spray mounds visible as full dense body,
  //    plus layer upright Poly Haven `shrub_02` (3D < 30m, baked 2D photo impostor >= 30m) for rich organic detail!
  if (naturePack.shrubs.length > 0) {
    lawnRes.fallbackGroup.visible = true;
    for (const slot of lawnRes.shrubSlots) {
      const vi = slot.variant % naturePack.shrubs.length;
      const high = naturePack.shrubs[vi].clone(true);
      const lod = createNear3DFar2DLod(high, shrubImpostors[vi], 30, { cullDist: 145 });
      lod.position.set(slot.x, slot.y, slot.z);
      lod.rotation.y = slot.rotY;
      lod.scale.setScalar(slot.scale * 1.05);
      getChunk(slot.x, slot.z).add(lod);
      mounted.push(lod);
    }
  }

  // 3. Populate lawn flower_gazania accents (3D < 26m, 4-tri 2D photo impostor >= 26m)
  if (naturePack.flowers.length > 0) {
    for (const slot of lawnRes.flowerSlots) {
      const vi = slot.variant % naturePack.flowers.length;
      const high = naturePack.flowers[vi].clone(true);
      const lod = createNear3DFar2DLod(high, flowerImpostors[vi], 26, { cullDist: 115 });
      lod.position.set(slot.x, slot.y, slot.z);
      lod.rotation.y = slot.rotY;
      lod.scale.setScalar(slot.scale * 1.15);
      getChunk(slot.x, slot.z).add(lod);
      mounted.push(lod);
    }
  }

  // 4. Populate soft Bermuda grass edge tufts (3D < 24m, hidden >= 24m — zero far cost!)
  if (naturePack.grassClumps.length > 0) {
    for (const slot of lawnRes.grassEdgeSlots) {
      const vi = slot.variant % naturePack.grassClumps.length;
      const lod = new THREE.LOD();
      const high = naturePack.grassClumps[vi].clone(true);
      lod.addLevel(high, 0);
      lod.addLevel(new THREE.Object3D(), 24);
      lod.position.set(slot.x, slot.y, slot.z);
      lod.rotation.y = slot.rotY;
      lod.scale.setScalar(slot.scale * 1.1);
      getChunk(slot.x, slot.z).add(lod);
      mounted.push(lod);
    }
  }

  // 5. Upgrade sculpted granite planters (keep lush green leaf-spray body + vivid lavender spikes + rich orange gazanias!)
  for (const pl of planters) {
    const rng = mulberry32(pl.seed + 77);
    if (naturePack.shrubs.length > 0) {
      pl.fallbackFoliage.visible = true;
      for (let i = 0; i < 2; i++) {
        const vi = (i + (pl.seed % naturePack.shrubs.length)) % naturePack.shrubs.length;
        const high = naturePack.shrubs[vi].clone(true);
        const lod = createNear3DFar2DLod(high, shrubImpostors[vi], 28, { cullDist: 130 });
        const px = -pl.width * 0.24 + i * pl.width * 0.48 + (rng() - 0.5) * 0.14;
        const pz = (rng() - 0.5) * 0.16;
        lod.position.set(px, 0.58, pz);
        lod.rotation.y = rng() * Math.PI * 2;
        lod.scale.set(0.68, pl.flower === 'lavender' ? 0.52 : 0.62, 0.62);
        pl.group.add(lod);
        mounted.push(lod);
      }
    }

    if (pl.flower === 'gold' && naturePack.flowers.length > 0) {
      if (pl.fallbackGoldFlowers) pl.fallbackGoldFlowers.visible = false;
      const fCount = 7;
      for (let i = 0; i < fCount; i++) {
        const vi = i % naturePack.flowers.length;
        const high = naturePack.flowers[vi].clone(true);
        const lod = createNear3DFar2DLod(high, flowerImpostors[vi], 26, { cullDist: 115 });
        const px = -pl.width * 0.39 + (i / (fCount - 1)) * pl.width * 0.78 + (rng() - 0.5) * 0.1;
        const pz = (rng() - 0.5) * (pl.depth * 0.34);
        lod.position.set(px, 0.62, pz);
        lod.rotation.y = rng() * Math.PI * 2;
        lod.scale.setScalar(1.0 + rng() * 0.22);
        pl.group.add(lod);
        mounted.push(lod);
      }
    }
  }

  return () => {
    for (const obj of mounted) {
      obj.parent?.remove(obj);
    }
    for (const imp of impostors) {
      imp.dispose();
    }
  };
}
