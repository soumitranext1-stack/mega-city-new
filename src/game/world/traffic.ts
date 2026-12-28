import * as THREE from 'three';
import { type DynamicBoxCollider } from '../config';
import { type CityMaterials } from '../materials';
import {
  computeTrafficTargetSpeed,
  type TrafficAgentState,
  type TrafficObstacle,
} from '../rules';
import { buildVehicle, type VehicleType } from './assets';
import { buildProceduralSupercar } from './supercar';
import { TRAFFIC_LOOPS, type TrafficLoop } from './districts';
import { createHeadlightBeamMaterial } from './volumetricLight';
import { type WheelEmitterState } from './wheelSnowParticles';

interface TrafficCar {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  loop: TrafficLoop;
  segLengths: number[];
  totalLen: number;
  dist: number;
  cruiseSpeed: number;
  speed: number;
  distToCorner: number;
  collider: DynamicBoxCollider;
  agent: TrafficAgentState;
}

const CAR_PALETTE: Array<{ type: VehicleType | 'supercar'; hex: number; speed: number }> = [
  { type: 'supercar', hex: 0x7120e8, speed: 13.8 }, // Electric Violet
  { type: 'sedan', hex: 0x355873, speed: 10.5 },
  { type: 'supercar', hex: 0x1680f0, speed: 13.5 }, // Cobalt Blue
  { type: 'suv', hex: 0xd9dce0, speed: 9.8 },
  { type: 'supercar', hex: 0xf4c214, speed: 14.0 }, // Solar Yellow
  { type: 'van', hex: 0xe6e1d6, speed: 8.6 },
  { type: 'supercar', hex: 0xda1e2c, speed: 13.6 }, // Crimson Red
  { type: 'sedan', hex: 0x9b3e36, speed: 11.0 },
  { type: 'supercar', hex: 0x0ea46c, speed: 13.2 }, // Emerald Green
  { type: 'suv', hex: 0x2f5448, speed: 9.5 },
  { type: 'supercar', hex: 0xeaf0f6, speed: 13.4 }, // Pearl White
  { type: 'van', hex: 0xc9742a, speed: 8.9 },
  { type: 'sedan', hex: 0x5d646b, speed: 10.2 },
];

export class TrafficSystem {
  readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private activeColliders: DynamicBoxCollider[] = [];
  private activeAgents: TrafficAgentState[] = [];
  private activeCount = 10;
  private readonly headlightBeamMat: THREE.ShaderMaterial;
  private elapsed = 0;

  constructor(mats: CityMaterials, maxCars = 14) {
    this.group.name = 'traffic_system';
    this.headlightBeamMat = createHeadlightBeamMaterial(0.28);

    // Count how many cars share each loop so initial spawn positions are strictly evenly spaced (zero overlap!)
    const loopCounts = new Array<number>(TRAFFIC_LOOPS.length).fill(0);
    const loopSeen = new Array<number>(TRAFFIC_LOOPS.length).fill(0);
    for (let i = 0; i < maxCars; i++) {
      loopCounts[i % TRAFFIC_LOOPS.length]++;
    }

    for (let i = 0; i < maxCars; i++) {
      const loopIdx = i % TRAFFIC_LOOPS.length;
      const loop = TRAFFIC_LOOPS[loopIdx];
      const spec = CAR_PALETTE[i % CAR_PALETTE.length];
      const { group, wheels, halfW, halfL } =
        spec.type === 'supercar'
          ? buildProceduralSupercar(mats, spec.hex, { beamMat: this.headlightBeamMat })
          : buildVehicle(mats, spec.type, spec.hex, this.headlightBeamMat);

      const segLengths: number[] = [];
      let totalLen = 0;
      for (let s = 0; s < loop.points.length; s++) {
        const a = loop.points[s];
        const b = loop.points[(s + 1) % loop.points.length];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        segLengths.push(len);
        totalLen += len;
      }

      const slot = loopSeen[loopIdx]++;
      const slotsOnLoop = Math.max(1, loopCounts[loopIdx]);
      // Offset inner/outer loops slightly so cars don't spawn abreast inside corners
      const startDist = (((slot + loopIdx * 0.23) / slotsOnLoop) % 1) * totalLen;

      const collider: DynamicBoxCollider = {
        x: 0,
        z: 0,
        cos: 1,
        sin: 0,
        halfW,
        halfL,
        speed: spec.speed,
      };
      const agent: TrafficAgentState = {
        index: i,
        x: 0,
        z: 0,
        cos: 1,
        sin: 0,
        halfW,
        halfL,
        cruiseSpeed: spec.speed,
        speed: spec.speed,
        distToCorner: 99,
      };

      const car: TrafficCar = {
        group,
        wheels,
        loop,
        segLengths,
        totalLen,
        dist: startDist,
        cruiseSpeed: spec.speed,
        speed: spec.speed,
        distToCorner: 99,
        collider,
        agent,
      };
      this.placeCar(car);
      this.group.add(group);
      this.cars.push(car);
    }
    this.rebuildColliderList();
  }

  private rebuildColliderList(): void {
    this.activeColliders.length = 0;
    this.activeAgents.length = 0;
    for (let i = 0; i < this.activeCount; i++) {
      this.cars[i].agent.index = i;
      this.activeColliders.push(this.cars[i].collider);
      this.activeAgents.push(this.cars[i].agent);
    }
  }

  getColliders(): readonly DynamicBoxCollider[] {
    return this.activeColliders;
  }

  /** Populates caller-provided buffer with exact world-space emitter positions for all 4 wheels of active cars. */
  getWheelStates(out: WheelEmitterState[]): WheelEmitterState[] {
    let idx = 0;
    for (let i = 0; i < this.activeCount; i++) {
      const car = this.cars[i];
      const cx = car.agent.x;
      const cz = car.agent.z;
      const cos = car.agent.cos;
      const sin = car.agent.sin;
      const speed = car.speed;
      for (let w = 0; w < car.wheels.length; w++) {
        const wl = car.wheels[w].position;
        const wx = cx + wl.x * cos + wl.z * sin;
        const wz = cz - wl.x * sin + wl.z * cos;
        let slot = out[idx];
        if (!slot) {
          slot = { x: 0, y: 0, z: 0, fx: 0, fz: 1, speed: 0 };
          out[idx] = slot;
        }
        slot.x = wx;
        slot.y = 0.08;
        slot.z = wz;
        slot.fx = sin;
        slot.fz = cos;
        slot.speed = speed;
        idx++;
      }
    }
    out.length = idx;
    return out;
  }

  /** Writes the nearest active car world position into `out` for focal motion-blur tracking. */
  getNearestCarWorldPos(refX: number, refZ: number, out: THREE.Vector3): boolean {
    let bestDistSq = Number.POSITIVE_INFINITY;
    let found = false;
    for (let i = 0; i < this.activeCount; i++) {
      const a = this.cars[i].agent;
      const dx = a.x - refX;
      const dz = a.z - refZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        out.set(a.x, 1.0, a.z);
        found = true;
      }
    }
    return found;
  }

  setHeadlightBeamIntensity(intensity: number): void {
    this.headlightBeamMat.uniforms.uIntensity.value = intensity;
  }

  setActiveCount(count: number): void {
    this.activeCount = Math.max(0, Math.min(this.cars.length, count));
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i].group.visible = i < this.activeCount;
    }
    this.rebuildColliderList();
  }

  private placeCar(car: TrafficCar): void {
    let rem = ((car.dist % car.totalLen) + car.totalLen) % car.totalLen;
    const pts = car.loop.points;
    for (let s = 0; s < pts.length; s++) {
      const len = car.segLengths[s];
      if (rem <= len || s === pts.length - 1) {
        const t = len > 1e-4 ? rem / len : 0;
        const a = pts[s];
        const b = pts[(s + 1) % pts.length];
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        car.distToCorner = Math.max(0, len - rem);
        car.group.position.set(px, 0.02, pz);
        car.group.rotation.y = yaw;
        car.collider.x = px;
        car.collider.z = pz;
        car.collider.cos = cos;
        car.collider.sin = sin;
        car.collider.speed = car.speed;
        car.agent.x = px;
        car.agent.z = pz;
        car.agent.cos = cos;
        car.agent.sin = sin;
        car.agent.speed = car.speed;
        car.agent.distToCorner = car.distToCorner;
        return;
      }
      rem -= len;
    }
  }

  update(dt: number, obstacles: readonly TrafficObstacle[] = []): void {
    const accelRate = 5.8;
    const brakeRate = 15.5;

    // 1. Compute safe target speeds for every active vehicle before advancing positions
    for (let i = 0; i < this.activeCount; i++) {
      const car = this.cars[i];
      const targetSpeed = computeTrafficTargetSpeed(car.agent, this.activeAgents, obstacles);
      if (targetSpeed < car.speed) {
        car.speed = Math.max(targetSpeed, car.speed - brakeRate * dt);
      } else {
        car.speed = Math.min(targetSpeed, car.speed + accelRate * dt);
      }
      if (car.speed < 0.05 && targetSpeed === 0) car.speed = 0;
    }

    // 2. Advance vehicles smoothly and spin wheels proportionally to actual ground speed
    this.elapsed += dt;
    this.headlightBeamMat.uniforms.uTime.value = this.elapsed;
    for (let i = 0; i < this.activeCount; i++) {
      const car = this.cars[i];
      const step = car.speed * dt;
      if (step > 0) {
        car.dist += step;
        const wheelRot = step / 0.36;
        for (let w = 0; w < car.wheels.length; w++) {
          car.wheels[w].rotation.x += wheelRot;
        }
      }
      this.placeCar(car);
    }
  }

  dispose(): void {
    const seenGeo = new Set<THREE.BufferGeometry>();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        obj.geometry.dispose();
      }
    });
    this.headlightBeamMat.dispose();
  }
}
