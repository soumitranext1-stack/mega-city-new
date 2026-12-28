import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { type CityMaterials } from '../materials';
import { applySnowPatchShader } from './snow';

const BASE = import.meta.env.BASE_URL;

export type PropModelId =
  | 'street_lamp_01'
  | 'painted_wooden_bench'
  | 'planter_box_01'
  | 'utility_box_01'
  | 'concrete_road_barrier'
  | 'fire_hydrant'
  | 'bench_vice_01'
  | 'tool_cart'
  | 'metal_toolbox'
  | 'ferrari';

export interface ExternalAssetPack {
  models: Partial<Record<PropModelId, THREE.Group>>;
  envRT: THREE.WebGLRenderTarget | null;
  dispose: () => void;
}

export interface PropPlacement {
  id: PropModelId;
  x: number;
  y: number;
  z: number;
  rotY: number;
  targetHeight?: number;
  scale?: number;
  paintHex?: number;
  collider?: { w: number; d: number; pad?: number };
}

/**
 * Normalizes a loaded GLTF scene so its bottom-center sits flush at (0, 0, 0)
 * and configures shadows / PBR material settings cleanly.
 */
function normalizeTemplate(
  scene: THREE.Group,
  id: PropModelId,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): THREE.Group {
  const wrap = new THREE.Group();
  wrap.name = `tpl_${id}`;

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = !isSoftwareGl;
    obj.receiveShadow = true;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.map.anisotropy = Math.max(1, maxAnisotropy);
        }
        if (mat.normalMap) mat.normalMap.anisotropy = Math.max(1, maxAnisotropy);
        if (mat.roughnessMap) mat.roughnessMap.anisotropy = Math.max(1, maxAnisotropy);
        if (mat.metalnessMap) mat.metalnessMap.anisotropy = Math.max(1, maxAnisotropy);
        // Ensure matte materials respond naturally under HDRI
        if (id === 'ferrari') {
          if (mat.name === 'body') {
            mat.color.setHex(0xb82222);
            mat.metalness = 0.84;
            mat.roughness = 0.16;
            mat.envMapIntensity = 1.7;
            applySnowPatchShader(mat, {
              cacheKey: 'ferrari_body',
              noiseScale: 0.78,
              normalThreshold: 0.42,
              strength: 0.88,
              snowRoughness: 0.9,
            });
          } else if (mat.name === 'glass') {
            mat.transparent = true;
            mat.opacity = 0.48;
            mat.roughness = 0.06;
            mat.metalness = 0.28;
            mat.envMapIntensity = 1.75;
          } else if (/tire|tyre|rubber|wheel_rubber/i.test(mat.name)) {
            mat.roughness = 0.95;
            mat.metalness = 0.0;
            mat.envMapIntensity = 0.12;
          }
        }
      }
    }
  });

  // For Ferrari GLB, rotate only if needed (Three.js Ferrari faces -Z by default)
  wrap.add(scene);
  wrap.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (!box.isEmpty()) {
    const center = new THREE.Vector3();
    box.getCenter(center);
    scene.position.x -= center.x;
    scene.position.z -= center.z;
    scene.position.y -= box.min.y;
  }

  return wrap;
}

/** Clones a normalized prop template, optionally scaling to a target real-world height. */
export function instantiateProp(
  pack: ExternalAssetPack,
  placement: PropPlacement,
): THREE.Group | null {
  const tpl = pack.models[placement.id];
  if (!tpl) return null;

  const instance = tpl.clone(true);
  instance.name = `ext_${placement.id}`;

  if (placement.paintHex !== undefined) {
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial && mat.name === 'body') {
        const cloned = mat.clone();
        cloned.color.setHex(placement.paintHex!);
        if (placement.id === 'ferrari') {
          applySnowPatchShader(cloned, {
            cacheKey: 'ferrari_body',
            noiseScale: 0.78,
            normalThreshold: 0.42,
            strength: 0.88,
            snowRoughness: 0.9,
          });
        }
        obj.material = cloned;
      }
    });
  }

  if (placement.targetHeight !== undefined) {
    const box = new THREE.Box3().setFromObject(instance);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 1e-4) {
      const s = placement.targetHeight / size.y;
      instance.scale.setScalar(s);
    }
  } else if (placement.scale !== undefined) {
    instance.scale.setScalar(placement.scale);
  }

  instance.position.set(placement.x, placement.y, placement.z);
  instance.rotation.y = placement.rotY;
  return instance;
}

/**
 * Upgrades the city's procedural materials in-place with real 1K Poly Haven CC0 PBR
 * textures (diffuse, normal, roughness, AO). Returns a dispose callback for loaded textures.
 */
export async function applyRealPbrTextures(
  mats: CityMaterials,
  maxAnisotropy: number,
): Promise<() => void> {
  const loader = new THREE.TextureLoader();
  const loaded: THREE.Texture[] = [];

  const loadTex = async (
    relPath: string,
    isColor: boolean,
    rx: number,
    ry: number,
  ): Promise<THREE.Texture | null> => {
    try {
      const tex = await loader.loadAsync(`${BASE}assets/textures/${relPath}`);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(rx, ry);
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = Math.max(1, maxAnisotropy);
      tex.channel = 0;
      tex.needsUpdate = true;
      loaded.push(tex);
      return tex;
    } catch {
      return null;
    }
  };

  const jobs = [
    // Asphalt road (longitudinal boulevard tiling)
    (async () => {
      const [diff, nor, rough] = await Promise.all([
        loadTex('asphalt_02/diff.jpg', true, 2, 34),
        loadTex('asphalt_02/nor.jpg', false, 2, 34),
        loadTex('asphalt_02/rough.jpg', false, 2, 34),
      ]);
      if (diff) mats.asphalt.map = diff;
      if (nor) {
        mats.asphalt.normalMap = nor;
        mats.asphalt.normalScale.set(1.2, 1.2);
      }
      if (rough) {
        mats.asphalt.roughnessMap = rough;
        mats.asphalt.roughness = 0.96;
      }
      mats.asphalt.color.setHex(0xc8cbd0);
      mats.asphalt.needsUpdate = true;
    })(),

    // Sidewalk stone paving
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('precast_stone_paving/diff.jpg', true, 26, 26),
        loadTex('precast_stone_paving/nor.jpg', false, 26, 26),
        loadTex('precast_stone_paving/rough.jpg', false, 26, 26),
        loadTex('precast_stone_paving/ao.jpg', false, 26, 26),
      ]);
      if (diff) mats.sidewalk.map = diff;
      if (nor) {
        mats.sidewalk.normalMap = nor;
        mats.sidewalk.normalScale.set(1.1, 1.1);
      }
      if (rough) {
        mats.sidewalk.roughnessMap = rough;
        mats.sidewalk.roughness = 0.94;
      }
      if (ao) {
        mats.sidewalk.aoMap = ao;
        mats.sidewalk.aoMapIntensity = 0.65;
      }
      mats.sidewalk.color.setHex(0xe8e2d8);
      mats.sidewalk.needsUpdate = true;
    })(),

    // Masonry brick facades (workshop, retail, townhouses)
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('brick_wall_001/diff.jpg', true, 2, 2),
        loadTex('brick_wall_001/nor.jpg', false, 2, 2),
        loadTex('brick_wall_001/rough.jpg', false, 2, 2),
        loadTex('brick_wall_001/ao.jpg', false, 2, 2),
      ]);
      for (const m of [mats.brick, mats.brickDark]) {
        if (diff) m.map = diff;
        if (nor) {
          m.normalMap = nor;
          m.normalScale.set(1.15, 1.15);
        }
        if (rough) {
          m.roughnessMap = rough;
          m.roughness = 0.95;
        }
        if (ao) {
          m.aoMap = ao;
          m.aoMapIntensity = 0.6;
        }
        m.needsUpdate = true;
      }
      mats.brick.color.setHex(0xf2e8de);
      mats.brickDark.color.setHex(0xa89286);
    })(),

    // Architectural concrete (warehouses, podiums, villas)
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('concrete_floor_02/diff.jpg', true, 2, 2),
        loadTex('concrete_floor_02/nor.jpg', false, 2, 2),
        loadTex('concrete_floor_02/rough.jpg', false, 2, 2),
        loadTex('concrete_floor_02/ao.jpg', false, 2, 2),
      ]);
      for (const m of [mats.concrete, mats.concreteWarm]) {
        if (diff) m.map = diff;
        if (nor) {
          m.normalMap = nor;
          m.normalScale.set(0.95, 0.95);
        }
        if (rough) {
          m.roughnessMap = rough;
          m.roughness = 0.9;
        }
        if (ao) {
          m.aoMap = ao;
          m.aoMapIntensity = 0.52;
        }
        m.needsUpdate = true;
      }
      mats.concrete.color.setHex(0xd8d2c8);
      mats.concreteWarm.color.setHex(0xcfc2ae);
    })(),

    // Natural timber planks (workshop, pergolas, benches)
    (async () => {
      const [diff, nor, rough] = await Promise.all([
        loadTex('brown_planks_04/diff.jpg', true, 1.5, 1.5),
        loadTex('brown_planks_04/nor.jpg', false, 1.5, 1.5),
        loadTex('brown_planks_04/rough.jpg', false, 1.5, 1.5),
      ]);
      for (const m of [mats.wood, mats.woodDark]) {
        if (diff) m.map = diff;
        if (nor) {
          m.normalMap = nor;
          m.normalScale.set(0.95, 0.95);
        }
        if (rough) {
          m.roughnessMap = rough;
          m.roughness = 0.85;
        }
        m.needsUpdate = true;
      }
      mats.wood.color.setHex(0xe8d6be);
      mats.woodDark.color.setHex(0x7c5a40);
    })(),

    // Park grass ground (ambientCG Grass005 lush green PBR; civic lawn beds clone with per-bed physical repeats)
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('grass_ground/diff.jpg', true, 96, 96),
        loadTex('grass_ground/nor.jpg', false, 96, 96),
        loadTex('grass_ground/rough.jpg', false, 96, 96),
        loadTex('grass_ground/ao.jpg', false, 96, 96),
      ]);
      if (diff) mats.grass.map = diff;
      if (nor) {
        mats.grass.normalMap = nor;
        mats.grass.normalScale.set(1.0, 1.0);
      }
      if (rough) {
        mats.grass.roughnessMap = rough;
        mats.grass.roughness = 0.94;
      }
      if (ao) {
        ao.channel = 0;
        mats.grass.aoMap = ao;
        mats.grass.aoMapIntensity = 0.58;
      }
      // Keep tint near-neutral white so Grass005 displays its true crisp lush green
      mats.grass.color.setHex(0xf2f7ea);
      mats.grass.needsUpdate = true;
    })(),
  ];

  await Promise.all(jobs);

  return () => {
    for (const t of loaded) t.dispose();
  };
}

/**
 * Loads the real Poly Haven urban daylight HDRI and generates a PMREM environment map
 * for crisp skyscraper glass, vehicle clearcoat, and brushed-metal reflections.
 */
export async function loadUrbanHdri(
  renderer: THREE.WebGLRenderer,
): Promise<THREE.WebGLRenderTarget | null> {
  try {
    const rgbeLoader = new RGBELoader();
    const hdr = await rgbeLoader.loadAsync(`${BASE}assets/hdri/german_town_street_1k.hdr`);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromEquirectangular(hdr);
    hdr.dispose();
    pmrem.dispose();
    return rt;
  } catch {
    return null;
  }
}

/**
 * Loads all bundled real CC0 Poly Haven glTF city props, workshop tools, and the
 * Draco-compressed Ferrari sports car GLB in parallel.
 */
export async function loadExternalPropModels(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): Promise<ExternalAssetPack> {
  const gltfLoader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(`${BASE}draco/`);
  gltfLoader.setDRACOLoader(dracoLoader);

  const models: Partial<Record<PropModelId, THREE.Group>> = {};

  const polyHavenIds: Exclude<PropModelId, 'ferrari'>[] = [
    'street_lamp_01',
    'painted_wooden_bench',
    'planter_box_01',
    'utility_box_01',
    'concrete_road_barrier',
    'fire_hydrant',
    'bench_vice_01',
    'tool_cart',
    'metal_toolbox',
  ];

  const loadOne = async (id: PropModelId, url: string) => {
    try {
      const gltf = await gltfLoader.loadAsync(url);
      models[id] = normalizeTemplate(gltf.scene, id, maxAnisotropy, isSoftwareGl);
    } catch {
      // Keep procedural fallback if an individual model fails to load
    }
  };

  await Promise.all([
    ...polyHavenIds.map((id) => loadOne(id, `${BASE}assets/models/${id}/${id}_1k.gltf`)),
  ]);

  dracoLoader.dispose();

  return {
    models,
    envRT: null,
    dispose: () => {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      const texs = new Set<THREE.Texture>();
      Object.values(models).forEach((grp) => {
        if (!grp) return;
        grp.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (!geos.has(obj.geometry)) {
            geos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const list = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of list) {
            if (mats.has(m)) continue;
            mats.add(m);
            if (m instanceof THREE.MeshStandardMaterial) {
              for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap]) {
                if (t && !texs.has(t)) {
                  texs.add(t);
                  t.dispose();
                }
              }
            }
            m.dispose();
          }
        });
      });
    },
  };
}

export interface NatureAssetPack {
  /** Compact green Bermuda grass blade clumps (excludes dead variants), centered bottom at y=0 */
  grassClumps: THREE.Group[];
  /** Compact real CC0 Poly Haven shrub_02 variants (`shrub_02_b`, `shrub_02_d`), centered bottom at y=0 */
  shrubs: THREE.Group[];
  /** Vibrant blooming orange-gold flower_gazania variants (`d`, `e`), centered bottom at y=0 */
  flowers: THREE.Group[];
  dispose: () => void;
}

/**
 * Extracts a single named child node from a multi-variant Poly Haven glTF scene,
 * PRESERVES its native upright quaternion orientation, scales it to a clean real-world
 * `targetHeight`, centers its bottom flush at (0,0,0), and strips dark ARM occlusion
 * bleed so sunlit foliage stays crisp lush green instead of turning black.
 */
function extractNatureNode(
  scene: THREE.Group,
  nodeName: string,
  opts: {
    castShadow: boolean;
    alphaTest?: number;
    colorBoost?: number;
    emissiveLift?: number;
    emissiveIntensity?: number;
    roughness?: number;
    targetHeight: number;
    maxAnisotropy: number;
  },
): THREE.Group | null {
  let found: THREE.Object3D | null = null;
  scene.traverse((o) => {
    if (!found && o.name === nodeName) found = o;
  });
  if (!found) return null;

  const cloned = (found as THREE.Object3D).clone(true);
  // Keep original node quaternion/scale proportions — only reset world offset position!
  cloned.position.set(0, 0, 0);

  cloned.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = opts.castShadow;
    obj.receiveShadow = true;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial) {
      const m = mat.clone();
      m.side = THREE.DoubleSide;
      if (m.map) {
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.map.anisotropy = Math.max(1, opts.maxAnisotropy);
      }
      if (m.normalMap) {
        m.normalMap.anisotropy = Math.max(1, opts.maxAnisotropy);
        m.normalScale.set(0.45, 0.45);
      }
      // Remove Poly Haven packed ARM roughness/metalness/ao maps on tiny foliage meshes
      // because jpeg RGB compression + grazing angles turn leaves nearly black under ACES!
      m.aoMap = null;
      m.metalnessMap = null;
      m.roughnessMap = null;
      m.metalness = 0.0;
      m.roughness = opts.roughness ?? 0.82;
      if (opts.alphaTest !== undefined) {
        m.alphaTest = opts.alphaTest;
        m.transparent = false;
        m.depthWrite = true;
      }
      if (opts.colorBoost !== undefined) {
        m.color.setHex(opts.colorBoost);
      }
      if (opts.emissiveLift !== undefined) {
        m.emissive.setHex(opts.emissiveLift);
        m.emissiveIntensity = opts.emissiveIntensity ?? 0.16;
      }
      m.envMapIntensity = 0.52;
      m.needsUpdate = true;
      obj.material = m;
    }
  });

  const wrap = new THREE.Group();
  wrap.name = `nat_${nodeName}`;
  wrap.add(cloned);
  wrap.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(cloned);
  if (!rawBox.isEmpty()) {
    const size = new THREE.Vector3();
    rawBox.getSize(size);
    const scaleFactor = size.y > 1e-4 ? opts.targetHeight / size.y : 1;
    cloned.scale.multiplyScalar(scaleFactor);
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const center = new THREE.Vector3();
    box.getCenter(center);
    cloned.position.x -= center.x;
    cloned.position.z -= center.z;
    cloned.position.y -= box.min.y;
  }
  return wrap;
}

/**
 * Loads real CC0 Poly Haven 1K nature models (`grass_bermuda_01`, `shrub_02`, `flower_gazania`)
 * and extracts only clean green/blooming variants scaled to real-world heights for near-3D / far-2D LOD use.
 */
export async function loadNatureModels(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): Promise<NatureAssetPack> {
  const gltfLoader = new GLTFLoader();
  const grassClumps: THREE.Group[] = [];
  const shrubs: THREE.Group[] = [];
  const flowers: THREE.Group[] = [];
  const disposeGeos = new Set<THREE.BufferGeometry>();
  const disposeMats = new Set<THREE.Material>();
  const disposeTexs = new Set<THREE.Texture>();

  const registerSceneAssets = (scene: THREE.Group) => {
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      disposeGeos.add(obj.geometry);
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        disposeMats.add(m);
        if (m instanceof THREE.MeshStandardMaterial) {
          for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
            if (t) disposeTexs.add(t);
          }
        }
      }
    });
  };

  await Promise.all([
    // 1. Soft green Bermuda grass tufts (skip dead variants; bright lush lawn green lift)
    gltfLoader
      .loadAsync(`${BASE}assets/models/grass_bermuda_01/grass_bermuda_01_1k.gltf`)
      .then((gltf) => {
        registerSceneAssets(gltf.scene);
        const picks = [
          'grass_bermuda_01_medium_a',
          'grass_bermuda_01_medium_c',
          'grass_bermuda_01_medium_e',
          'grass_bermuda_01_medium_f',
          'grass_bermuda_01_small_c',
          'grass_bermuda_01_small_e',
        ];
        for (const name of picks) {
          const grp = extractNatureNode(gltf.scene, name, {
            castShadow: false,
            colorBoost: 0xffffff,
            emissiveLift: 0x3b601e,
            emissiveIntensity: 0.34,
            roughness: 0.85,
            targetHeight: 0.28,
            maxAnisotropy,
          });
          if (grp) {
            grp.traverse((o) => {
              if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) {
                disposeMats.add(o.material);
              }
            });
            grassClumps.push(grp);
          }
        }
      })
      .catch(() => {}),

    // 2. Upright botanical shrub_02 (real-world ~0.95m tall with sunlit green subsurface lift)
    gltfLoader
      .loadAsync(`${BASE}assets/models/shrub_02/shrub_02_1k.gltf`)
      .then((gltf) => {
        registerSceneAssets(gltf.scene);
        for (const name of ['shrub_02_b', 'shrub_02_d']) {
          const grp = extractNatureNode(gltf.scene, name, {
            castShadow: !isSoftwareGl,
            colorBoost: 0xf4ffe8,
            emissiveLift: 0x365822,
            emissiveIntensity: 0.22,
            roughness: 0.82,
            targetHeight: 0.92,
            maxAnisotropy,
          });
          if (grp) {
            grp.traverse((o) => {
              if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) {
                disposeMats.add(o.material);
              }
            });
            shrubs.push(grp);
          }
        }
      })
      .catch(() => {}),

    // 3. Vibrant blooming orange-gold flower_gazania (d & e packed with real orange daisy petals!)
    gltfLoader
      .loadAsync(`${BASE}assets/models/flower_gazania/flower_gazania_1k.gltf`)
      .then((gltf) => {
        registerSceneAssets(gltf.scene);
        for (const [name, h] of [
          ['flower_gazania_d_LOD0', 0.42],
          ['flower_gazania_e_LOD0', 0.46],
        ] as const) {
          const grp = extractNatureNode(gltf.scene, name, {
            castShadow: false,
            colorBoost: 0xffffff,
            emissiveLift: 0x30220a,
            emissiveIntensity: 0.14,
            roughness: 0.68,
            targetHeight: h,
            maxAnisotropy,
          });
          if (grp) {
            grp.traverse((o) => {
              if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) {
                disposeMats.add(o.material);
              }
            });
            flowers.push(grp);
          }
        }
      })
      .catch(() => {}),
  ]);

  return {
    grassClumps,
    shrubs,
    flowers,
    dispose: () => {
      disposeGeos.forEach((g) => g.dispose());
      disposeMats.forEach((m) => m.dispose());
      disposeTexs.forEach((t) => t.dispose());
    },
  };
}
