import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActiveChunks,
  computeCameraRelativeMove,
  computeTrafficTargetSpeed,
  findDistrictAt,
  findNearestLandmark,
  isPointBlockedByCar,
  resolveCircleCircles,
  resolveCircleCollisions,
  resolveCircleOBBs,
  resolvePlayerMovingCollisions,
  resolveQualityPreset,
  resolveStaticWorldCollisions,
  shortestAngleDelta,
  stepNpcWithAvoidance,
  type TrafficAgentState,
  worldToChunk,
  yawToCompassLabel,
} from './rules';
import { PEDESTRIAN_PATHS, ROAD_HALF_WIDTH, ALL_ROAD_LINES } from './world/districts';
import { measureTreeMinLeafY, type TreeSpecies } from './world/foliage';

test('worldToChunk maps positive and negative world coordinates accurately', () => {
  assert.deepEqual(worldToChunk(0, 0, 40), { cx: 0, cz: 0 });
  assert.deepEqual(worldToChunk(39.9, -0.1, 40), { cx: 0, cz: -1 });
  assert.deepEqual(worldToChunk(-40, 80, 40), { cx: -1, cz: 2 });
});

test('computeActiveChunks returns only chunks within Chebyshev radius', () => {
  const keys = ['-1,-1', '0,0', '1,0', '2,0', '0,3'];
  const active = computeActiveChunks(10, 10, 40, 1, keys);
  assert.equal(active.has('-1,-1'), true);
  assert.equal(active.has('0,0'), true);
  assert.equal(active.has('1,0'), true);
  assert.equal(active.has('2,0'), false);
  assert.equal(active.has('0,3'), false);
});

test('resolveCircleCollisions pushes player smoothly off AABB and clamps to world bound', () => {
  const colliders = [{ minX: 0, maxX: 10, minZ: 0, maxZ: 10 }];
  const hit = resolveCircleCollisions(-0.2, 5, 0.5, colliders, 100);
  assert.equal(hit.collided, true);
  assert.ok(Math.abs(hit.x - -0.5) < 1e-4);
  assert.equal(hit.z, 5);

  const clamped = resolveCircleCollisions(120, -150, 0.5, [], 100);
  assert.equal(clamped.collided, true);
  assert.equal(clamped.x, 99.5);
  assert.equal(clamped.z, -99.5);
});

test('resolveCircleOBBs pushes player out of rotated and moving vehicles', () => {
  const yaw = Math.PI * 0.5;
  const car = {
    x: 10,
    z: 0,
    cos: Math.cos(yaw),
    sin: Math.sin(yaw),
    halfW: 1.0,
    halfL: 2.4,
  };
  // Car rotated 90 deg spans ~X:[7.6, 12.4], Z:[-1.0, 1.0]
  const sideHit = resolveCircleOBBs(10, 1.1, 0.42, [car], 100);
  assert.equal(sideHit.collided, true);
  assert.ok(sideHit.z >= 1.41);

  const insideHit = resolveCircleOBBs(10, 0.3, 0.42, [car], 100);
  assert.equal(insideHit.collided, true);
  assert.ok(Math.abs(insideHit.z) >= 1.4);

  const miss = resolveCircleOBBs(10, 5, 0.42, [car], 100);
  assert.equal(miss.collided, false);
  assert.equal(miss.z, 5);
});

test('shortestAngleDelta wraps across PI boundary correctly', () => {
  const delta = shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(delta - 0.2) < 1e-6);
});

test('findDistrictAt and findNearestLandmark locate matching entries', () => {
  const districts = [
    {
      id: 'plaza',
      name: 'Central Plaza',
      shortLabel: 'Plaza',
      accentHex: '#C5A25D',
      description: 'Center',
      minX: -20,
      maxX: 20,
      minZ: -20,
      maxZ: 20,
    },
    {
      id: 'workshop',
      name: 'Artisan Quarter',
      shortLabel: 'Artisan',
      accentHex: '#D4822A',
      description: 'Workshops',
      minX: -80,
      maxX: -20,
      minZ: 20,
      maxZ: 80,
    },
  ];
  assert.equal(findDistrictAt(0, 0, districts).id, 'plaza');
  assert.equal(findDistrictAt(-40, 40, districts).id, 'workshop');

  const landmarks = [
    {
      id: 'bench',
      name: 'Joinery Bench',
      districtId: 'workshop',
      role: 'Workshop',
      description: 'Bench',
      x: -40,
      z: 40,
      radius: 6,
      accentHex: '#D4822A',
      milestoneNote: 'M3',
    },
  ];
  assert.equal(findNearestLandmark(-42, 41, landmarks)?.landmark.id, 'bench');
  assert.equal(findNearestLandmark(0, 0, landmarks), null);
});

test('computeCameraRelativeMove moves forward along camera direction', () => {
  const north = computeCameraRelativeMove(0, 1, 0);
  assert.ok(Math.abs(north.x) < 1e-6);
  assert.ok(Math.abs(north.z - -1) < 1e-6);

  const east = computeCameraRelativeMove(1, 0, 0);
  assert.ok(Math.abs(east.x - 1) < 1e-6);
  assert.ok(Math.abs(east.z) < 1e-6);
});

test('resolveQualityPreset and yawToCompassLabel behave as expected', () => {
  assert.equal(
    resolveQualityPreset('auto', { isSoftwareGl: true, isTouchDevice: false, hardwareCores: 16 }),
    'low',
  );
  assert.equal(
    resolveQualityPreset('auto', { isSoftwareGl: false, isTouchDevice: true, hardwareCores: 8 }),
    'balanced',
  );
  assert.equal(
    resolveQualityPreset('high', { isSoftwareGl: true, isTouchDevice: true, hardwareCores: 2 }),
    'high',
  );
  assert.equal(yawToCompassLabel(0), 'N');
  assert.equal(yawToCompassLabel(-Math.PI / 2), 'E');
  assert.equal(yawToCompassLabel(Math.PI), 'S');
});

test('resolveCircleCircles and resolveStaticWorldCollisions block trees, fountain, and angled props', () => {
  const tree = { x: 10, z: 10, r: 0.45 };
  const fountain = { x: 0, z: 0, r: 7.15 };
  const angledBench = {
    x: -12,
    z: 0,
    cos: Math.cos(Math.PI / 4),
    sin: Math.sin(Math.PI / 4),
    halfW: 0.95,
    halfL: 0.35,
  };
  const wall = { minX: 20, maxX: 24, minZ: -5, maxZ: 5 };

  const cHit = resolveCircleCircles(10.2, 10, 0.42, [tree], 100);
  assert.equal(cHit.collided, true);
  assert.ok(Math.hypot(cHit.x - tree.x, cHit.z - tree.z) >= 0.42 + tree.r - 1e-4);

  const fHit = resolveStaticWorldCollisions(5.0, 0, 0.42, [wall], [fountain, tree], [angledBench], 100);
  assert.equal(fHit.collided, true);
  assert.ok(Math.hypot(fHit.x, fHit.z) >= 7.15 + 0.42 - 1e-4);

  const bHit = resolveStaticWorldCollisions(-12, 0.1, 0.42, [wall], [fountain, tree], [angledBench], 100);
  assert.equal(bHit.collided, true);
  assert.ok(Math.hypot(bHit.x - angledBench.x, bHit.z - angledBench.z) > 0.3);

  // Corner intersection between wall and circular tree remains clear of both
  const cornerTree = { x: 19.6, z: 0, r: 0.5 };
  const cornerHit = resolveStaticWorldCollisions(19.9, 0.05, 0.42, [wall], [cornerTree], [], 100);
  assert.equal(cornerHit.collided, true);
  assert.ok(cornerHit.x <= wall.minX - 0.42 + 1e-3);
});

test('resolvePlayerMovingCollisions caps shove and never pushes player inside static walls', () => {
  const wall = { minX: 0, maxX: 5, minZ: -10, maxZ: 10 };
  const car = { x: -1.4, z: 0, cos: 1, sin: 0, halfW: 1.0, halfL: 2.3, speed: 9.0 };
  const npc = { x: -0.5, z: 0.1, r: 0.42 };

  // Player squeezed between wall on right (x=0) and moving car on left
  const res = resolvePlayerMovingCollisions(-0.43, 0, 0.42, [wall], [], [], [car], [npc], 100);
  assert.equal(res.hitDynamic, true);
  assert.ok(res.x <= wall.minX - 0.42 + 1e-3, 'player must not be pushed inside static wall');
  assert.ok(Math.hypot(res.x - -0.43, res.z - 0) <= 1.2, 'player must not be thrown far away');

  // High-penetration moving car hit caps displacement cleanly
  const openCar = { x: 50, z: 50, cos: 1, sin: 0, halfW: 1.0, halfL: 2.3, speed: 10 };
  const openRes = resolvePlayerMovingCollisions(50, 50, 0.42, [], [], [], [openCar], [], 100, 0.65);
  assert.equal(openRes.hitDynamic, true);
  assert.ok(Math.hypot(openRes.x - 50, openRes.z - 50) <= 0.65 + 1e-4);
});

function makeCar(overrides: Partial<TrafficAgentState>): TrafficAgentState {
  return {
    index: 0,
    x: 0,
    z: 0,
    cos: 1, // yaw=0 -> forward +Z
    sin: 0,
    halfW: 0.95,
    halfL: 2.25,
    cruiseSpeed: 10,
    speed: 10,
    distToCorner: 40,
    ...overrides,
  };
}

test('computeTrafficTargetSpeed keeps safe car gaps, slows at turns, yields at intersections, and brakes for pedestrians', () => {
  // 1. Same-lane car too close ahead -> full stop
  const rear = makeCar({ index: 0, x: 0, z: 0 });
  const leadClose = makeCar({ index: 1, x: 0, z: 6.5, speed: 0 }); // bumper gap = 6.5 - 4.5 = 2.0 <= 3.0
  assert.equal(computeTrafficTargetSpeed(rear, [rear, leadClose], []), 0);

  // 2. Same-lane car at mid following gap -> slows below cruise
  const leadMid = makeCar({ index: 1, x: 0, z: 12.5, speed: 4 }); // bumper gap = 8.0
  const followTarget = computeTrafficTargetSpeed(rear, [rear, leadMid], []);
  assert.ok(followTarget > 0 && followTarget < rear.cruiseSpeed);

  // 3. Approaching 90° corner -> slows down smoothly
  const cornerCar = makeCar({ distToCorner: 5.0 });
  const cornerTarget = computeTrafficTargetSpeed(cornerCar, [cornerCar], []);
  assert.ok(cornerTarget < cornerCar.cruiseSpeed * 0.65 && cornerTarget > 0);

  // 4. Crossing intersection yield: deterministic priority avoids double-stop deadlock
  const carA = makeCar({ index: 0, x: 0, z: 0, cos: 1, sin: 0, speed: 4 }); // heading +Z toward (0, 6)
  const carB = makeCar({ index: 1, x: -6, z: 6, cos: 0, sin: 1, speed: 4 }); // heading +X toward (0, 6)
  const speedA = computeTrafficTargetSpeed(carA, [carA, carB], []);
  const speedB = computeTrafficTargetSpeed(carB, [carA, carB], []);
  assert.ok(speedA > 0 || speedB > 0, 'intersection tie-breaker must prevent permanent deadlock');
  assert.ok(speedA < carA.cruiseSpeed || speedB < carB.cruiseSpeed, 'crossing cars must yield/slow');

  // 5. Pedestrian/player directly ahead -> full stop
  const solo = makeCar({});
  assert.equal(computeTrafficTargetSpeed(solo, [solo], [{ x: 0.2, z: 4.8, radius: 0.42 }]), 0);
});

test('isPointBlockedByCar and stepNpcWithAvoidance keep NPCs out of moving cars and around obstacles without jams', () => {
  const movingCar = { x: 0, z: 0, cos: 1, sin: 0, halfW: 0.95, halfL: 2.25, speed: 9.0 };
  assert.equal(isPointBlockedByCar(0, 6.0, 0.42, [movingCar]), true);
  assert.equal(isPointBlockedByCar(0, -10.0, 0.42, [movingCar]), false);
  assert.equal(isPointBlockedByCar(4.5, 6.0, 0.42, [movingCar]), false);

  // NPC whose next step enters moving car corridor waits safely in place
  const waitRes = stepNpcWithAvoidance({
    index: 0,
    x: 0,
    z: 4.5,
    goalX: 0,
    goalZ: 12,
    speed: 1.5,
    radius: 0.42,
    waitTimer: 0,
    dt: 0.05,
    otherNpcs: [],
    player: null,
    cars: [movingCar],
    aabbs: [],
    staticCircles: [],
    staticBoxes: [],
    worldBound: 100,
  });
  assert.equal(waitRes.movedSpeed, 0);
  assert.equal(waitRes.z, 4.5);
  assert.ok(waitRes.waitTimer > 0);

  // NPC avoids static tree in direct line
  const tree = { x: 0, z: 2.0, r: 0.5 };
  const avoidRes = stepNpcWithAvoidance({
    index: 0,
    x: 0,
    z: 1.0,
    goalX: 0,
    goalZ: 6.0,
    speed: 1.6,
    radius: 0.42,
    waitTimer: 0,
    dt: 0.05,
    otherNpcs: [],
    player: null,
    cars: [],
    aabbs: [],
    staticCircles: [tree],
    staticBoxes: [],
    worldBound: 100,
  });
  assert.ok(Math.hypot(avoidRes.x - tree.x, avoidRes.z - tree.z) >= 0.42 + tree.r - 1e-4);

  // NPC meeting another NPC head-on sidesteps cleanly instead of overlapping or jamming
  const headOn = stepNpcWithAvoidance({
    index: 0,
    x: 0,
    z: 0,
    goalX: 0,
    goalZ: 10,
    speed: 1.6,
    radius: 0.42,
    waitTimer: 0,
    dt: 0.05,
    otherNpcs: [{ x: 0, z: 1.1, r: 0.42 }],
    player: null,
    cars: [],
    aabbs: [],
    staticCircles: [],
    staticBoxes: [],
    worldBound: 100,
  });
  assert.ok(Math.abs(headOn.x) > 0.01, 'NPC should sidestep laterally when meeting another NPC');
  assert.ok(headOn.movedSpeed > 0);
});

test('all tree species and LOD prototypes keep lowest leaves at least 2.2m above ground', () => {
  const cases: Array<[TreeSpecies, number[]]> = [
    ['sakura', [3011, 7489]],
    ['oak', [4219, 8821]],
    ['golden', [5503, 9137]],
  ];
  for (const [species, seeds] of cases) {
    for (const seed of seeds) {
      for (const lod of ['high', 'mid'] as const) {
        const minLeafY = measureTreeMinLeafY(species, seed, lod);
        assert.ok(
          minLeafY >= 2.2,
          `Tree ${species} (seed ${seed}, ${lod}) min leaf Y was ${minLeafY.toFixed(3)}m (< 2.2m)`,
        );
      }
    }
  }
});

test('pedestrian patrol paths stay on sidewalks clear of roads and central fountain', () => {
  for (let p = 0; p < PEDESTRIAN_PATHS.length; p++) {
    const path = PEDESTRIAN_PATHS[p];
    for (const pt of path) {
      assert.ok(Math.hypot(pt.x, pt.z) > 8.5, `path ${p} point enters central fountain`);
      for (const rc of ALL_ROAD_LINES) {
        assert.ok(
          Math.abs(pt.x - rc) > ROAD_HALF_WIDTH + 0.5 && Math.abs(pt.z - rc) > ROAD_HALF_WIDTH + 0.5,
          `path ${p} point (${pt.x}, ${pt.z}) sits too close to road ${rc}`,
        );
      }
    }
  }
});
