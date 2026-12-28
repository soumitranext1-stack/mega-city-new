import * as THREE from 'three';
import { applySnowPatchShader } from './snow';

export type TreeSpecies = 'sakura' | 'oak' | 'golden';

/** Minimum height (meters) of the lowest foliage leaf vertex above ground in local tree space. */
export const MIN_CANOPY_CLEARANCE_M = 2.25;

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Deterministic PRNG matching repeatable tree shapes per seed. */
class SeededRng {
  private m_w = 123456789;
  private m_z = 987654321;
  private mask = 0xffffffff;

  constructor(seed: number) {
    this.m_w = (123456789 + (seed | 0)) & this.mask;
    this.m_z = (987654321 - (seed | 0)) & this.mask;
  }

  next(): number {
    this.m_z = (36969 * (this.m_z & 65535) + (this.m_z >> 16)) & this.mask;
    this.m_w = (18000 * (this.m_w & 65535) + (this.m_w >> 16)) & this.mask;
    let result = ((this.m_z << 16) + (this.m_w & 65535)) >>> 0;
    result /= 4294967296;
    return result;
  }

  range(max = 1, min = 0): number {
    return (max - min) * this.next() + min;
  }
}

interface TreeBranchParams {
  levels: number;
  angle: [number, number, number, number];
  children: [number, number, number];
  forceDir: Vec3Like;
  forceStrength: number;
  gnarliness: [number, number, number, number];
  length: [number, number, number, number];
  radius: [number, number, number, number];
  sections: [number, number, number, number];
  segments: [number, number, number, number];
  start: [number, number, number, number];
  taper: [number, number, number, number];
  twist: [number, number, number, number];
}

interface TreeLeafParams {
  angleDeg: number;
  countPerBranch: number;
  start: number;
  size: number;
  sizeVariance: number;
  /** Spawn foliage cards on secondary (level-1/2) limbs too for fuller real crowns. */
  subBranchBonus: number;
  /** Blend between raw quad normal and radial outward crown normal (0..1). */
  normalRoundness: number;
  /** Inner canopy ambient occlusion brightness (0..1). */
  innerAo: number;
  /** Outer sunlit canopy brightness multiplier. */
  outerLight: number;
  /** Base RGB tint applied in vertex colors for natural depth variation. */
  innerTint: THREE.Color;
  outerTint: THREE.Color;
}

interface TreeSpec {
  branch: TreeBranchParams;
  leaves: TreeLeafParams;
  barkScale: [number, number];
  barkTint: number;
}

const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _xAxis = new THREE.Vector3(1, 0, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);

interface BranchJob {
  origin: THREE.Vector3;
  orientation: THREE.Euler;
  length: number;
  radius: number;
  level: number;
  sectionCount: number;
  segmentCount: number;
}

interface BranchSection {
  origin: THREE.Vector3;
  orientation: THREE.Euler;
  radius: number;
}

/**
 * Generates merged recursive tapered branch geometry + bottom-anchored double-crossed
 * photographic leaf/blossom card geometry with rounded crown normals and canopy AO
 * vertex colors (inspired by MIT ez-tree recursive branching).
 */
function buildTreePrototypeGeometries(
  spec: TreeSpec,
  seed: number,
  lodDetail: 'high' | 'mid',
): {
  branchesGeo: THREE.BufferGeometry;
  leavesGeo: THREE.BufferGeometry;
  bounds: THREE.Box3;
} {
  const rng = new SeededRng(seed);
  const bSpec = spec.branch;
  const lSpec = spec.leaves;

  const isMid = lodDetail === 'mid';
  const maxLevel = isMid ? Math.min(2, bSpec.levels) : bSpec.levels;
  const leafCountScale = isMid ? 0.5 : 1.0;
  const leafSizeScale = isMid ? 1.28 : 1.0;

  const bVerts: number[] = [];
  const bNorms: number[] = [];
  const bUvs: number[] = [];
  const bIdx: number[] = [];

  const lVerts: number[] = [];
  const lNorms: number[] = [];
  const lColors: number[] = [];
  const lUvs: number[] = [];
  const lIdx: number[] = [];
  const leafAnchors: Array<{ pos: THREE.Vector3; ori: THREE.Euler; size: number }> = [];

  const queue: BranchJob[] = [
    {
      origin: new THREE.Vector3(0, -0.08, 0),
      orientation: new THREE.Euler(rng.range(0.06, -0.06), rng.range(Math.PI * 2, 0), rng.range(0.06, -0.06)),
      length: bSpec.length[0],
      radius: bSpec.radius[0],
      level: 0,
      sectionCount: isMid ? Math.max(4, Math.floor(bSpec.sections[0] * 0.65)) : bSpec.sections[0],
      segmentCount: isMid ? Math.max(5, Math.floor(bSpec.segments[0] * 0.65)) : bSpec.segments[0],
    },
  ];

  const forceVec = new THREE.Vector3(bSpec.forceDir.x, bSpec.forceDir.y, bSpec.forceDir.z).normalize();
  const qForce = new THREE.Quaternion().setFromUnitVectors(_up, forceVec);

  while (queue.length > 0) {
    const branch = queue.shift()!;
    const indexOffset = bVerts.length / 3;
    const secOri = branch.orientation.clone();
    const secOrigin = branch.origin.clone();
    const secLen = branch.length / branch.sectionCount / Math.max(1, maxLevel);
    const sections: BranchSection[] = [];

    for (let i = 0; i <= branch.sectionCount; i++) {
      let secRadius = branch.radius;
      if (i === branch.sectionCount && branch.level === maxLevel) {
        secRadius = 0.008;
      } else {
        secRadius *= 1 - bSpec.taper[branch.level] * (i / branch.sectionCount);
      }
      // Subtle organic root flare on lowest two trunk rings
      if (branch.level === 0 && i === 0) secRadius *= 1.48;
      else if (branch.level === 0 && i === 1) secRadius *= 1.16;

      let firstV: THREE.Vector3 | null = null;
      let firstN: THREE.Vector3 | null = null;
      let firstVCoord = 0;

      for (let j = 0; j < branch.segmentCount; j++) {
        const ang = (2.0 * Math.PI * j) / branch.segmentCount;
        const local = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
        const normal = local.clone().applyEuler(secOri).normalize();
        const vertex = local.multiplyScalar(secRadius).applyEuler(secOri).add(secOrigin);
        const vCoord = (i / Math.max(1, branch.sectionCount)) * (branch.length * 0.55) * spec.barkScale[1];
        const uCoord = (j / branch.segmentCount) * spec.barkScale[0];

        bVerts.push(vertex.x, vertex.y, vertex.z);
        bNorms.push(normal.x, normal.y, normal.z);
        bUvs.push(uCoord, vCoord);

        if (j === 0) {
          firstV = vertex;
          firstN = normal;
          firstVCoord = vCoord;
        }
      }

      if (firstV && firstN) {
        bVerts.push(firstV.x, firstV.y, firstV.z);
        bNorms.push(firstN.x, firstN.y, firstN.z);
        bUvs.push(spec.barkScale[0], firstVCoord);
      }

      sections.push({
        origin: secOrigin.clone(),
        orientation: secOri.clone(),
        radius: secRadius,
      });

      secOrigin.add(new THREE.Vector3(0, secLen, 0).applyEuler(secOri));

      const gnarl =
        Math.max(0.85, 1 / Math.sqrt(Math.max(0.05, secRadius * 6))) * bSpec.gnarliness[branch.level];
      secOri.x += rng.range(gnarl, -gnarl);
      secOri.z += rng.range(gnarl, -gnarl);

      _qA.setFromEuler(secOri);
      const qTwist = _q1.setFromAxisAngle(_yAxis, bSpec.twist[branch.level]);
      _qA.multiply(qTwist);
      const strength = Math.abs(bSpec.forceStrength) / Math.max(0.08, secRadius * 4);
      if (bSpec.forceStrength >= 0) {
        _qA.rotateTowards(qForce, strength);
      } else {
        // Gentle graceful droop / spreading weight (e.g., sakura umbrella boughs)
        const downForce = _q2.setFromUnitVectors(_up, new THREE.Vector3(0, -1, 0));
        _qA.rotateTowards(downForce, strength);
      }
      secOri.setFromQuaternion(_qA);
    }

    // Ring indices
    const stride = branch.segmentCount + 1;
    for (let i = 0; i < branch.sectionCount; i++) {
      for (let j = 0; j < branch.segmentCount; j++) {
        const v1 = indexOffset + i * stride + j;
        const v2 = v1 + 1;
        const v3 = v1 + stride;
        const v4 = v3 + 1;
        bIdx.push(v1, v3, v2, v2, v3, v4);
      }
    }

    // Terminal continuation branch or tip foliage spray
    const lastSec = sections[sections.length - 1];
    if (branch.level < maxLevel) {
      queue.push({
        origin: lastSec.origin.clone(),
        orientation: lastSec.orientation.clone(),
        length: bSpec.length[branch.level + 1],
        radius: Math.max(0.018, lastSec.radius * 0.94),
        level: branch.level + 1,
        sectionCount: Math.max(2, isMid ? Math.floor(bSpec.sections[branch.level + 1] * 0.7) : bSpec.sections[branch.level + 1]),
        segmentCount: Math.max(3, branch.segmentCount - 1),
      });
    } else {
      const s = lSpec.size * leafSizeScale * (1 + rng.range(lSpec.sizeVariance, -lSpec.sizeVariance));
      leafAnchors.push({ pos: lastSec.origin.clone(), ori: lastSec.orientation.clone(), size: s });
    }

    // Spawn child branches
    if (branch.level < maxLevel) {
      const baseCount = bSpec.children[branch.level];
      const count = isMid && branch.level >= 1 ? Math.max(2, Math.floor(baseCount * 0.72)) : baseCount;
      const radialOffset = rng.next();
      const startMin = bSpec.start[branch.level + 1];

      for (let i = 0; i < count; i++) {
        const t = rng.range(1.0, startMin);
        const idx = Math.min(sections.length - 2, Math.floor(t * (sections.length - 1)));
        const secA = sections[idx];
        const secB = sections[idx + 1] ?? secA;
        const segLen = 1 / Math.max(1, sections.length - 1);
        const alpha = THREE.MathUtils.clamp((t - idx * segLen) / segLen, 0, 1);

        const cOrigin = new THREE.Vector3().lerpVectors(secA.origin, secB.origin, alpha);
        const cRadius = Math.max(
          0.014,
          bSpec.radius[branch.level + 1] * THREE.MathUtils.lerp(secA.radius, secB.radius, alpha),
        );
        _qA.setFromEuler(secA.orientation);
        _qB.setFromEuler(secB.orientation);
        _qA.slerp(_qB, alpha);

        const tilt = THREE.MathUtils.degToRad(bSpec.angle[branch.level + 1] + rng.range(12, -12));
        const radial = 2.0 * Math.PI * (radialOffset + i / count) + rng.range(0.28, -0.28);
        _q1.setFromAxisAngle(_xAxis, tilt);
        _q2.setFromAxisAngle(_yAxis, radial);
        _q3.copy(_qA).multiply(_q2).multiply(_q1);
        const cOri = new THREE.Euler().setFromQuaternion(_q3);

        queue.push({
          origin: cOrigin,
          orientation: cOri,
          length: bSpec.length[branch.level + 1] * rng.range(1.12, 0.86),
          radius: cRadius,
          level: branch.level + 1,
          sectionCount: Math.max(2, isMid ? Math.floor(bSpec.sections[branch.level + 1] * 0.7) : bSpec.sections[branch.level + 1]),
          segmentCount: Math.max(3, bSpec.segments[branch.level + 1]),
        });
      }
    }

    // Spawn photographic leaf/blossom sprig anchors along terminal branches (and secondary bonus for full crowns)
    const spawnCount =
      branch.level === maxLevel
        ? Math.max(2, Math.round(lSpec.countPerBranch * leafCountScale))
        : branch.level === maxLevel - 1 && lSpec.subBranchBonus > 0
          ? Math.max(1, Math.round(lSpec.subBranchBonus * leafCountScale))
          : 0;

    if (spawnCount > 0) {
      const radialOff = rng.next();
      const startMin = branch.level === maxLevel ? lSpec.start : 0.45;
      for (let i = 0; i < spawnCount; i++) {
        const t = rng.range(1.0, startMin);
        const idx = Math.min(sections.length - 2, Math.floor(t * (sections.length - 1)));
        const secA = sections[idx];
        const secB = sections[idx + 1] ?? secA;
        const segLen = 1 / Math.max(1, sections.length - 1);
        const alpha = THREE.MathUtils.clamp((t - idx * segLen) / segLen, 0, 1);

        const lOrigin = new THREE.Vector3().lerpVectors(secA.origin, secB.origin, alpha);
        _qA.setFromEuler(secA.orientation);
        _qB.setFromEuler(secB.orientation);
        _qA.slerp(_qB, alpha);

        const tilt = THREE.MathUtils.degToRad(lSpec.angleDeg + rng.range(18, -16));
        const radial = 2.0 * Math.PI * (radialOff + i / spawnCount) + rng.range(0.35, -0.35);
        _q1.setFromAxisAngle(_xAxis, tilt);
        _q2.setFromAxisAngle(_yAxis, radial);
        _q3.copy(_qA).multiply(_q2).multiply(_q1);

        const size = lSpec.size * leafSizeScale * (1 + rng.range(lSpec.sizeVariance, -lSpec.sizeVariance));
        leafAnchors.push({ pos: lOrigin, ori: new THREE.Euler().setFromQuaternion(_q3), size });
      }
    }
  }

  // Compute canopy center & radius for volumetric rounded vertex normals + canopy AO
  const canopyBox = new THREE.Box3();
  for (const a of leafAnchors) canopyBox.expandByPoint(a.pos);
  const canopyCenter = new THREE.Vector3();
  const canopySize = new THREE.Vector3();
  canopyBox.getCenter(canopyCenter);
  canopyBox.getSize(canopySize);
  const canopyRad = Math.max(1.2, canopySize.length() * 0.48);

  const tmpV = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  const tmpOut = new THREE.Vector3();
  const tmpCol = new THREE.Color();
  const quadRotY = new THREE.Euler();

  for (const anchor of leafAnchors) {
    const W = anchor.size;
    const L = anchor.size;
    // Slight inward/outward double-crossed planes create lush 3D volume from EVERY angle
    const planes = isMid ? [0, Math.PI * 0.5] : [0, Math.PI * 0.5];
    for (const rotY of planes) {
      const baseIdx = lVerts.length / 3;
      quadRotY.set(0, rotY, 0);

      // Subtle cup curve on the sprig quad so it never reads as a razor-flat plane
      const corners: Array<[number, number, number, number, number]> = [
        [-W * 0.5, L, -W * 0.06, 0, 1],
        [-W * 0.5, 0, 0, 0, 0],
        [W * 0.5, 0, 0, 1, 0],
        [W * 0.5, L, -W * 0.06, 1, 1],
      ];

      // Guarantee lowest leaf vertex stays strictly >= MIN_CANOPY_CLEARANCE_M above ground
      let minCornerY = Infinity;
      for (const [cx, cy, cz] of corners) {
        tmpV.set(cx, cy, cz).applyEuler(quadRotY).applyEuler(anchor.ori).add(anchor.pos);
        if (tmpV.y < minCornerY) minCornerY = tmpV.y;
      }
      const liftY = minCornerY < MIN_CANOPY_CLEARANCE_M ? MIN_CANOPY_CLEARANCE_M - minCornerY : 0;

      const flatN = new THREE.Vector3(0, 0.25, 1)
        .normalize()
        .applyEuler(quadRotY)
        .applyEuler(anchor.ori)
        .normalize();

      for (const [cx, cy, cz, u, v] of corners) {
        tmpV.set(cx, cy, cz).applyEuler(quadRotY).applyEuler(anchor.ori).add(anchor.pos);
        tmpV.y += liftY;
        lVerts.push(tmpV.x, tmpV.y, tmpV.z);
        lUvs.push(u, v);

        // Volumetric crown normal blend: 72% spherical outward+skyward, 28% local sprig angle
        tmpOut.subVectors(tmpV, canopyCenter);
        const distNorm = THREE.MathUtils.clamp(tmpOut.length() / canopyRad, 0, 1.15);
        tmpOut.y += canopyRad * 0.45;
        tmpOut.normalize();
        tmpN.copy(flatN).lerp(tmpOut, lSpec.normalRoundness).normalize();
        lNorms.push(tmpN.x, tmpN.y, tmpN.z);

        // Smooth inner-canopy ambient occlusion + sunlit upper crown warmth
        const heightBias = THREE.MathUtils.clamp((tmpV.y - canopyBox.min.y) / Math.max(0.5, canopySize.y), 0, 1);
        const occ = THREE.MathUtils.clamp(distNorm * 0.62 + heightBias * 0.48, 0, 1);
        const shade = THREE.MathUtils.lerp(lSpec.innerAo, lSpec.outerLight, occ);
        tmpCol.copy(lSpec.innerTint).lerp(lSpec.outerTint, occ).multiplyScalar(shade);
        lColors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }

      lIdx.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
    }
  }

  const branchesGeo = new THREE.BufferGeometry();
  branchesGeo.setAttribute('position', new THREE.Float32BufferAttribute(bVerts, 3));
  branchesGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bNorms, 3));
  branchesGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUvs, 2));
  branchesGeo.setIndex(bIdx);
  branchesGeo.computeBoundingSphere();

  const leavesGeo = new THREE.BufferGeometry();
  leavesGeo.setAttribute('position', new THREE.Float32BufferAttribute(lVerts, 3));
  leavesGeo.setAttribute('normal', new THREE.Float32BufferAttribute(lNorms, 3));
  leavesGeo.setAttribute('color', new THREE.Float32BufferAttribute(lColors, 3));
  leavesGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lUvs, 2));
  leavesGeo.setIndex(lIdx);
  leavesGeo.computeBoundingSphere();

  const bounds = new THREE.Box3();
  branchesGeo.computeBoundingBox();
  leavesGeo.computeBoundingBox();
  if (branchesGeo.boundingBox) bounds.union(branchesGeo.boundingBox);
  if (leavesGeo.boundingBox) bounds.union(leavesGeo.boundingBox);

  return { branchesGeo, leavesGeo, bounds };
}

/** Measures the lowest leaf vertex Y height (meters) in prototype space for verification tests. */
export function measureTreeMinLeafY(
  species: TreeSpecies,
  seed: number,
  lodDetail: 'high' | 'mid' = 'high',
): number {
  const { branchesGeo, leavesGeo } = buildTreePrototypeGeometries(TREE_SPECS[species], seed, lodDetail);
  const minY = leavesGeo.boundingBox ? leavesGeo.boundingBox.min.y : 0;
  branchesGeo.dispose();
  leavesGeo.dispose();
  return minY;
}

/** Species-specific architectural branching blueprints (calibrated in real-world meters). */
const TREE_SPECS: Record<TreeSpecies, TreeSpec> = {
  // Sculptural spreading Japanese Cherry Blossom (Yoshino Sakura) ~7.2m tall, raised canopy (>=2.25m clearance)
  sakura: {
    barkScale: [1.5, 1.3],
    barkTint: 0x6f5a55,
    branch: {
      levels: 2,
      angle: [0, 48, 42, 34],
      children: [6, 4, 3],
      forceDir: { x: 0, y: 1, z: 0 },
      forceStrength: 0.008,
      gnarliness: [0.07, 0.11, 0.13, 0.1],
      length: [7.2, 3.0, 1.9, 1.0],
      radius: [0.24, 0.5, 0.46, 0.34],
      sections: [8, 5, 3, 2],
      segments: [8, 5, 4, 3],
      start: [0, 0.62, 0.3, 0.2],
      taper: [0.56, 0.68, 0.85, 0.9],
      twist: [0.1, -0.08, 0.06, 0],
    },
    leaves: {
      angleDeg: 50,
      countPerBranch: 5,
      start: 0.2,
      size: 2.2,
      sizeVariance: 0.25,
      subBranchBonus: 3,
      normalRoundness: 0.82,
      innerAo: 0.72,
      outerLight: 0.98,
      innerTint: new THREE.Color(0xe07ea1),
      outerTint: new THREE.Color(0xffe4ed),
    },
  },
  // Majestic rounded city park Oak ~8.0m tall, raised canopy (>=2.25m clearance)
  oak: {
    barkScale: [1.6, 1.2],
    barkTint: 0xc2ae96,
    branch: {
      levels: 2,
      angle: [0, 45, 42, 32],
      children: [6, 4, 3],
      forceDir: { x: 0, y: 1, z: 0 },
      forceStrength: 0.015,
      gnarliness: [0.06, 0.11, 0.13, 0.1],
      length: [7.9, 3.2, 2.0, 1.0],
      radius: [0.26, 0.54, 0.48, 0.36],
      sections: [8, 5, 3, 2],
      segments: [8, 5, 4, 3],
      start: [0, 0.62, 0.32, 0.2],
      taper: [0.55, 0.68, 0.86, 0.9],
      twist: [-0.08, 0.1, 0, 0],
    },
    leaves: {
      angleDeg: 48,
      countPerBranch: 5,
      start: 0.2,
      size: 2.28,
      sizeVariance: 0.25,
      subBranchBonus: 3,
      normalRoundness: 0.8,
      innerAo: 0.64,
      outerLight: 1.02,
      innerTint: new THREE.Color(0x8ab372),
      outerTint: new THREE.Color(0xf0fad9),
    },
  },
  // Airy sunlit Golden Aspen / Autumn Birch ~7.9m tall, raised canopy (>=2.25m clearance)
  golden: {
    barkScale: [1.5, 1.2],
    barkTint: 0xd0c1ad,
    branch: {
      levels: 2,
      angle: [0, 40, 40, 30],
      children: [6, 4, 2],
      forceDir: { x: 0, y: 1, z: 0 },
      forceStrength: 0.025,
      gnarliness: [0.05, 0.08, 0.11, 0.1],
      length: [8.0, 2.8, 1.75, 0.9],
      radius: [0.22, 0.48, 0.44, 0.34],
      sections: [8, 5, 3, 2],
      segments: [8, 5, 4, 3],
      start: [0, 0.58, 0.3, 0.2],
      taper: [0.6, 0.7, 0.85, 0.9],
      twist: [0.06, -0.06, 0, 0],
    },
    leaves: {
      angleDeg: 44,
      countPerBranch: 5,
      start: 0.2,
      size: 2.22,
      sizeVariance: 0.24,
      subBranchBonus: 2,
      normalRoundness: 0.78,
      innerAo: 0.68,
      outerLight: 1.04,
      innerTint: new THREE.Color(0xdf9f3d),
      outerTint: new THREE.Color(0xffefc2),
    },
  },
};

/**
 * Generates a delicate soft fallback blossom/leaf sprite synchronously for frame 0,
 * immediately replaced in-place once real photographic PNG textures finish loading.
 */
function makeFallbackLeafCanvas(species: TreeSpecies): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const rng = new SeededRng(species === 'sakura' ? 501 : species === 'oak' ? 502 : 503);

  ctx.strokeStyle = species === 'sakura' ? '#4a3538' : '#4a3a29';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(64, 128);
  ctx.lineTo(64, 28);
  ctx.stroke();

  const cols =
    species === 'sakura'
      ? ['#f4bfd0', '#fce0ea', '#fff2f7', '#e69db6']
      : species === 'golden'
        ? ['#d69c32', '#e8be4a', '#b87a22', '#f2cf68']
        : ['#3a6e2d', '#508a3b', '#66a149', '#2e5724'];

  for (let i = 0; i < 38; i++) {
    const a = rng.range(Math.PI * 2, 0);
    const r = Math.sqrt(rng.next()) * 44;
    const x = 64 + Math.cos(a) * r;
    const y = 56 + Math.sin(a) * r * 1.05;
    ctx.fillStyle = cols[Math.floor(rng.next() * cols.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, rng.range(11, 6), rng.range(8, 4), rng.range(Math.PI, 0), 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

/**
 * Generates a delicate heart-notched sakura petal / leaf sprite for the instanced
 * falling petal particle system so drifting petals read as real petals close up.
 */
function makePetalSpriteCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.translate(32, 34);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 22);
  ctx.bezierCurveTo(-22, 10, -24, -18, -7, -22);
  ctx.quadraticCurveTo(0, -14, 0, -10);
  ctx.quadraticCurveTo(0, -14, 7, -22);
  ctx.bezierCurveTo(24, -18, 22, 10, 0, 22);
  ctx.closePath();
  ctx.fill();
  return c;
}

interface TreePrototype {
  highBranchesGeo: THREE.BufferGeometry;
  highLeavesGeo: THREE.BufferGeometry;
  midBranchesGeo: THREE.BufferGeometry;
  midLeavesGeo: THREE.BufferGeometry;
  billboardGeo: THREE.PlaneGeometry;
  bounds: THREE.Box3;
}

export interface FoliageAssetBank {
  barkMat: Record<TreeSpecies, THREE.MeshStandardMaterial>;
  leafMat: Record<TreeSpecies, THREE.MeshStandardMaterial>;
  billboardMat: Record<TreeSpecies, THREE.MeshBasicMaterial>;
  prototypes: Record<TreeSpecies, TreePrototype[]>;
  /** Loads real 1K photographic bark PBR maps & alpha-cutout branch sprays and bakes real 3D billboard impostors. */
  loadPhotorealAssets: (renderer: THREE.WebGLRenderer, maxAnisotropy: number) => Promise<void>;
  dispose: () => void;
}

/**
 * Renders an actual 3D tree prototype onto a transparent 256×256 WebGLRenderTarget
 * so far LOD & proxyChunk "still-image" billboards match the real 3D tree silhouette & colors!
 */
function bakeBillboardTexture(
  renderer: THREE.WebGLRenderer,
  proto: TreePrototype,
  barkMat: THREE.MeshStandardMaterial,
  leafMat: THREE.MeshStandardMaterial,
): THREE.WebGLRenderTarget {
  const size = 256;
  const rt = new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const bakeScene = new THREE.Scene();
  const group = new THREE.Group();
  const bMesh = new THREE.Mesh(proto.highBranchesGeo, barkMat);
  const lMesh = new THREE.Mesh(proto.highLeavesGeo, leafMat);
  group.add(bMesh, lMesh);
  bakeScene.add(group);

  // Calibrated outdoor morning lighting matching Mega City's sun/sky palette
  const hemi = new THREE.HemisphereLight(0xd9eaff, 0x7a7462, 1.35);
  bakeScene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.9);
  sun.position.set(10, 14, 12);
  bakeScene.add(sun);
  const fill = new THREE.DirectionalLight(0xc2d8f2, 0.65);
  fill.position.set(-8, 6, -8);
  bakeScene.add(fill);

  const box = proto.bounds;
  const minY = Math.max(0, box.min.y);
  const maxY = box.max.y;
  const height = Math.max(1, maxY - minY);
  const halfSpanX = Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z));
  const halfExtent = Math.max(height * 0.54, halfSpanX * 1.08);
  const centerY = minY + height * 0.5;

  const cam = new THREE.OrthographicCamera(
    -halfExtent,
    halfExtent,
    halfExtent,
    -halfExtent,
    0.1,
    100,
  );
  cam.position.set(0, centerY + 0.25, 22);
  cam.lookAt(0, centerY, 0);

  // Match baked billboard quad world geometry exactly to camera frustum
  const bakedGeo = new THREE.PlaneGeometry(halfExtent * 2, halfExtent * 2);
  bakedGeo.translate(0, centerY, 0);
  proto.billboardGeo.copy(bakedGeo);
  bakedGeo.dispose();

  const prevTarget = renderer.getRenderTarget();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();
  const prevAutoClear = renderer.autoClear;
  const prevToneMapping = renderer.toneMapping;

  renderer.autoClear = true;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, false);
  renderer.render(bakeScene, cam);

  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.autoClear = prevAutoClear;
  renderer.toneMapping = prevToneMapping;

  return rt;
}

export function createFoliageAssetBank(maxAnisotropy: number): FoliageAssetBank {
  const disposables: Array<{ dispose: () => void }> = [];
  const barkMat = {} as Record<TreeSpecies, THREE.MeshStandardMaterial>;
  const leafMat = {} as Record<TreeSpecies, THREE.MeshStandardMaterial>;
  const billboardMat = {} as Record<TreeSpecies, THREE.MeshBasicMaterial>;
  const prototypes = {} as Record<TreeSpecies, TreePrototype[]>;

  const speciesList: TreeSpecies[] = ['sakura', 'oak', 'golden'];

  for (const sp of speciesList) {
    const spec = TREE_SPECS[sp];
    const bm = new THREE.MeshStandardMaterial({
      color: spec.barkTint,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.35,
    });
    applySnowPatchShader(bm, {
      cacheKey: `tree_bark_${sp}`,
      noiseScale: 0.65,
      normalThreshold: 0.36,
      strength: 0.86,
      snowRoughness: 0.9,
    });
    barkMat[sp] = bm;
    disposables.push(bm);

    const fbTex = new THREE.CanvasTexture(makeFallbackLeafCanvas(sp));
    fbTex.colorSpace = THREE.SRGBColorSpace;
    fbTex.anisotropy = Math.max(1, maxAnisotropy);
    disposables.push(fbTex);

    const lm = new THREE.MeshStandardMaterial({
      map: fbTex,
      alphaTest: 0.26,
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: sp === 'sakura' ? 0.84 : 0.86,
      metalness: 0.0,
      envMapIntensity: sp === 'sakura' ? 0.36 : 0.28,
    });
    applySnowPatchShader(lm, {
      cacheKey: `tree_leaf_${sp}`,
      noiseScale: 0.48,
      normalThreshold: 0.22,
      strength: 0.92,
      isFoliage: true,
      snowRoughness: 0.9,
    });
    leafMat[sp] = lm;
    disposables.push(lm);

    const im = new THREE.MeshBasicMaterial({
      map: fbTex,
      alphaTest: 0.22,
      side: THREE.DoubleSide,
      fog: true,
      color: 0xffffff,
    });
    billboardMat[sp] = im;
    disposables.push(im);

    // Build 2 distinct seeded organic prototypes per species (shared across all city trees!)
    const seeds = sp === 'sakura' ? [3011, 7489] : sp === 'oak' ? [4219, 8821] : [5503, 9137];
    const list: TreePrototype[] = [];
    for (const seed of seeds) {
      const high = buildTreePrototypeGeometries(spec, seed, 'high');
      const mid = buildTreePrototypeGeometries(spec, seed, 'mid');
      const h = Math.max(2, high.bounds.max.y - Math.max(0, high.bounds.min.y));
      const bGeo = new THREE.PlaneGeometry(h * 1.15, h * 1.15);
      bGeo.translate(0, h * 0.5, 0);
      list.push({
        highBranchesGeo: high.branchesGeo,
        highLeavesGeo: high.leavesGeo,
        midBranchesGeo: mid.branchesGeo,
        midLeavesGeo: mid.leavesGeo,
        billboardGeo: bGeo,
        bounds: high.bounds,
      });
      disposables.push(high.branchesGeo, high.leavesGeo, mid.branchesGeo, mid.leavesGeo, bGeo);
    }
    prototypes[sp] = list;
  }

  let disposed = false;

  const loadPhotorealAssets = async (renderer: THREE.WebGLRenderer, aniso: number): Promise<void> => {
    const loader = new THREE.TextureLoader();

    const loadTex = async (rel: string, isColor: boolean, repeat = false): Promise<THREE.Texture | null> => {
      try {
        const tex = await loader.loadAsync(`${BASE}assets/trees/${rel}`);
        if (disposed) {
          tex.dispose();
          return null;
        }
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = Math.max(1, aniso);
        if (repeat) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
        } else {
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
        }
        tex.needsUpdate = true;
        disposables.push(tex);
        return tex;
      } catch {
        return null;
      }
    };

    const [
      oakDiff,
      oakNor,
      oakRough,
      birchDiff,
      birchNor,
      birchRough,
      sakuraLeaf,
      oakLeaf,
      aspenLeaf,
    ] = await Promise.all([
      loadTex('bark/oak_color_1k.jpg', true, true),
      loadTex('bark/oak_normal_1k.jpg', false, true),
      loadTex('bark/oak_roughness_1k.jpg', false, true),
      loadTex('bark/birch_color_1k.jpg', true, true),
      loadTex('bark/birch_normal_1k.jpg', false, true),
      loadTex('bark/birch_roughness_1k.jpg', false, true),
      loadTex('leaves/sakura_color.png', true, false),
      loadTex('leaves/oak_color.png', true, false),
      loadTex('leaves/aspen_color.png', true, false),
    ]);

    if (disposed) return;

    // Bind real 1K photographic bark PBR maps
    if (birchDiff) barkMat.sakura.map = birchDiff;
    if (birchNor) {
      barkMat.sakura.normalMap = birchNor;
      barkMat.sakura.normalScale.set(1.1, 1.1);
    }
    if (birchRough) barkMat.sakura.roughnessMap = birchRough;
    barkMat.sakura.needsUpdate = true;

    for (const sp of ['oak', 'golden'] as const) {
      if (oakDiff) barkMat[sp].map = oakDiff;
      if (oakNor) {
        barkMat[sp].normalMap = oakNor;
        barkMat[sp].normalScale.set(1.25, 1.25);
      }
      if (oakRough) barkMat[sp].roughnessMap = oakRough;
      barkMat[sp].needsUpdate = true;
    }

    // Bind real photographic alpha-cutout branch sprays with mipmap-safe alphaTest so distant crowns stay lush!
    if (sakuraLeaf) {
      leafMat.sakura.map = sakuraLeaf;
      leafMat.sakura.alphaTest = 0.28;
      leafMat.sakura.needsUpdate = true;
    }
    if (oakLeaf) {
      leafMat.oak.map = oakLeaf;
      leafMat.oak.alphaTest = 0.3;
      leafMat.oak.needsUpdate = true;
    }
    if (aspenLeaf) {
      leafMat.golden.map = aspenLeaf;
      leafMat.golden.alphaTest = 0.3;
      leafMat.golden.needsUpdate = true;
    }

    // Bake real offscreen 3D snapshot impostors so distant LOD trees match the real 3D trees!
    for (const sp of speciesList) {
      const proto = prototypes[sp][0];
      const rt = bakeBillboardTexture(renderer, proto, barkMat[sp], leafMat[sp]);
      disposables.push(rt);
      // Sync billboardGeo bounds to variant 1 as well
      prototypes[sp][1].billboardGeo.copy(proto.billboardGeo);
      billboardMat[sp].map = rt.texture;
      billboardMat[sp].alphaTest = 0.22;
      billboardMat[sp].needsUpdate = true;
    }
  };

  return {
    barkMat,
    leafMat,
    billboardMat,
    prototypes,
    loadPhotorealAssets,
    dispose: () => {
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Builds a realistic 3-tier LOD tree sharing cached prototype geometries & PBR materials:
 * - Near (0–65m): Full multi-level recursively branched tapered 3D tree + real photographic sprays.
 * - Mid (65–115m): Lower-segment branched 3D tree + fewer sprays (zero shadows).
 * - Far (115m+): Real offscreen-rendered 3D snapshot cross-billboard impostor (only 4 triangles!).
 */
export function buildRealisticTree(
  bank: FoliageAssetBank,
  species: TreeSpecies,
  scale = 1,
  seed = 1,
): THREE.LOD {
  const list = bank.prototypes[species];
  const proto = list[Math.abs(seed) % list.length];
  const bMat = bank.barkMat[species];
  const lMat = bank.leafMat[species];
  const imMat = bank.billboardMat[species];

  // --- Tier 0: HIGH DETAIL (0–65m) ---
  const high = new THREE.Group();
  const hBranches = new THREE.Mesh(proto.highBranchesGeo, bMat);
  hBranches.castShadow = true;
  hBranches.receiveShadow = true;
  const hLeaves = new THREE.Mesh(proto.highLeavesGeo, lMat);
  hLeaves.castShadow = true;
  hLeaves.receiveShadow = true;
  high.add(hBranches, hLeaves);
  high.scale.setScalar(scale);

  // --- Tier 1: MEDIUM DETAIL (65–115m, zero shadows) ---
  const mid = new THREE.Group();
  const mBranches = new THREE.Mesh(proto.midBranchesGeo, bMat);
  const mLeaves = new THREE.Mesh(proto.midLeavesGeo, lMat);
  mid.add(mBranches, mLeaves);
  mid.scale.setScalar(scale);

  // --- Tier 2: FAR REAL-SNAPSHOT BILLBOARD IMPOSTOR (115m+, 4 triangles!) ---
  const far = new THREE.Group();
  const b1 = new THREE.Mesh(proto.billboardGeo, imMat);
  const b2 = new THREE.Mesh(proto.billboardGeo, imMat);
  b2.rotation.y = Math.PI * 0.5;
  far.add(b1, b2);
  far.scale.setScalar(scale);

  const lod = new THREE.LOD();
  lod.name = `tree_${species}`;
  lod.addLevel(high, 0);
  lod.addLevel(mid, 65);
  lod.addLevel(far, 115);
  return lod;
}

/** Creates an ultra-lightweight 4-triangle billboard proxy for out-of-range streamed chunks. */
export function buildTreeProxy(
  bank: FoliageAssetBank,
  species: TreeSpecies,
  scale = 1,
  seed = 1,
): THREE.Group {
  const list = bank.prototypes[species];
  const proto = list[Math.abs(seed) % list.length];
  const imMat = bank.billboardMat[species];
  const farProxy = new THREE.Group();
  const b1 = new THREE.Mesh(proto.billboardGeo, imMat);
  const b2 = new THREE.Mesh(proto.billboardGeo, imMat);
  b2.rotation.y = Math.PI * 0.5;
  farProxy.add(b1, b2);
  farProxy.scale.setScalar(scale);
  return farProxy;
}

interface PetalState {
  x: number;
  y: number;
  z: number;
  ox: number;
  oz: number;
  fallSpeed: number;
  swayPhase: number;
  swayAmp: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  scale: number;
}

const _dummy = new THREE.Object3D();

/**
 * Single-draw-call instanced falling notched cherry blossom petals & drifting leaves system.
 * Zero GC allocations inside update(dt).
 */
export class FallingPetalsSystem {
  readonly mesh: THREE.InstancedMesh;
  private petals: PetalState[] = [];
  private activeCount: number;
  private elapsed = 0;
  private petalTex: THREE.CanvasTexture;

  constructor(
    sources: ReadonlyArray<{ x: number; z: number; species: TreeSpecies }>,
    maxPetals = 260,
  ) {
    this.petalTex = new THREE.CanvasTexture(makePetalSpriteCanvas());
    this.petalTex.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.PlaneGeometry(0.17, 0.15);
    const mat = new THREE.MeshBasicMaterial({
      map: this.petalTex,
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.25,
      opacity: 0.94,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxPetals);
    this.mesh.name = 'falling_sakura_petals';
    this.mesh.frustumCulled = false;

    this.activeCount = maxPetals;
    const rng = new SeededRng(4409);
    const color = new THREE.Color();

    const sakuraSpots = sources.filter((s) => s.species === 'sakura');
    const pool = sakuraSpots.length > 0 ? sakuraSpots : sources;

    const sakuraCols = [0xffc6d9, 0xffdceb, 0xf9a8c4, 0xfff3f7];
    const leafCols = [0xd99e32, 0xe8bc4e, 0x79a84a, 0xc77f28];

    for (let i = 0; i < maxPetals; i++) {
      const src = pool[i % pool.length] ?? { x: 0, z: 0, species: 'sakura' as TreeSpecies };
      const ox = src.x + rng.range(4.8, -4.8);
      const oz = src.z + rng.range(4.8, -4.8);
      const p: PetalState = {
        x: ox,
        y: rng.range(7.2, 0.35),
        z: oz,
        ox,
        oz,
        fallSpeed: rng.range(1.0, 0.44),
        swayPhase: rng.range(Math.PI * 2, 0),
        swayAmp: rng.range(1.25, 0.45),
        rotX: rng.range(Math.PI, 0),
        rotY: rng.range(Math.PI, 0),
        rotZ: rng.range(Math.PI, 0),
        spinX: rng.range(1.4, -1.4),
        spinY: rng.range(1.2, -1.2),
        scale: rng.range(1.38, 0.68),
      };
      this.petals.push(p);

      const isSakura = src.species === 'sakura' || i % 3 !== 0;
      const pal = isSakura ? sakuraCols : leafCols;
      color.setHex(pal[Math.floor(rng.next() * pal.length)]);
      this.mesh.setColorAt(i, color);
      this.writeMatrix(i, p);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private writeMatrix(i: number, p: PetalState): void {
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
    _dummy.scale.setScalar(p.scale);
    _dummy.updateMatrix();
    this.mesh.setMatrixAt(i, _dummy.matrix);
  }

  setActiveCount(count: number): void {
    this.activeCount = Math.max(0, Math.min(this.petals.length, count));
    this.mesh.count = this.activeCount;
  }

  update(dt: number): void {
    this.elapsed += dt;
    const t = this.elapsed;
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.petals[i];
      p.y -= p.fallSpeed * dt;
      p.x += (Math.sin(t * 1.15 + p.swayPhase) * p.swayAmp + 0.34) * dt;
      p.z += Math.cos(t * 0.92 + p.swayPhase * 1.3) * p.swayAmp * 0.65 * dt;
      p.rotX += p.spinX * dt;
      p.rotY += p.spinY * dt;
      if (p.y < 0.14) {
        p.y = 5.4 + ((i * 0.37) % 2.1);
        p.x = p.ox;
        p.z = p.oz;
      }
      this.writeMatrix(i, p);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.petalTex.dispose();
  }
}
