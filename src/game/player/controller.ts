import * as THREE from 'three';
import {
  CAMERA_CONFIG,
  type CircleCollider,
  type ColliderAABB,
  type DynamicBoxCollider,
  PLAYER_CONFIG,
  WORLD_CONFIG,
} from '../config';
import {
  computeCameraRelativeMove,
  dampAngle,
  dampValue,
  resolvePlayerMovingCollisions,
  shortestAngleDelta,
} from '../rules';
import {
  ALPINE_CONFIG,
  CABIN_TRANSFORM,
  cabinLocalToWorld,
  isInsideCabinRoom,
  resolveCabinCollisions,
  sampleAlpineHeight,
  sampleCabinOrDockGroundY,
  sampleMinCameraFloorY,
  worldToCabinLocal,
} from '../world/alpineMath';

export interface VirtualInput {
  moveX: number; // -1 left .. +1 right
  moveY: number; // -1 back .. +1 forward
  run: boolean;
}

const _camGoal = new THREE.Vector3();
const _lookGoal = new THREE.Vector3();

/**
 * Third-person character movement & camera controller supporting keyboard,
 * mouse drag, scroll zoom, virtual joystick, and right-side touch look.
 */
export class PlayerController {
  x = 0;
  z = 27;
  y: number = WORLD_CONFIG.sidewalkHeight;
  yaw = Math.PI; // facing -Z (Math.sin(PI)=0, Math.cos(PI)=-1 -> matches character front +Z rotated PI)
  speed = 0;
  forwardAccel = 0;
  turnRate = 0;
  running = false;
  airHeight = 0;
  verticalVel = 0;
  grounded = true;
  justJumped = false;
  justLanded = false;

  camYaw = 0; // looking toward -Z (North, straight toward Founder's Fountain & Meridian Tower)
  camPitch: number = CAMERA_CONFIG.defaultPitch;
  camDist: number = CAMERA_CONFIG.defaultDistance;

  private keys = new Set<string>();
  private virtualInput: VirtualInput = { moveX: 0, moveY: 0, run: false };
  private smoothCamPos = new THREE.Vector3(0, 5.2, 34);
  private smoothLookAt = new THREE.Vector3(0, 1.8, 25);
  private interactQueued = false;
  private jumpQueued = false;
  private coyoteTimer = 0;

  private isMouseDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  reset(x: number, z: number, headingYaw: number): void {
    this.x = x;
    this.z = z;
    // Character front mesh faces +Z locally; heading toward -Z means rotation.y = Math.PI
    this.yaw = headingYaw + Math.PI;
    this.camYaw = headingYaw;
    this.camPitch = CAMERA_CONFIG.defaultPitch;
    this.camDist = CAMERA_CONFIG.defaultDistance;
    this.speed = 0;
    this.forwardAccel = 0;
    this.turnRate = 0;
    this.running = false;
    this.airHeight = 0;
    this.verticalVel = 0;
    this.grounded = true;
    this.justJumped = false;
    this.justLanded = false;
    this.jumpQueued = false;
    this.coyoteTimer = 0;
    this.keys.clear();
    this.virtualInput = { moveX: 0, moveY: 0, run: false };
    this.smoothCamPos.set(
      this.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist,
      this.y + CAMERA_CONFIG.targetHeight + Math.sin(this.camPitch) * this.camDist,
      this.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist,
    );
    this.smoothLookAt.set(this.x, this.y + CAMERA_CONFIG.targetHeight, this.z);
  }

  setVirtualMove(x: number, y: number, run?: boolean): void {
    this.virtualInput.moveX = Math.max(-1, Math.min(1, x));
    this.virtualInput.moveY = Math.max(-1, Math.min(1, y));
    if (typeof run === 'boolean') this.virtualInput.run = run;
  }

  setVirtualRun(run: boolean): void {
    this.virtualInput.run = run;
  }

  applyLookDelta(dx: number, dy: number, isTouch = false): void {
    const sens = isTouch ? CAMERA_CONFIG.touchLookSensitivity : CAMERA_CONFIG.lookSensitivity;
    this.camYaw -= dx * sens;
    this.camPitch = Math.max(
      CAMERA_CONFIG.minPitch,
      Math.min(CAMERA_CONFIG.maxPitch, this.camPitch + dy * sens),
    );
  }

  queueInteract(): void {
    this.interactQueued = true;
  }

  queueJump(): void {
    this.jumpQueued = true;
  }

  hasJumpIntent(): boolean {
    return this.jumpQueued || this.keys.has('Space');
  }

  consumeInteract(): boolean {
    if (!this.interactQueued) return false;
    this.interactQueued = false;
    return true;
  }

  hasMoveIntent(): boolean {
    return (
      Math.hypot(this.virtualInput.moveX, this.virtualInput.moveY) > 0.1 ||
      this.keys.has('KeyW') ||
      this.keys.has('KeyA') ||
      this.keys.has('KeyS') ||
      this.keys.has('KeyD') ||
      this.keys.has('ArrowUp') ||
      this.keys.has('ArrowDown') ||
      this.keys.has('ArrowLeft') ||
      this.keys.has('ArrowRight')
    );
  }

  clearHeldInputs(): void {
    this.keys.clear();
    this.virtualInput.moveX = 0;
    this.virtualInput.moveY = 0;
    this.virtualInput.run = false;
    this.isMouseDragging = false;
  }

  handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    this.keys.add(code);
    if (code === 'KeyE' && !e.repeat) {
      this.interactQueued = true;
    }
    if (code === 'Space' && !e.repeat) {
      this.jumpQueued = true;
    }
  };

  handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return; // Touch look is handled by dedicated right-side pad
    this.isMouseDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  handlePointerMove = (e: PointerEvent): void => {
    if (!this.isMouseDragging || e.pointerType === 'touch') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.applyLookDelta(dx, dy, false);
  };

  handlePointerUp = (): void => {
    this.isMouseDragging = false;
  };

  handleWheel = (e: WheelEvent): void => {
    this.camDist = Math.max(
      CAMERA_CONFIG.minDistance,
      Math.min(CAMERA_CONFIG.maxDistance, this.camDist + e.deltaY * 0.008),
    );
  };

  updateSimulation(
    dt: number,
    colliders: readonly ColliderAABB[],
    playerGroup: THREE.Object3D,
    dynamicColliders: readonly DynamicBoxCollider[] = [],
    circleColliders: readonly CircleCollider[] = [],
    staticBoxes: readonly DynamicBoxCollider[] = [],
    npcCircles: readonly CircleCollider[] = [],
  ): void {
    // Camera keyboard orbit shortcuts (Q / C)
    if (this.keys.has('KeyQ')) this.camYaw += 1.9 * dt;
    if (this.keys.has('KeyC')) this.camYaw -= 1.9 * dt;

    let inX = this.virtualInput.moveX;
    let inY = this.virtualInput.moveY;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inY += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inY -= 1;

    this.running =
      this.virtualInput.run || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const move = computeCameraRelativeMove(inX, inY, this.camYaw);
    const maxSpeed = this.running ? PLAYER_CONFIG.runSpeed : PLAYER_CONFIG.walkSpeed;
    const targetSpeed = move.magnitude * maxSpeed;

    const rate = targetSpeed > this.speed ? PLAYER_CONFIG.acceleration : PLAYER_CONFIG.deceleration;
    const prevSpeed = this.speed;
    this.speed = dampValue(this.speed, targetSpeed, rate, dt);
    const rawAccel = (this.speed - prevSpeed) / Math.max(0.016, dt);
    this.forwardAccel = dampValue(this.forwardAccel, rawAccel, 10, dt);

    let nextX = this.x;
    let nextZ = this.z;
    if (move.magnitude > 0.02) {
      const targetYaw = Math.atan2(move.x, move.z);
      const diff = shortestAngleDelta(this.yaw, targetYaw);
      this.turnRate = diff / Math.max(0.016, dt);
      this.yaw = dampAngle(this.yaw, targetYaw, PLAYER_CONFIG.turnSpeed, dt);
      nextX += move.x * this.speed * dt;
      nextZ += move.z * this.speed * dt;
    } else {
      this.turnRate = dampValue(this.turnRate, 0, 12, dt);
    }

    // Resolve static walls/trees/poles/benches/fountain/parked cars AND moving traffic/NPCs safely
    const resolved = resolvePlayerMovingCollisions(
      nextX,
      nextZ,
      PLAYER_CONFIG.radius,
      colliders,
      circleColliders,
      staticBoxes,
      dynamicColliders,
      npcCircles,
      1_000_000,
    );
    // Resolve cabin walls, doorway jambs, porch posts & interior furniture cleanly
    const cabinSafe = resolveCabinCollisions(resolved.x, resolved.z, PLAYER_CONFIG.radius);
    this.x = cabinSafe.x;
    this.z = cabinSafe.z;

    // Follow flat city road/sidewalk heights inside Mega City, or infinite alpine terrain/cabin/dock outside!
    const absX = Math.abs(this.x);
    const absZ = Math.abs(this.z);
    let targetGroundY: number;
    if (absX > ALPINE_CONFIG.cityHalfExtent || absZ > ALPINE_CONFIG.cityHalfExtent) {
      const sample = sampleAlpineHeight(this.x, this.z);
      const structureY = sampleCabinOrDockGroundY(this.x, this.z, sample.height);
      if (structureY !== null) {
        targetGroundY = structureY;
      } else {
        // Allow ankle/knee-deep wading into the lake so water ripple/splash waves respond to footsteps!
        targetGroundY = Math.max(ALPINE_CONFIG.waterLevel - 0.36, sample.height);
      }
    } else {
      let onRoad = false;
      for (let i = 0; i < WORLD_CONFIG.roadCenters.length; i++) {
        const rc = Math.abs(WORLD_CONFIG.roadCenters[i]);
        if (Math.abs(absX - rc) < 6.5 || Math.abs(absZ - rc) < 6.5) {
          onRoad = true;
          break;
        }
      }
      targetGroundY = onRoad ? 0.02 : WORLD_CONFIG.sidewalkHeight;
    }
    this.y = dampValue(this.y, targetGroundY, 16, dt);

    // Jump physics with short coyote window for responsive feel
    this.justJumped = false;
    this.justLanded = false;
    if (this.grounded) {
      this.coyoteTimer = 0.1;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpQueued && (this.grounded || this.coyoteTimer > 0)) {
      this.verticalVel = PLAYER_CONFIG.jumpVelocity;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpQueued = false;
      this.justJumped = true;
    } else if (!this.grounded && this.jumpQueued) {
      // Discard stale queued jumps while airborne so we don't accidentally bunny-hop
      this.jumpQueued = false;
    }

    if (!this.grounded) {
      this.airHeight += this.verticalVel * dt;
      this.verticalVel -= PLAYER_CONFIG.gravity * dt;
      if (this.airHeight <= 0) {
        this.airHeight = 0;
        this.verticalVel = 0;
        this.grounded = true;
        this.justLanded = true;
      }
    }

    playerGroup.position.set(this.x, this.y + this.airHeight, this.z);
    playerGroup.rotation.y = this.yaw;
  }

  updateCamera(dt: number, camera: THREE.PerspectiveCamera, snap = false, reducedMotion = false): void {
    const horiz = Math.cos(this.camPitch) * this.camDist;
    const vert = Math.sin(this.camPitch) * this.camDist;
    const camBaseY = this.y + this.airHeight * 0.4;
    _lookGoal.set(this.x, camBaseY + CAMERA_CONFIG.targetHeight, this.z);
    _camGoal.set(
      this.x + Math.sin(this.camYaw) * horiz,
      camBaseY + CAMERA_CONFIG.targetHeight + vert,
      this.z + Math.cos(this.camYaw) * horiz,
    );

    // Prevent camera from clipping through cabin walls/floor/ceiling when player is indoors
    if (isInsideCabinRoom(this.x, this.z)) {
      const localCam = worldToCabinLocal(_camGoal.x, _camGoal.z);
      const clampedLX = Math.max(-3.62, Math.min(3.62, localCam.lx));
      const clampedLZ = Math.max(-2.68, Math.min(2.74, localCam.lz));
      const cw = cabinLocalToWorld(clampedLX, clampedLZ);
      _camGoal.x = cw.wx;
      _camGoal.z = cw.wz;
      _camGoal.y = Math.max(CABIN_TRANSFORM.floorY + 0.35, Math.min(CABIN_TRANSFORM.floorY + 3.05, _camGoal.y));
    } else {
      // Multi-sample ray check from player look target -> camera goal so hills/cliffs never hide or swallow camera
      let maxFloor = sampleMinCameraFloorY(_camGoal.x, _camGoal.z);
      for (let s = 1; s <= 6; s++) {
        const t = s / 6;
        const sx = _lookGoal.x + (_camGoal.x - _lookGoal.x) * t;
        const sz = _lookGoal.z + (_camGoal.z - _lookGoal.z) * t;
        const f = sampleMinCameraFloorY(sx, sz);
        if (t > 0.72) maxFloor = Math.max(maxFloor, f);
        else if (f > _lookGoal.y + (_camGoal.y - _lookGoal.y) * t) {
          maxFloor = Math.max(maxFloor, f + 0.12);
        }
      }
      if (_camGoal.y < maxFloor) _camGoal.y = maxFloor;
    }

    if (snap) {
      this.smoothCamPos.copy(_camGoal);
      this.smoothLookAt.copy(_lookGoal);
    } else {
      const k = 1 - Math.exp(-CAMERA_CONFIG.followDamping * dt);
      this.smoothCamPos.lerp(_camGoal, k);
      this.smoothLookAt.lerp(_lookGoal, k);
    }

    // Hard final safety clamp on smoothed position so camera never dips underground even mid-lerp
    const finalFloor = isInsideCabinRoom(this.x, this.z)
      ? CABIN_TRANSFORM.floorY + 0.3
      : sampleMinCameraFloorY(this.smoothCamPos.x, this.smoothCamPos.z);
    if (this.smoothCamPos.y < finalFloor) {
      this.smoothCamPos.y = finalFloor;
    }

    camera.position.copy(this.smoothCamPos);
    camera.lookAt(this.smoothLookAt);

    // Dynamic FOV kick while sprinting (disabled when prefers-reduced-motion is active)
    const targetFov =
      !reducedMotion && this.running && this.speed > 5.0
        ? CAMERA_CONFIG.fov + CAMERA_CONFIG.runFovBoost
        : CAMERA_CONFIG.fov;
    const nextFov = dampValue(camera.fov, targetFov, 7, dt);
    if (Math.abs(nextFov - camera.fov) > 0.05) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  }
}
