import * as THREE from 'three';
import {
  ALPINE_CONFIG,
  classifySurfaceWeights,
  isInsideCabinRoom,
  sampleAlpineHeight,
  sampleAlpineNormal,
  sampleCabinOrDockGroundY,
} from './alpineMath';

interface WaterRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  startScale: number;
  growSpeed: number;
  active: boolean;
}

interface SnowFootprint {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  active: boolean;
}

interface SprayParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  active: boolean;
  isSnow: boolean;
}

export interface SurfaceWalkEffects {
  group: THREE.Group;
  update: (params: {
    dt: number;
    playerX: number;
    playerY: number;
    playerZ: number;
    playerYaw: number;
    speed: number;
    grounded: boolean;
    justLanded: boolean;
    isSnowWeather: boolean;
  }) => { waterWake: number; inWater: boolean; onSnow: boolean };
  dispose: () => void;
}

function createFootprintTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 128);

  // Soft recessed cool-blue boot sole imprint + crisp heel
  ctx.fillStyle = 'rgba(110, 140, 185, 0.72)';
  ctx.beginPath();
  ctx.ellipse(32, 42, 18, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(32, 92, 13, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createRadialGradient(32, 42, 2, 32, 42, 22);
  g.addColorStop(0, 'rgba(65, 92, 140, 0.55)');
  g.addColorStop(1, 'rgba(65, 92, 140, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(32, 42, 19, 29, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Interactive footstep surface feedback for Alpine Lake wading & snow walking:
 * - Water: expanding concentric ripple rings + sparkling splash droplets + shader wake strength
 * - Snow: alternating left/right indented cool-blue footprints + soft drifting snow puffs
 */
export function createSurfaceWalkEffects(): SurfaceWalkEffects {
  const group = new THREE.Group();
  group.name = 'surface_walk_effects';

  const ringGeo = new THREE.RingGeometry(0.28, 0.42, 28);
  ringGeo.rotateX(-Math.PI * 0.5);

  const rings: WaterRing[] = [];
  for (let i = 0; i < 24; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd8f1ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    rings.push({
      mesh,
      mat,
      age: 0,
      maxAge: 1.4,
      startScale: 0.4,
      growSpeed: 2.3,
      active: false,
    });
  }

  const fpTex = createFootprintTexture();
  const fpGeo = new THREE.PlaneGeometry(0.28, 0.46);
  fpGeo.rotateX(-Math.PI * 0.5);
  const footprints: SnowFootprint[] = [];
  for (let i = 0; i < 72; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: fpTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const mesh = new THREE.Mesh(fpGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    footprints.push({ mesh, mat, age: 0, maxAge: 14, active: false });
  }

  // Shared spray points pool for both water droplets & snow puffs
  const MAX_PARTICLES = 140;
  const particles: SprayParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 0.65,
    active: false,
    isSnow: false,
  }));
  const pPosArr = new Float32Array(MAX_PARTICLES * 3);
  const pColArr = new Float32Array(MAX_PARTICLES * 3);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPosArr, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pColArr, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.2,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const pPoints = new THREE.Points(pGeo, pMat);
  pPoints.frustumCulled = false;
  group.add(pPoints);

  let ringIdx = 0;
  let fpIdx = 0;
  let pIdx = 0;
  let stepDistAccum = 0;
  let stepLeft = true;
  let waterWake = 0;
  let lastX = 0;
  let lastZ = 0;
  let initialized = false;
  const _up = new THREE.Vector3(0, 1, 0);
  const _nrm = new THREE.Vector3();
  const _qSlope = new THREE.Quaternion();
  const _qYaw = new THREE.Quaternion();

  const spawnWaterRing = (x: number, z: number, big = false) => {
    const r = rings[ringIdx];
    ringIdx = (ringIdx + 1) % rings.length;
    r.active = true;
    r.age = 0;
    r.maxAge = big ? 1.8 : 1.3;
    r.startScale = big ? 0.55 : 0.34;
    r.growSpeed = big ? 3.2 : 2.1;
    r.mesh.position.set(x, ALPINE_CONFIG.waterLevel + 0.04, z);
    r.mesh.scale.setScalar(r.startScale);
    r.mesh.visible = true;
    r.mat.opacity = big ? 0.82 : 0.62;
  };

  const spawnFootprint = (x: number, y: number, z: number, yaw: number, isLeft: boolean, nx: number, ny: number, nz: number) => {
    const fp = footprints[fpIdx];
    fpIdx = (fpIdx + 1) % footprints.length;
    const latOffset = isLeft ? -0.14 : 0.14;
    const ox = Math.cos(yaw) * latOffset;
    const oz = -Math.sin(yaw) * latOffset;
    fp.active = true;
    fp.age = 0;
    fp.maxAge = 16.0;
    fp.mesh.position.set(x + ox, y + 0.035, z + oz);
    _nrm.set(nx, ny, nz).normalize();
    _qSlope.setFromUnitVectors(_up, _nrm);
    _qYaw.setFromAxisAngle(_up, yaw);
    fp.mesh.quaternion.copy(_qSlope).multiply(_qYaw);
    fp.mesh.visible = true;
    fp.mat.opacity = 0.72;
  };

  const spawnBurst = (x: number, y: number, z: number, count: number, isSnow: boolean, strength: number) => {
    for (let i = 0; i < count; i++) {
      const p = particles[pIdx];
      pIdx = (pIdx + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const spd = (0.45 + Math.random() * 1.15) * strength;
      p.active = true;
      p.isSnow = isSnow;
      p.age = 0;
      p.maxAge = isSnow ? 0.65 + Math.random() * 0.45 : 0.42 + Math.random() * 0.3;
      p.pos.set(x + Math.cos(a) * 0.16, y + 0.08, z + Math.sin(a) * 0.16);
      p.vel.set(
        Math.cos(a) * spd,
        (isSnow ? 0.85 : 1.75) + Math.random() * (isSnow ? 0.9 : 1.4) * strength,
        Math.sin(a) * spd,
      );
    }
  };

  const update: SurfaceWalkEffects['update'] = ({
    dt,
    playerX,
    playerY,
    playerZ,
    playerYaw,
    speed,
    grounded,
    justLanded,
    isSnowWeather,
  }) => {
    if (!initialized) {
      lastX = playerX;
      lastZ = playerZ;
      initialized = true;
    }

    const moveDist = Math.hypot(playerX - lastX, playerZ - lastZ);
    lastX = playerX;
    lastZ = playerZ;

    const outsideCity =
      Math.abs(playerX) > ALPINE_CONFIG.cityHalfExtent ||
      Math.abs(playerZ) > ALPINE_CONFIG.cityHalfExtent;
    const indoors = outsideCity && isInsideCabinRoom(playerX, playerZ);
    let inWater = false;
    let onSnow = false;
    let groundY = playerY;
    let nrm = { x: 0, y: 1, z: 0 };

    if (outsideCity && !indoors) {
      const sample = sampleAlpineHeight(playerX, playerZ);
      const structureY = sampleCabinOrDockGroundY(playerX, playerZ, sample.height);
      if (structureY === null) {
        if (sample.inLake || sample.height < ALPINE_CONFIG.waterLevel + 0.12) {
          inWater = true;
          groundY = ALPINE_CONFIG.waterLevel;
        } else {
          groundY = sample.height;
          nrm = sampleAlpineNormal(playerX, playerZ);
          const weights = classifySurfaceWeights(groundY, nrm.y);
          onSnow = weights.snow > 0.25 || isSnowWeather;
        }
      }
    } else if (!indoors && isSnowWeather) {
      onSnow = true;
    }

    // Drive smooth water wake intensity fed directly to planar-reflection lake shader
    const wakeTarget = inWater && (speed > 0.3 || !grounded) ? Math.min(1.5, 0.35 + speed * 0.18) : inWater ? 0.18 : 0;
    waterWake += (wakeTarget - waterWake) * Math.min(1, dt * (wakeTarget > waterWake ? 8 : 2.5));

    if (justLanded && inWater) {
      spawnWaterRing(playerX, playerZ, true);
      spawnBurst(playerX, ALPINE_CONFIG.waterLevel, playerZ, 18, false, 1.35);
      waterWake = Math.max(waterWake, 1.5);
    } else if (justLanded && onSnow) {
      spawnFootprint(playerX, groundY, playerZ, playerYaw, true, nrm.x, nrm.y, nrm.z);
      spawnFootprint(playerX, groundY, playerZ, playerYaw, false, nrm.x, nrm.y, nrm.z);
      spawnBurst(playerX, groundY, playerZ, 16, true, 1.25);
    }

    if (grounded && moveDist > 0.005 && moveDist < 4.0) {
      stepDistAccum += moveDist;
      const stepStride = speed > 4.5 ? 0.85 : 0.68;
      if (stepDistAccum >= stepStride) {
        stepDistAccum = 0;
        stepLeft = !stepLeft;
        if (inWater) {
          spawnWaterRing(playerX, playerZ, speed > 4.8);
          spawnBurst(playerX, ALPINE_CONFIG.waterLevel, playerZ, speed > 4.8 ? 10 : 6, false, 0.85);
        } else if (onSnow) {
          spawnFootprint(playerX, groundY, playerZ, playerYaw, stepLeft, nrm.x, nrm.y, nrm.z);
          spawnBurst(playerX, groundY, playerZ, speed > 4.8 ? 9 : 5, true, 0.75);
        }
      }
    }

    // Update expanding water ripple rings
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.maxAge;
      const sc = r.startScale + r.age * r.growSpeed;
      r.mesh.scale.set(sc, 1, sc);
      r.mat.opacity = (1 - t) * (1 - t) * 0.68;
    }

    // Update fading snow footprints
    for (let i = 0; i < footprints.length; i++) {
      const fp = footprints[i];
      if (!fp.active) continue;
      fp.age += dt;
      if (fp.age >= fp.maxAge) {
        fp.active = false;
        fp.mesh.visible = false;
        continue;
      }
      const fade = fp.age > fp.maxAge * 0.6 ? 1 - (fp.age - fp.maxAge * 0.6) / (fp.maxAge * 0.4) : 1;
      fp.mat.opacity = fade * 0.72;
    }

    // Update splash water droplets & soft snow puffs
    let activeCount = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) {
        pPosArr[i * 3 + 1] = -9999;
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        pPosArr[i * 3 + 1] = -9999;
        continue;
      }
      activeCount++;
      p.vel.y -= (p.isSnow ? 2.4 : 7.8) * dt;
      p.pos.addScaledVector(p.vel, dt);
      pPosArr[i * 3] = p.pos.x;
      pPosArr[i * 3 + 1] = p.pos.y;
      pPosArr[i * 3 + 2] = p.pos.z;
      if (p.isSnow) {
        pColArr[i * 3] = 0.9;
        pColArr[i * 3 + 1] = 0.95;
        pColArr[i * 3 + 2] = 1.0;
      } else {
        pColArr[i * 3] = 0.76;
        pColArr[i * 3 + 1] = 0.91;
        pColArr[i * 3 + 2] = 1.0;
      }
    }
    pPoints.visible = activeCount > 0;
    (pGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    return { waterWake, inWater, onSnow };
  };

  const dispose = () => {
    ringGeo.dispose();
    for (const r of rings) r.mat.dispose();
    fpGeo.dispose();
    fpTex.dispose();
    for (const fp of footprints) fp.mat.dispose();
    pGeo.dispose();
    pMat.dispose();
  };

  return { group, update, dispose };
}
