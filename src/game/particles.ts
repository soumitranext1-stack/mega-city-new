import * as THREE from 'three';

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  gravity: number;
  spin: number;
  rot: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Zero-GC fixed-capacity InstancedMesh particle ring buffer for
 * sawdust puffs, celebration sparks, and fountain mist droplets.
 */
export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[];
  private readonly capacity: number;
  private cursor = 0;

  constructor(capacity = 96) {
    this.capacity = capacity;
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    this.slots = new Array<ParticleSlot>(capacity);
    for (let i = 0; i < capacity; i++) {
      this.slots[i] = {
        active: false,
        life: 0,
        maxLife: 1,
        px: 0,
        py: -50,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
        gravity: 0,
        spin: 0,
        rot: 0,
      };
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0xffffff);
      this.mesh.setColorAt(i, _color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  emitBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    opts: {
      colorHex: number;
      speed?: number;
      upBias?: number;
      spread?: number;
      gravity?: number;
      scale?: number;
      life?: number;
    },
  ): void {
    const speed = opts.speed ?? 2.4;
    const upBias = opts.upBias ?? 2.2;
    const spread = opts.spread ?? 0.45;
    const gravity = opts.gravity ?? -6.5;
    const baseScale = opts.scale ?? 1.0;
    const baseLife = opts.life ?? 0.7;

    _color.setHex(opts.colorHex);
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const slot = this.slots[idx];
      const angle = Math.random() * Math.PI * 2;
      const radial = (0.35 + Math.random() * 0.65) * speed;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = baseLife * (0.7 + Math.random() * 0.55);
      slot.px = x + (Math.random() - 0.5) * spread;
      slot.py = y + (Math.random() - 0.5) * spread * 0.5;
      slot.pz = z + (Math.random() - 0.5) * spread;
      slot.vx = Math.cos(angle) * radial;
      slot.vy = upBias * (0.55 + Math.random() * 0.75);
      slot.vz = Math.sin(angle) * radial;
      slot.scale = baseScale * (0.65 + Math.random() * 0.65);
      slot.gravity = gravity;
      slot.spin = (Math.random() - 0.5) * 6;
      slot.rot = Math.random() * Math.PI * 2;
      this.mesh.setColorAt(idx, _color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      dirty = true;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        _dummy.position.set(0, -50, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      s.vy += s.gravity * dt;
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;
      s.rot += s.spin * dt;
      const t = s.life / s.maxLife;
      const sc = s.scale * (1 - t * t);
      _dummy.position.set(s.px, s.py, s.pz);
      _dummy.rotation.set(s.rot, s.rot * 0.7, 0);
      _dummy.scale.set(sc, sc, sc);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
