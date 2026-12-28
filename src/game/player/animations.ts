import { type HumanoidRig } from './character';

export type AnimationMode = 'idle' | 'walk' | 'run' | 'interact' | 'work';

/** Exponential frame-rate independent smoothing helper for natural joint blending. */
function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Procedural skeletal animation controller synced to distance traveled so feet
 * stay grounded without skating. Uses exponential damping across every joint
 * when blending between idle, walk, run, interact, and work poses.
 */
export class CharacterAnimator {
  private gaitPhase = 0;
  private idleTime = 0;
  private interactTimer = 0;
  private workPhase = 0;
  private lastStepSign = 1;
  private lastHammerSign = 1;

  triggerInteract(): void {
    this.interactTimer = 0.58;
  }

  resetWorkCycle(): void {
    this.workPhase = 0;
    this.lastHammerSign = 1;
  }

  /**
   * Updates rig pose. Returns event cues so footstep foley and mallet taps
   * stay locked to visible contact frames.
   */
  update(
    rig: HumanoidRig,
    dt: number,
    speed: number,
    running: boolean,
    turnRate: number,
    modeOverride?: AnimationMode,
    forwardAccel = 0,
  ): { stepHit: boolean; hammerHit: boolean } {
    this.idleTime += dt;
    if (this.interactTimer > 0) this.interactTimer = Math.max(0, this.interactTimer - dt);

    const moving = speed > 0.2;
    let mode: AnimationMode = modeOverride ?? 'idle';
    if (!modeOverride) {
      if (this.interactTimer > 0 && !moving) mode = 'interact';
      else if (moving && running && speed > 5.2) mode = 'run';
      else if (moving) mode = 'walk';
    }

    let stepHit = false;
    let hammerHit = false;
    const accelLean = Math.max(-0.14, Math.min(0.18, forwardAccel * 0.012));

    let hipsX = 0;
    let hipsY = 0.94;
    let hipsRotY = 0;
    let hipsRotZ = 0;
    let spineRotX = 0;
    let spineRotZ = 0;
    let chestRotY = 0;
    let headRotX = 0;
    let headRotY = 0;
    let lShoulderX = 0;
    let rShoulderX = 0;
    let lShoulderY = 0;
    let rShoulderY = 0;
    let lShoulderZ = -0.07;
    let rShoulderZ = 0.07;
    let lElbowX = -0.18;
    let rElbowX = -0.18;
    let lHipX = 0;
    let rHipX = 0;
    let lKneeX = 0;
    let rKneeX = 0;
    let lAnkleX = 0;
    let rAnkleX = 0;

    if (mode === 'walk' || mode === 'run') {
      const strideRate = mode === 'run' ? 1.5 : 1.92;
      this.gaitPhase += speed * strideRate * dt;
      const sinP = Math.sin(this.gaitPhase);
      const cosP = Math.cos(this.gaitPhase);
      const stepSign = sinP >= 0 ? 1 : -1;
      if (stepSign !== this.lastStepSign && speed > 1.0) {
        stepHit = true;
        this.lastStepSign = stepSign;
      }

      const swingAmp = Math.min(1, speed / (mode === 'run' ? 7.5 : 3.8));
      const legAmp = (mode === 'run' ? 0.7 : 0.44) * swingAmp;
      const armAmp = (mode === 'run' ? 0.66 : 0.36) * swingAmp;
      const bobAmp = (mode === 'run' ? 0.044 : 0.022) * swingAmp;

      // Exact geometric hip drop compensation for leg split so feet stay planted
      const splitDrop = 0.855 * (1 - Math.cos(Math.abs(sinP) * legAmp));
      hipsX = sinP * (mode === 'run' ? 0.018 : 0.024) * swingAmp;
      hipsY = 0.94 - splitDrop + Math.abs(cosP) * bobAmp;
      hipsRotY = sinP * 0.095 * swingAmp;
      hipsRotZ = sinP * 0.032 * swingAmp;

      lHipX = sinP * legAmp;
      rHipX = -sinP * legAmp;
      lKneeX = Math.max(0, -Math.cos(this.gaitPhase + 0.38)) * (mode === 'run' ? 0.96 : 0.54) * swingAmp;
      rKneeX = Math.max(0, Math.cos(this.gaitPhase + 0.38)) * (mode === 'run' ? 0.96 : 0.54) * swingAmp;
      lAnkleX = -sinP * 0.14 * swingAmp + Math.max(0, -cosP) * 0.16 * swingAmp;
      rAnkleX = sinP * 0.14 * swingAmp + Math.max(0, cosP) * 0.16 * swingAmp;

      // Natural counter-swinging arms with subtle inward cross-body arc
      lShoulderX = -sinP * armAmp;
      rShoulderX = sinP * armAmp;
      lShoulderY = Math.max(0, -sinP) * 0.12 * swingAmp;
      rShoulderY = -Math.max(0, sinP) * 0.12 * swingAmp;
      lShoulderZ = -0.06 - Math.abs(sinP) * 0.025 * swingAmp;
      rShoulderZ = 0.06 + Math.abs(sinP) * 0.025 * swingAmp;
      lElbowX = -(mode === 'run' ? 0.95 : 0.22) - Math.max(0, sinP) * (mode === 'run' ? 0.26 : 0.32) * swingAmp;
      rElbowX = -(mode === 'run' ? 0.95 : 0.22) - Math.max(0, -sinP) * (mode === 'run' ? 0.26 : 0.32) * swingAmp;

      spineRotX = (mode === 'run' ? 0.15 : 0.05) + accelLean;
      spineRotZ = Math.max(-0.14, Math.min(0.14, -turnRate * 0.04)) - sinP * 0.018 * swingAmp;
      chestRotY = -sinP * 0.12 * swingAmp;
      headRotX = (mode === 'run' ? -0.1 : -0.02) - accelLean * 0.45;
      headRotY = Math.max(-0.35, Math.min(0.35, turnRate * 0.1)) + sinP * 0.03 * swingAmp;
    } else if (mode === 'interact') {
      const p = 1 - this.interactTimer / 0.58;
      const reach = Math.sin(p * Math.PI);
      spineRotX = 0.12 * reach;
      chestRotY = -0.24 * reach;
      rShoulderX = -1.18 * reach;
      rElbowX = -0.35 * reach;
      lShoulderX = -0.15 * reach;
    } else if (mode === 'work') {
      this.workPhase += dt * 7.8;
      const strikeRaw = Math.sin(this.workPhase);
      const strikeSign = strikeRaw < -0.55 ? -1 : 1;
      if (strikeSign === -1 && this.lastHammerSign !== -1) {
        hammerHit = true;
      }
      this.lastHammerSign = strikeSign;

      const strikeCurve = strikeRaw < 0 ? strikeRaw * 0.85 : strikeRaw * 0.45;
      hipsY = 0.91 + Math.max(0, strikeRaw) * 0.015;
      hipsRotY = -0.12;
      spineRotX = 0.28 + Math.max(0, -strikeRaw) * 0.08;
      chestRotY = 0.18 + strikeCurve * 0.12;
      headRotX = 0.24;
      rShoulderX = -0.95 + strikeCurve * 0.65;
      rShoulderZ = 0.1;
      rElbowX = -0.78 - strikeCurve * 0.35;
      lShoulderX = -0.82;
      lShoulderZ = -0.08;
      lElbowX = -0.52;
      lHipX = -0.12;
      rHipX = 0.14;
      lKneeX = 0.18;
      rKneeX = 0.12;
      lAnkleX = -0.06;
      rAnkleX = -0.18;
    } else {
      const breath = Math.sin(this.idleTime * 1.85);
      const sway = Math.sin(this.idleTime * 0.7) * 0.014;
      const glance = Math.sin(this.idleTime * 0.52) * 0.11;
      hipsX = sway * 0.7;
      hipsY = 0.94 + breath * 0.007;
      hipsRotY = sway * 1.6;
      hipsRotZ = sway;
      spineRotX = breath * 0.016 + accelLean * 0.65;
      spineRotZ = -sway * 0.6;
      chestRotY = -sway * 1.2;
      headRotX = breath * 0.014 - accelLean * 0.25;
      headRotY = glance;
      lShoulderX = 0.03 + breath * 0.015;
      rShoulderX = 0.03 + breath * 0.015;
      lShoulderZ = -0.068;
      rShoulderZ = 0.068;
    }

    const blend = mode === 'walk' || mode === 'run' ? 16 : 11;
    rig.hips.position.x = damp(rig.hips.position.x, hipsX, blend, dt);
    rig.hips.position.y = damp(rig.hips.position.y, hipsY, blend, dt);
    rig.hips.rotation.y = damp(rig.hips.rotation.y, hipsRotY, blend, dt);
    rig.hips.rotation.z = damp(rig.hips.rotation.z, hipsRotZ, blend, dt);
    rig.spine.rotation.x = damp(rig.spine.rotation.x, spineRotX, blend, dt);
    rig.spine.rotation.z = damp(rig.spine.rotation.z, spineRotZ, blend, dt);
    rig.chest.rotation.y = damp(rig.chest.rotation.y, chestRotY, blend, dt);
    rig.head.rotation.x = damp(rig.head.rotation.x, headRotX, blend, dt);
    rig.head.rotation.y = damp(rig.head.rotation.y, headRotY, blend, dt);
    rig.leftShoulder.rotation.x = damp(rig.leftShoulder.rotation.x, lShoulderX, blend, dt);
    rig.rightShoulder.rotation.x = damp(rig.rightShoulder.rotation.x, rShoulderX, blend, dt);
    rig.leftShoulder.rotation.y = damp(rig.leftShoulder.rotation.y, lShoulderY, blend, dt);
    rig.rightShoulder.rotation.y = damp(rig.rightShoulder.rotation.y, rShoulderY, blend, dt);
    rig.leftShoulder.rotation.z = damp(rig.leftShoulder.rotation.z, lShoulderZ, blend, dt);
    rig.rightShoulder.rotation.z = damp(rig.rightShoulder.rotation.z, rShoulderZ, blend, dt);
    rig.leftElbow.rotation.x = damp(rig.leftElbow.rotation.x, lElbowX, blend, dt);
    rig.rightElbow.rotation.x = damp(rig.rightElbow.rotation.x, rElbowX, blend, dt);
    rig.leftHip.rotation.x = damp(rig.leftHip.rotation.x, lHipX, blend, dt);
    rig.rightHip.rotation.x = damp(rig.rightHip.rotation.x, rHipX, blend, dt);
    rig.leftKnee.rotation.x = damp(rig.leftKnee.rotation.x, lKneeX, blend, dt);
    rig.rightKnee.rotation.x = damp(rig.rightKnee.rotation.x, rKneeX, blend, dt);
    rig.leftAnkle.rotation.x = damp(rig.leftAnkle.rotation.x, lAnkleX, blend, dt);
    rig.rightAnkle.rotation.x = damp(rig.rightAnkle.rotation.x, rAnkleX, blend, dt);

    return { stepHit, hammerHit };
  }
}
