import {
  type CircleCollider,
  type ColliderAABB,
  type DistrictMeta,
  type DynamicBoxCollider,
  type LandmarkDef,
  type QualityPreset,
  type ResolvedQuality,
} from './config';

/** Returns a deterministic chunk key for grid cell (cx, cz). */
export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Converts world coordinate (x, z) to chunk grid indices. */
export function worldToChunk(
  x: number,
  z: number,
  chunkSize: number,
): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / chunkSize),
    cz: Math.floor(z / chunkSize),
  };
}

/** Computes the set of active chunk keys within Chebyshev radius around player. */
export function computeActiveChunks(
  playerX: number,
  playerZ: number,
  chunkSize: number,
  radius: number,
  availableKeys: Iterable<string>,
): Set<string> {
  const { cx, cz } = worldToChunk(playerX, playerZ, chunkSize);
  const active = new Set<string>();
  for (const key of availableKeys) {
    const [sx, sz] = key.split(',').map(Number);
    if (Math.abs(sx - cx) <= radius && Math.abs(sz - cz) <= radius) {
      active.add(key);
    }
  }
  return active;
}

/** Shortest signed angle delta in [-PI, PI]. */
export function shortestAngleDelta(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Frame-rate independent exponential damping toward target. */
export function dampValue(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  const factor = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + (target - current) * factor;
}

/** Smoothly damps an angle along the shortest arc. */
export function dampAngle(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  const delta = shortestAngleDelta(current, target);
  const factor = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + delta * factor;
}

/** Resolves a circle-vs-AABB overlap and clamps inside playable world bounds. */
export function resolveCircleCollisions(
  x: number,
  z: number,
  radius: number,
  colliders: readonly ColliderAABB[],
  worldBound: number,
): { x: number; z: number; collided: boolean } {
  let rx = Math.max(-worldBound + radius, Math.min(worldBound - radius, x));
  let rz = Math.max(-worldBound + radius, Math.min(worldBound - radius, z));
  let collided = rx !== x || rz !== z;

  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    const closestX = Math.max(box.minX, Math.min(box.maxX, rx));
    const closestZ = Math.max(box.minZ, Math.min(box.maxZ, rz));
    const dx = rx - closestX;
    const dz = rz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      collided = true;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
      } else {
        // Inside AABB fallback: push out along nearest face.
        const left = Math.abs(rx - box.minX);
        const right = Math.abs(box.maxX - rx);
        const top = Math.abs(rz - box.minZ);
        const bottom = Math.abs(box.maxZ - rz);
        const minPen = Math.min(left, right, top, bottom);
        if (minPen === left) rx = box.minX - radius;
        else if (minPen === right) rx = box.maxX + radius;
        else if (minPen === top) rz = box.minZ - radius;
        else rz = box.maxZ + radius;
      }
    }
  }

  return { x: rx, z: rz, collided };
}

/**
 * Resolves a circle-vs-oriented-box (OBB) overlap against moving vehicles.
 * Local box forward (+Z) is rotated by yaw where cos = cos(yaw), sin = sin(yaw).
 */
export function resolveCircleOBBs(
  x: number,
  z: number,
  radius: number,
  boxes: readonly DynamicBoxCollider[],
  worldBound: number,
): { x: number; z: number; collided: boolean } {
  let rx = x;
  let rz = z;
  let collided = false;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const relX = rx - b.x;
    const relZ = rz - b.z;
    // Rotate world offset into vehicle local frame (inverse of Three.js Y rotation)
    const lx = relX * b.cos - relZ * b.sin;
    const lz = relX * b.sin + relZ * b.cos;

    const cx = Math.max(-b.halfW, Math.min(b.halfW, lx));
    const cz = Math.max(-b.halfL, Math.min(b.halfL, lz));
    const dx = lx - cx;
    const dz = lz - cz;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      collided = true;
      let pushLX = 0;
      let pushLZ = 0;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pushLX = (dx / dist) * push;
        pushLZ = (dz / dist) * push;
      } else {
        // Inside vehicle hull fallback: eject out along nearest side/bumper
        const penX = b.halfW - Math.abs(lx) + radius;
        const penZ = b.halfL - Math.abs(lz) + radius;
        if (penX < penZ) {
          pushLX = lx >= 0 ? penX : -penX;
        } else {
          pushLZ = lz >= 0 ? penZ : -penZ;
        }
      }
      // Rotate push vector back to world XZ
      rx += pushLX * b.cos + pushLZ * b.sin;
      rz += -pushLX * b.sin + pushLZ * b.cos;
    }
  }

  if (collided) {
    rx = Math.max(-worldBound + radius, Math.min(worldBound - radius, rx));
    rz = Math.max(-worldBound + radius, Math.min(worldBound - radius, rz));
  }
  return { x: rx, z: rz, collided };
}

/** Resolves circle-vs-circle overlaps (trees, fountain, poles, NPCs). Optionally caps push magnitude. */
export function resolveCircleCircles(
  x: number,
  z: number,
  radius: number,
  circles: readonly CircleCollider[],
  worldBound: number,
  maxPushPerStep = Infinity,
): { x: number; z: number; collided: boolean } {
  let rx = x;
  let rz = z;
  let collided = false;
  const startX = x;
  const startZ = z;

  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    const minDist = radius + c.r;
    const dx = rx - c.x;
    const dz = rz - c.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      collided = true;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
      } else {
        rx += minDist;
      }
    }
  }

  if (collided && Number.isFinite(maxPushPerStep)) {
    const pdx = rx - startX;
    const pdz = rz - startZ;
    const pLen = Math.hypot(pdx, pdz);
    if (pLen > maxPushPerStep) {
      const k = maxPushPerStep / pLen;
      rx = startX + pdx * k;
      rz = startZ + pdz * k;
    }
  }

  if (collided) {
    rx = Math.max(-worldBound + radius, Math.min(worldBound - radius, rx));
    rz = Math.max(-worldBound + radius, Math.min(worldBound - radius, rz));
  }
  return { x: rx, z: rz, collided };
}

/**
 * Multi-pass static world collision resolver handling axis-aligned AABBs,
 * circular colliders (fountain, trees, poles, bins), and static rotated OBBs
 * (angled benches, diagonal parked Ferraris).
 */
export function resolveStaticWorldCollisions(
  x: number,
  z: number,
  radius: number,
  aabbs: readonly ColliderAABB[],
  circles: readonly CircleCollider[],
  staticBoxes: readonly DynamicBoxCollider[],
  worldBound: number,
): { x: number; z: number; collided: boolean } {
  let rx = x;
  let rz = z;
  let any = false;

  for (let pass = 0; pass < 2; pass++) {
    const rBox =
      staticBoxes.length > 0
        ? resolveCircleOBBs(rx, rz, radius, staticBoxes, worldBound)
        : { x: rx, z: rz, collided: false };
    const rCirc =
      circles.length > 0
        ? resolveCircleCircles(rBox.x, rBox.z, radius, circles, worldBound)
        : { x: rBox.x, z: rBox.z, collided: false };
    const rAabb = resolveCircleCollisions(rCirc.x, rCirc.z, radius, aabbs, worldBound);
    rx = rAabb.x;
    rz = rAabb.z;
    if (rBox.collided || rCirc.collided || rAabb.collided) any = true;
    else break;
  }

  return { x: rx, z: rz, collided: any };
}

/**
 * Resolves moving vehicle OBBs & NPC circles safely without ever throwing the
 * player far away or wedging them inside static walls.
 */
export function resolvePlayerMovingCollisions(
  x: number,
  z: number,
  radius: number,
  aabbs: readonly ColliderAABB[],
  circles: readonly CircleCollider[],
  staticBoxes: readonly DynamicBoxCollider[],
  movingCars: readonly DynamicBoxCollider[],
  npcCircles: readonly CircleCollider[],
  worldBound: number,
  maxDynamicPush = 0.65,
): { x: number; z: number; collided: boolean; hitDynamic: boolean } {
  const startX = x;
  const startZ = z;
  let rx = x;
  let rz = z;

  const carHit =
    movingCars.length > 0
      ? resolveCircleOBBs(rx, rz, radius, movingCars, worldBound)
      : { x: rx, z: rz, collided: false };
  const npcHit =
    npcCircles.length > 0
      ? resolveCircleCircles(carHit.x, carHit.z, radius, npcCircles, worldBound, 0.38)
      : { x: carHit.x, z: carHit.z, collided: false };

  let hitDynamic = carHit.collided || npcHit.collided;
  rx = npcHit.x;
  rz = npcHit.z;

  // Cap dynamic shove per frame so moving cars never launch the player across the street
  if (hitDynamic) {
    const dx = rx - startX;
    const dz = rz - startZ;
    const d = Math.hypot(dx, dz);
    if (d > maxDynamicPush) {
      const k = maxDynamicPush / d;
      rx = startX + dx * k;
      rz = startZ + dz * k;
    }
  }

  // Final static relaxation guarantees the player is NEVER pushed inside a wall/tree/bench
  const staticHit = resolveStaticWorldCollisions(
    rx,
    rz,
    radius,
    aabbs,
    circles,
    staticBoxes,
    worldBound,
  );
  rx = staticHit.x;
  rz = staticHit.z;

  // Safety guard: if squeezed simultaneously by a moving car AND static wall, slide free laterally
  if (hitDynamic && staticHit.collided && movingCars.length > 0) {
    for (let i = 0; i < movingCars.length; i++) {
      const c = movingCars[i];
      const relX = rx - c.x;
      const relZ = rz - c.z;
      const lx = relX * c.cos - relZ * c.sin;
      const lz = relX * c.sin + relZ * c.cos;
      if (Math.abs(lx) < c.halfW + radius && Math.abs(lz) < c.halfL + radius) {
        // Prefer stepping toward the clear side perpendicular to vehicle heading
        const sideSign = lx >= 0 ? 1 : -1;
        const stepX = sideSign * c.cos * 0.25;
        const stepZ = -sideSign * c.sin * 0.25;
        const safe = resolveStaticWorldCollisions(
          rx + stepX,
          rz + stepZ,
          radius,
          aabbs,
          circles,
          staticBoxes,
          worldBound,
        );
        rx = safe.x;
        rz = safe.z;
        break;
      }
    }
  }

  return {
    x: rx,
    z: rz,
    collided: hitDynamic || staticHit.collided,
    hitDynamic,
  };
}

export interface TrafficAgentState {
  index: number;
  x: number;
  z: number;
  cos: number;
  sin: number;
  halfW: number;
  halfL: number;
  cruiseSpeed: number;
  speed: number;
  distToCorner: number;
}

export interface TrafficObstacle {
  x: number;
  z: number;
  radius: number;
}

/**
 * Pure traffic gap, turn deceleration, intersection yielding, and pedestrian/player
 * braking solver. Deterministic priority prevents permanent intersection deadlocks.
 */
export function computeTrafficTargetSpeed(
  car: TrafficAgentState,
  allCars: readonly TrafficAgentState[],
  obstacles: readonly TrafficObstacle[],
): number {
  const fwdX = car.sin;
  const fwdZ = car.cos;
  let target = car.cruiseSpeed;

  // 1. Slow smoothly when approaching a 90° turn corner
  if (car.distToCorner < 11.5) {
    const cornerFactor = Math.max(0.42, Math.min(1, car.distToCorner / 11.5));
    target = Math.min(target, car.cruiseSpeed * cornerFactor);
  }

  // 2. Car-to-car following gap + crossing/intersection yield
  const stopGap = 3.0;
  const slowGap = 15.0;

  for (let j = 0; j < allCars.length; j++) {
    if (j === car.index) continue;
    const other = allCars[j];
    const dx = other.x - car.x;
    const dz = other.z - car.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 26 * 26) continue;

    // Project other car into our local frame (lx = right, lz = forward)
    const lx = dx * car.cos - dz * car.sin;
    const lz = dx * car.sin + dz * car.cos;
    const alignDot = fwdX * other.sin + fwdZ * other.cos;

    // Same-lane / nearly-parallel vehicle ahead
    if (lz > 0 && alignDot > 0.35) {
      const lateralClear = car.halfW + other.halfW + 1.05;
      if (Math.abs(lx) < lateralClear) {
        const bumperGap = lz - car.halfL - other.halfL;
        if (bumperGap <= stopGap) {
          target = 0;
          break;
        }
        if (bumperGap < slowGap) {
          const f = (bumperGap - stopGap) / (slowGap - stopGap);
          // Match slower vehicle ahead smoothly so cars hold steady gaps
          const followSpeed = Math.min(car.cruiseSpeed, other.speed * 0.92 + car.cruiseSpeed * f * 0.45);
          target = Math.min(target, f < 0.25 ? car.cruiseSpeed * f : Math.max(car.cruiseSpeed * f * 0.85, followSpeed));
        }
      }
      continue;
    }

    // Crossing / perpendicular intersection conflict check using exact ray intersection
    const denom = fwdX * other.cos - fwdZ * other.sin;
    if (Math.abs(alignDot) < 0.4 && Math.abs(denom) > 0.45) {
      const rx = other.x - car.x;
      const rz = other.z - car.z;
      // s = distance along our forward ray to crossing point; t = along other car's forward ray
      const s = (rx * other.cos - rz * other.sin) / denom;
      const t = (rx * fwdZ - rz * fwdX) / denom;
      const conflictWindow = car.halfL + other.halfL + 4.5;

      if (
        s > -car.halfL &&
        s < 16.0 &&
        t > -other.halfL &&
        t < 16.0 &&
        Math.abs(s - t) < conflictWindow
      ) {
        const otherInBox = t <= other.halfL + car.halfW + 1.8;
        const meInBox = s <= car.halfL + other.halfW + 1.2;
        const otherCloser = t < s - 1.2;
        const tieYield = Math.abs(s - t) <= 1.2 && car.index > other.index;

        // Strict total-order priority prevents permanent intersection deadlocks
        if (!meInBox && (otherInBox || otherCloser || tieYield)) {
          const gap = s - car.halfL - other.halfW;
          if (gap <= 2.8) {
            target = 0;
            break;
          }
          if (gap < 11.5) {
            const f = Math.max(0, (gap - 2.8) / 8.7);
            target = Math.min(target, car.cruiseSpeed * f * 0.72);
          }
        }
      }
    }
  }

  // 3. Brake smoothly for NPC pedestrians and the player inside forward safety corridor
  if (target > 0) {
    const pedStopGap = 2.6;
    const pedSlowGap = 13.0;
    for (let k = 0; k < obstacles.length; k++) {
      const obs = obstacles[k];
      const dx = obs.x - car.x;
      const dz = obs.z - car.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 20 * 20) continue;

      const lx = dx * car.cos - dz * car.sin;
      const lz = dx * car.sin + dz * car.cos;
      if (lz <= 0) continue;

      const lateralLimit = car.halfW + obs.radius + 1.15;
      if (Math.abs(lx) < lateralLimit) {
        const gap = lz - car.halfL - obs.radius;
        if (gap <= pedStopGap) {
          target = 0;
          break;
        }
        if (gap < pedSlowGap) {
          const f = (gap - pedStopGap) / (pedSlowGap - pedStopGap);
          target = Math.min(target, car.cruiseSpeed * f);
        }
      }
    }
  }

  return Math.max(0, Math.min(car.cruiseSpeed, target));
}

/**
 * Returns true if point (px, pz) lies inside or immediately ahead of a moving car's path,
 * preventing NPCs from stepping into oncoming or moving traffic.
 */
export function isPointBlockedByCar(
  px: number,
  pz: number,
  npcRadius: number,
  cars: readonly DynamicBoxCollider[],
): boolean {
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    const relX = px - c.x;
    const relZ = pz - c.z;
    const lx = relX * c.cos - relZ * c.sin;
    const lz = relX * c.sin + relZ * c.cos;

    // Immediate vehicle hull padding
    if (Math.abs(lx) < c.halfW + npcRadius + 0.55 && Math.abs(lz) < c.halfL + npcRadius + 0.55) {
      return true;
    }

    // Forward braking zone for moving cars so NPCs wait safely at curbs/crosswalks
    const spd = c.speed ?? 0;
    if (spd > 0.6) {
      const lookAhead = Math.min(10.5, 3.2 + spd * 0.72);
      if (Math.abs(lx) < c.halfW + npcRadius + 1.1 && lz > c.halfL && lz < c.halfL + lookAhead) {
        return true;
      }
    }
  }
  return false;
}

export interface NpcAvoidanceInput {
  index: number;
  x: number;
  z: number;
  goalX: number;
  goalZ: number;
  speed: number;
  radius: number;
  waitTimer: number;
  dt: number;
  otherNpcs: readonly CircleCollider[];
  player: CircleCollider | null;
  cars: readonly DynamicBoxCollider[];
  aabbs: readonly ColliderAABB[];
  staticCircles: readonly CircleCollider[];
  staticBoxes: readonly DynamicBoxCollider[];
  worldBound: number;
}

/**
 * Advances one NPC toward its waypoint while avoiding static obstacles, moving cars,
 * the player, and other NPCs. Uses lateral sidestepping + deterministic wait timeout
 * so permanent jams never occur.
 */
export function stepNpcWithAvoidance(inp: NpcAvoidanceInput): {
  x: number;
  z: number;
  movedSpeed: number;
  yaw: number;
  waitTimer: number;
  reachedGoal: boolean;
} {
  const toGX = inp.goalX - inp.x;
  const toGZ = inp.goalZ - inp.z;
  const distToGoal = Math.hypot(toGX, toGZ);
  if (distToGoal < 0.45) {
    return {
      x: inp.x,
      z: inp.z,
      movedSpeed: 0,
      yaw: Math.atan2(toGX, toGZ),
      waitTimer: 0,
      reachedGoal: true,
    };
  }

  const dirX = toGX / distToGoal;
  const dirZ = toGZ / distToGoal;
  const stepDist = Math.min(distToGoal, inp.speed * inp.dt);
  const perpX = -dirZ;
  const perpZ = dirX;
  const sidePref = inp.index % 2 === 0 ? 1 : -1;

  // Check if direct forward step is blocked by moving cars, player, or another NPC
  const probeDist = Math.max(stepDist, 1.05);
  const candX = inp.x + dirX * probeDist;
  const candZ = inp.z + dirZ * probeDist;

  const isCrowdBlocked = (px: number, pz: number, extraPad = 0.25): boolean => {
    if (inp.player) {
      const d = Math.hypot(px - inp.player.x, pz - inp.player.z);
      if (d < inp.radius + inp.player.r + extraPad) return true;
    }
    for (let i = 0; i < inp.otherNpcs.length; i++) {
      const o = inp.otherNpcs[i];
      const d = Math.hypot(px - o.x, pz - o.z);
      if (d < inp.radius + o.r + extraPad) return true;
    }
    return false;
  };

  const carBlocked = isPointBlockedByCar(candX, candZ, inp.radius, inp.cars);
  const crowdBlocked = isCrowdBlocked(candX, candZ, 0.35);

  if (!carBlocked && !crowdBlocked) {
    const next = resolveStaticWorldCollisions(
      inp.x + dirX * stepDist,
      inp.z + dirZ * stepDist,
      inp.radius,
      inp.aabbs,
      inp.staticCircles,
      inp.staticBoxes,
      inp.worldBound,
    );
    const moved = Math.hypot(next.x - inp.x, next.z - inp.z);
    // If deflected tightly against a static wall, try sliding around smoothly
    if (next.collided && moved < stepDist * 0.25) {
      const slideX = inp.x + (dirX * 0.4 + perpX * sidePref * 0.9) * stepDist;
      const slideZ = inp.z + (dirZ * 0.4 + perpZ * sidePref * 0.9) * stepDist;
      const slide = resolveStaticWorldCollisions(
        slideX,
        slideZ,
        inp.radius,
        inp.aabbs,
        inp.staticCircles,
        inp.staticBoxes,
        inp.worldBound,
      );
      const sMoved = Math.hypot(slide.x - inp.x, slide.z - inp.z);
      return {
        x: slide.x,
        z: slide.z,
        movedSpeed: sMoved / Math.max(0.001, inp.dt),
        yaw: sMoved > 1e-3 ? Math.atan2(slide.x - inp.x, slide.z - inp.z) : Math.atan2(dirX, dirZ),
        waitTimer: sMoved < stepDist * 0.2 ? inp.waitTimer + inp.dt : 0,
        reachedGoal: Math.hypot(inp.goalX - slide.x, inp.goalZ - slide.z) < 0.65,
      };
    }
    return {
      x: next.x,
      z: next.z,
      movedSpeed: moved / Math.max(0.001, inp.dt),
      yaw: Math.atan2(dirX, dirZ),
      waitTimer: 0,
      reachedGoal: Math.hypot(inp.goalX - next.x, inp.goalZ - next.z) < 0.55,
    };
  }

  // Never sidestep into a moving car — wait safely in place!
  if (carBlocked) {
    const safe = resolveStaticWorldCollisions(
      inp.x,
      inp.z,
      inp.radius,
      inp.aabbs,
      inp.staticCircles,
      inp.staticBoxes,
      inp.worldBound,
    );
    return {
      x: safe.x,
      z: safe.z,
      movedSpeed: 0,
      yaw: Math.atan2(dirX, dirZ),
      waitTimer: inp.waitTimer + inp.dt,
      reachedGoal: false,
    };
  }

  // Crowd blocked (another NPC or player): try lateral sidestep first; break deadlocks after 1.6s
  const sidestepScale = inp.waitTimer > 1.6 ? 1.15 : 0.85;
  for (const sign of [sidePref, -sidePref]) {
    const sx = inp.x + (dirX * 0.45 + perpX * sign * sidestepScale) * stepDist;
    const sz = inp.z + (dirZ * 0.45 + perpZ * sign * sidestepScale) * stepDist;
    if (isPointBlockedByCar(sx, sz, inp.radius, inp.cars)) continue;
    if (inp.waitTimer <= 2.4 && isCrowdBlocked(sx, sz, 0.12)) continue;
    const resolved = resolveStaticWorldCollisions(
      sx,
      sz,
      inp.radius,
      inp.aabbs,
      inp.staticCircles,
      inp.staticBoxes,
      inp.worldBound,
    );
    const moved = Math.hypot(resolved.x - inp.x, resolved.z - inp.z);
    if (moved > stepDist * 0.25) {
      return {
        x: resolved.x,
        z: resolved.z,
        movedSpeed: moved / Math.max(0.001, inp.dt),
        yaw: Math.atan2(resolved.x - inp.x, resolved.z - inp.z),
        waitTimer: Math.max(0, inp.waitTimer - inp.dt * 0.5),
        reachedGoal: Math.hypot(inp.goalX - resolved.x, inp.goalZ - resolved.z) < 0.65,
      };
    }
  }

  // Briefly pause & yield (never permanently jam)
  const stay = resolveStaticWorldCollisions(
    inp.x,
    inp.z,
    inp.radius,
    inp.aabbs,
    inp.staticCircles,
    inp.staticBoxes,
    inp.worldBound,
  );
  return {
    x: stay.x,
    z: stay.z,
    movedSpeed: 0,
    yaw: Math.atan2(dirX, dirZ),
    waitTimer: inp.waitTimer + inp.dt,
    reachedGoal: false,
  };
}

/** Returns the active district metadata containing (x, z), falling back to first district. */
export function findDistrictAt(
  x: number,
  z: number,
  districts: readonly DistrictMeta[],
): DistrictMeta {
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
      return d;
    }
  }
  return districts[0];
}

/** Returns the nearest interactable landmark within range, or null. */
export function findNearestLandmark(
  x: number,
  z: number,
  landmarks: readonly LandmarkDef[],
): { landmark: LandmarkDef; distance: number } | null {
  let best: LandmarkDef | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    const dx = x - lm.x;
    const dz = z - lm.z;
    const distSq = dx * dx + dz * dz;
    if (distSq <= lm.radius * lm.radius && distSq < bestDistSq) {
      bestDistSq = distSq;
      best = lm;
    }
  }
  return best ? { landmark: best, distance: Math.sqrt(bestDistSq) } : null;
}

/** Converts world camera yaw to human compass heading (N, NE, E, SE, S, SW, W, NW). */
export function yawToCompassLabel(yawRadians: number): string {
  // Forward in Three.js when yaw = 0 looks toward -Z (North = 0°)
  const deg = (((-yawRadians * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

/** Resolves "auto" graphics quality based on hardware profile & software GL guard. */
export function resolveQualityPreset(
  preset: QualityPreset,
  options: { isSoftwareGl: boolean; isTouchDevice: boolean; hardwareCores: number },
): ResolvedQuality {
  if (preset !== 'auto') return preset;
  if (options.isSoftwareGl) return 'low';
  if (options.isTouchDevice && options.hardwareCores <= 4) return 'low';
  // Keep auto conservative so 8-core phones & integrated laptops stay silky smooth
  return 'balanced';
}

/** Computes horizontal movement vector relative to camera yaw (right-handed Y-up). */
export function computeCameraRelativeMove(
  inputX: number,
  inputY: number,
  cameraYaw: number,
): { x: number; z: number; magnitude: number } {
  const rawMag = Math.hypot(inputX, inputY);
  if (rawMag < 1e-4) return { x: 0, z: 0, magnitude: 0 };
  const mag = Math.min(1, rawMag);
  const nx = inputX / rawMag;
  const ny = inputY / rawMag;
  // Screen-up (inputY < 0 or forward = +1 depending on convention):
  // Here inputY = +1 means forward (W / joystick up), inputX = +1 means right (D / joystick right).
  const sinY = Math.sin(cameraYaw);
  const cosY = Math.cos(cameraYaw);
  const forwardX = -sinY;
  const forwardZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;
  return {
    x: (forwardX * ny + rightX * nx) * mag,
    z: (forwardZ * ny + rightZ * nx) * mag,
    magnitude: mag,
  };
}
