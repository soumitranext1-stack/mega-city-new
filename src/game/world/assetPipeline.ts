import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Future-ready GLB/LOD asset loader pipeline for replacing procedural hero assets
 * with external compressed models (KTX2/Draco) without breaking Milestone 1 zero-404 execution.
 */
export interface LodAssetConfig {
  id: string;
  highDetail: THREE.Object3D;
  lowDetail: THREE.Object3D;
  switchDistance?: number;
}

export function createDistanceLod(cfg: LodAssetConfig): THREE.LOD {
  const lod = new THREE.LOD();
  lod.name = `lod_${cfg.id}`;
  lod.addLevel(cfg.highDetail, 0);
  lod.addLevel(cfg.lowDetail, cfg.switchDistance ?? 58);
  return lod;
}

/**
 * Optional async GLB loader hook for Milestone 3+ external production assets.
 * Resolves to null cleanly on missing URLs so callers keep procedural fallbacks.
 */
export async function tryLoadGlbModel(url: string): Promise<THREE.Group | null> {
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  } catch {
    return null;
  }
}

/**
 * Batches repeated static props into a single draw call via InstancedMesh
 * with optional per-instance scale and tint jitter, plus safe bounding sphere.
 */
export function buildInstancedProps(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  transforms: ReadonlyArray<{
    x: number;
    y: number;
    z: number;
    rotY?: number;
    scaleX?: number;
    scaleY?: number;
    scaleZ?: number;
    colorHex?: number;
  }>,
  castShadow = true,
  receiveShadow = true,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let hasColor = false;

  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.rotY ?? 0, 0);
    dummy.scale.set(t.scaleX ?? 1, t.scaleY ?? 1, t.scaleZ ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (typeof t.colorHex === 'number') {
      color.setHex(t.colorHex);
      mesh.setColorAt(i, color);
      hasColor = true;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (hasColor && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
