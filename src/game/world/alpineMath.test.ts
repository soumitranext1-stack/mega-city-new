import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALPINE_CONFIG,
  CABIN_TRANSFORM,
  cabinLocalToWorld,
  classifySurfaceWeights,
  getInfiniteChunkCoords,
  isChunkInsideCityCore,
  isInsideCabinRoom,
  resolveCabinCollisions,
  ridgedFbm2,
  sampleAlpineHeight,
  sampleAlpineNormal,
  sampleCabinOrDockGroundY,
  sampleMinCameraFloorY,
  worldToAlpineChunk,
  worldToCabinLocal,
} from './alpineMath.ts';

test('sampleAlpineHeight keeps central Mega City plateau completely flat', () => {
  assert.equal(sampleAlpineHeight(0, 0).height, 0);
  assert.equal(sampleAlpineHeight(120, -180).height, 0);
  assert.equal(sampleAlpineHeight(-240, 240).height, 0);
});

test('ridgedFbm2 produces sharp bounded ridges in [0, 1]', () => {
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < 60; i++) {
    const v = ridgedFbm2(i * 0.43, i * 0.27);
    assert.ok(v >= 0 && v <= 1);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  assert.ok(maxV - minV > 0.25);
});

test('hero alpine lake basin sits below waterLevel and far mountains rise high above it', () => {
  const lakeCenter = sampleAlpineHeight(
    ALPINE_CONFIG.lakeCenterX,
    ALPINE_CONFIG.lakeCenterZ,
  );
  assert.equal(lakeCenter.inLake, true);
  assert.ok(lakeCenter.height < ALPINE_CONFIG.waterLevel - 2.0);

  let maxMountain = -Infinity;
  for (let x = -700; x <= 700; x += 70) {
    for (let z = -800; z <= -430; z += 70) {
      maxMountain = Math.max(maxMountain, sampleAlpineHeight(x, z).height);
    }
  }
  assert.ok(maxMountain > 35);
});

test('classifySurfaceWeights places snow only on high flat areas, rock on steep walls, wet stones at waterline', () => {
  const highFlat = classifySurfaceWeights(38, 0.96);
  assert.ok(highFlat.snow > 0.7, `expected snow on high flat, got ${JSON.stringify(highFlat)}`);

  const highSteep = classifySurfaceWeights(38, 0.35);
  assert.ok(highSteep.rock > 0.75, `expected rock on steep wall, got ${JSON.stringify(highSteep)}`);
  assert.ok(highSteep.snow < 0.05, `expected almost no snow on vertical wall, got ${JSON.stringify(highSteep)}`);

  const waterline = classifySurfaceWeights(ALPINE_CONFIG.waterLevel + 0.1, 0.85);
  assert.ok(waterline.wetStone > 0.7, `expected wet stone at waterline, got ${JSON.stringify(waterline)}`);

  const meadow = classifySurfaceWeights(ALPINE_CONFIG.waterLevel + 5.0, 0.95);
  assert.ok(meadow.grass + meadow.moss > 0.8, `expected grass/moss on mid gentle slope, got ${JSON.stringify(meadow)}`);
});

test('sampleAlpineNormal returns unit-length upward-pointing normals', () => {
  const n = sampleAlpineNormal(12, -310);
  const len = Math.hypot(n.x, n.y, n.z);
  assert.ok(Math.abs(len - 1) < 1e-4);
  assert.ok(n.y > 0.1);
});

test('infinite chunk streaming works cleanly at arbitrarily far coordinates', () => {
  const far = getInfiniteChunkCoords(15420, -9820, 2);
  assert.equal(far.length, 25);
  const center = worldToAlpineChunk(15420, -9820);
  assert.ok(far.some((c) => c.cx === center.cx && c.cz === center.cz));
  assert.equal(isChunkInsideCityCore(0, 0), true);
  assert.equal(isChunkInsideCityCore(center.cx, center.cz), false);
});

test('cabin walls and furniture block movement while doorway stays walkable', () => {
  // Round-trip coordinate transform
  const w = cabinLocalToWorld(1.2, -0.7);
  const back = worldToCabinLocal(w.wx, w.wz);
  assert.ok(Math.abs(back.lx - 1.2) < 1e-6);
  assert.ok(Math.abs(back.lz - -0.7) < 1e-6);

  // Attempting to push straight into the back wall gets pushed back out
  const inBackWall = cabinLocalToWorld(0, -3.05);
  const resBack = resolveCabinCollisions(inBackWall.wx, inBackWall.wz, 0.42);
  const localBack = worldToCabinLocal(resBack.x, resBack.z);
  assert.ok(localBack.lz > -2.6, `expected pushed off back wall, got lz=${localBack.lz}`);

  // Walking straight through open doorway center (lx=0, lz=3.1) passes unobstructed!
  const door = cabinLocalToWorld(0, 3.1);
  const resDoor = resolveCabinCollisions(door.wx, door.wz, 0.42);
  const localDoor = worldToCabinLocal(resDoor.x, resDoor.z);
  assert.ok(Math.abs(localDoor.lx) < 0.01 && Math.abs(localDoor.lz - 3.1) < 0.01);

  // Interior table & fireplace block movement
  const tableHit = cabinLocalToWorld(-0.22, 0.18);
  const resTable = resolveCabinCollisions(tableHit.wx, tableHit.wz, 0.42);
  assert.ok(Math.hypot(resTable.x - tableHit.wx, resTable.z - tableHit.wz) > 0.35);

  // Floor height inside cabin & room check
  const center = cabinLocalToWorld(-0.8, 0.8);
  assert.equal(isInsideCabinRoom(center.wx, center.wz), true);
  assert.equal(sampleCabinOrDockGroundY(center.wx, center.wz, 0.9), CABIN_TRANSFORM.floorY);

  // Camera floor stays strictly above terrain & lake water
  assert.ok(sampleMinCameraFloorY(ALPINE_CONFIG.lakeCenterX, ALPINE_CONFIG.lakeCenterZ) > ALPINE_CONFIG.waterLevel + 0.4);
});
