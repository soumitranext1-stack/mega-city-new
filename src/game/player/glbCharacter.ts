import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PLAYER_CONFIG } from '../config';
import { type CityMaterials } from '../materials';
import { type AnimationMode } from './animations';

export interface GlbCharacterHandle {
  root: THREE.Group;
  update: (
    dt: number,
    speed: number,
    running: boolean,
    modeOverride?: AnimationMode,
    airborne?: boolean,
    airHeight?: number,
  ) => { stepHit: boolean; hammerHit: boolean };
  triggerInteract: () => void;
  resetWorkCycle: () => void;
  dispose: () => void;
}

interface CompactTrack {
  /** Target VRoid bone name */
  n: string;
  /** 'q' = local quaternion, 'hy' = vertical hips Y offset in meters */
  p: 'q' | 'hy';
  /** Keyframe timestamps in seconds */
  t: number[];
  /** Flattened values (4 per keyframe for 'q', 1 per keyframe for 'hy') */
  v: number[];
}

type CompactAnimSet = Record<string, CompactTrack[]>;

export interface AnimeTintPalette {
  topsHex?: number;
  bottomsHex?: number;
  shoesHex?: number;
  hairHex?: number;
  scale?: number;
}

export interface AnimeAssetPack {
  heroTemplate: THREE.Group;
  citizenTemplate: THREE.Group;
  anims: CompactAnimSet;
  dispose: () => void;
}

/** Diverse modern anime citizen outfit & hair tints applied cleanly to Tops/Bottoms/Hair/Shoes only. */
export const ANIME_NPC_PALETTES: readonly { kind: 'hero' | 'citizen'; tint: AnimeTintPalette }[] = [
  { kind: 'citizen', tint: { scale: 0.96 } },
  { kind: 'hero', tint: { topsHex: 0x3f6482, bottomsHex: 0x2c3442, shoesHex: 0x38322e, hairHex: 0xb8b2ad, scale: 1.0 } },
  { kind: 'citizen', tint: { topsHex: 0xd99b9b, bottomsHex: 0x39414f, hairHex: 0x8e6b58, scale: 0.95 } },
  { kind: 'hero', tint: { topsHex: 0x4b7059, bottomsHex: 0x524c44, shoesHex: 0x2e2a26, hairHex: 0xe6d6c3, scale: 1.01 } },
  { kind: 'citizen', tint: { topsHex: 0x8fa8bf, bottomsHex: 0x2b303a, hairHex: 0xd1b39b, scale: 0.97 } },
  { kind: 'hero', tint: { topsHex: 0x824c4c, bottomsHex: 0x282d36, shoesHex: 0x242424, hairHex: 0x6f7480, scale: 0.99 } },
  { kind: 'citizen', tint: { topsHex: 0xc2b28f, bottomsHex: 0x363b45, hairHex: 0x99889e, scale: 0.94 } },
  { kind: 'hero', tint: { topsHex: 0x363d4a, bottomsHex: 0x4f5663, shoesHex: 0x5e4736, hairHex: 0x6e5443, scale: 1.02 } },
];

const HERO_URL = `${import.meta.env.BASE_URL}assets/models/anime_hero.glb`;
const CITIZEN_URL = `${import.meta.env.BASE_URL}assets/models/anime_citizen.glb`;
const ANIMS_URL = `${import.meta.env.BASE_URL}assets/models/anime_anims.json`;

/** Tune VRoid PBR materials for crisp matte anime shading under ACES daylight & dusk lighting. */
function configureAnimeMaterial(mat: THREE.Material, tint?: AnimeTintPalette): THREE.Material {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
  const name = mat.name || '';
  const isFaceOverlay = /FaceBrow|FaceEyelash|FaceEyeline|EyeHighlight|EyeExtra/i.test(name);
  const isHair = /_HAIR|Hair/i.test(name);
  const isSkin = /_SKIN|_FACE/i.test(name);
  const isEye = /_EYE/i.test(name);
  const isTops = /Tops/i.test(name);
  const isBottoms = /Bottoms/i.test(name);
  const isShoes = /Shoes/i.test(name);

  if (isFaceOverlay) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.alphaTest = 0.05;
    mat.side = THREE.DoubleSide;
    mat.roughness = 0.85;
    mat.metalness = 0.0;
  } else if (isHair) {
    mat.roughness = 0.56;
    mat.metalness = 0.05;
    mat.side = THREE.DoubleSide;
    mat.alphaTest = mat.alphaTest > 0 ? 0.42 : 0;
    if (tint?.hairHex !== undefined) mat.color.setHex(tint.hairHex);
  } else if (isSkin || isEye) {
    mat.roughness = isEye ? 0.32 : 0.82;
    mat.metalness = 0.0;
    mat.side = THREE.FrontSide;
    mat.alphaTest = isEye && mat.alphaTest > 0 ? 0.4 : 0;
  } else {
    // Opaque FrontSide clothing lets GPU early-Z skip hidden pixels & cuts overdraw
    mat.roughness = 0.86;
    mat.metalness = 0.0;
    mat.side = THREE.FrontSide;
    mat.transparent = false;
    mat.alphaTest = 0;
    if (isTops && tint?.topsHex !== undefined) mat.color.setHex(tint.topsHex);
    if (isBottoms && tint?.bottomsHex !== undefined) mat.color.setHex(tint.bottomsHex);
    if (isShoes && tint?.shoesHex !== undefined) mat.color.setHex(tint.shoesHex);
  }
  return mat;
}

/**
 * Loads the bundled CC0 VRoid anime character models (anime_hero.glb & anime_citizen.glb)
 * plus compact retargeted Mixamo locomotion clips (anime_anims.json) in parallel.
 */
export async function loadAnimeAssetPack(): Promise<AnimeAssetPack> {
  const loader = new GLTFLoader();
  const [heroGltf, citizenGltf, animResp] = await Promise.all([
    loader.loadAsync(HERO_URL),
    loader.loadAsync(CITIZEN_URL),
    fetch(ANIMS_URL),
  ]);
  if (!animResp.ok) {
    throw new Error(`Failed to load anime animations (${animResp.status})`);
  }
  const anims = (await animResp.json()) as CompactAnimSet;

  // Normalize base PBR shading once on the shared templates
  for (const template of [heroGltf.scene, citizenGltf.scene]) {
    template.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.frustumCulled = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) configureAnimeMaterial(m);
      }
    });
  }

  return {
    heroTemplate: heroGltf.scene,
    citizenTemplate: citizenGltf.scene,
    anims,
    dispose: () => {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      const disposedTex = new Set<THREE.Texture>();
      for (const root of [heroGltf.scene, citizenGltf.scene]) {
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            if (!disposedGeos.has(obj.geometry)) {
              disposedGeos.add(obj.geometry);
              obj.geometry.dispose();
            }
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (disposedMats.has(m)) continue;
              disposedMats.add(m);
              if (m instanceof THREE.MeshStandardMaterial) {
                for (const tex of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap]) {
                  if (tex && !disposedTex.has(tex)) {
                    disposedTex.add(tex);
                    tex.dispose();
                  }
                }
              }
              m.dispose();
            }
          }
        });
      }
    },
  };
}

/** Build AnimationClips bound to a specific model's bone hierarchy and hips rest height. */
function buildClipsForModel(model: THREE.Object3D, anims: CompactAnimSet): Record<string, THREE.AnimationClip> {
  const hipsNode = model.getObjectByName('J_Bip_C_Hips');
  const hipsRestX = hipsNode?.position.x ?? 0;
  const hipsRestY = hipsNode?.position.y ?? 0.94;
  const hipsRestZ = hipsNode?.position.z ?? 0;

  const clips: Record<string, THREE.AnimationClip> = {};
  for (const [name, tracks] of Object.entries(anims)) {
    const keyTracks: THREE.KeyframeTrack[] = [];
    for (const tr of tracks) {
      if (!model.getObjectByName(tr.n)) continue;
      if (tr.p === 'q') {
        keyTracks.push(new THREE.QuaternionKeyframeTrack(`${tr.n}.quaternion`, tr.t, tr.v));
      } else if (tr.p === 'hy') {
        const posVals = new Float32Array(tr.t.length * 3);
        for (let i = 0; i < tr.t.length; i++) {
          posVals[i * 3] = hipsRestX;
          posVals[i * 3 + 1] = hipsRestY + tr.v[i];
          posVals[i * 3 + 2] = hipsRestZ;
        }
        keyTracks.push(new THREE.VectorKeyframeTrack(`${tr.n}.position`, tr.t, posVals));
      }
    }
    if (keyTracks.length > 0) {
      clips[name] = new THREE.AnimationClip(name, -1, keyTracks);
    }
  }
  return clips;
}

/**
 * Instantiates a playable or NPC anime character from the preloaded pack using
 * SkeletonUtils.clone(), grounded at y=0, rotated 180deg so VRoid -Z faces +Z,
 * with smooth crossfaded idle/walk/run/agree Mixamo locomotion.
 */
export function createAnimeCharacterInstance(
  pack: AnimeAssetPack,
  mats: CityMaterials,
  opts: {
    kind: 'hero' | 'citizen';
    isPlayer: boolean;
    tint?: AnimeTintPalette;
    initialPhase?: number;
  },
): GlbCharacterHandle {
  const source = opts.kind === 'hero' ? pack.heroTemplate : pack.citizenTemplate;
  const model = cloneSkinned(source) as THREE.Group;
  const root = new THREE.Group();

  // Soft radial contact shadow flush on ground
  const contactGeo = new THREE.PlaneGeometry(1.05, 1.05);
  const contact = new THREE.Mesh(contactGeo, mats.contactShadow);
  contact.rotation.x = -Math.PI * 0.5;
  contact.position.y = 0.014;
  root.add(contact);

  const clonedMats: THREE.Material[] = [];
  const hasTint = !!(
    opts.tint &&
    (opts.tint.topsHex !== undefined ||
      opts.tint.bottomsHex !== undefined ||
      opts.tint.shoesHex !== undefined ||
      opts.tint.hairHex !== undefined)
  );

  model.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.frustumCulled = false;
      // Only player receives/casts body shadow; NPCs use zero-cost radial contact shadows
      obj.receiveShadow = opts.isPlayer;
      obj.castShadow = opts.isPlayer && /Body/i.test(obj.name);

      if (hasTint) {
        const cloneOne = (m: THREE.Material): THREE.Material => {
          const name = m.name || '';
          const shouldClone =
            (opts.tint?.topsHex !== undefined && /Tops/i.test(name)) ||
            (opts.tint?.bottomsHex !== undefined && /Bottoms/i.test(name)) ||
            (opts.tint?.shoesHex !== undefined && /Shoes/i.test(name)) ||
            (opts.tint?.hairHex !== undefined && /Hair/i.test(name));
          if (!shouldClone) return m;
          const next = m.clone();
          configureAnimeMaterial(next, opts.tint);
          clonedMats.push(next);
          return next;
        };
        obj.material = Array.isArray(obj.material)
          ? obj.material.map(cloneOne)
          : cloneOne(obj.material);
      }
    }
  });

  // VRoid 0.0 characters face -Z in local space; rotate 180deg so forward matches +Z
  model.rotation.y = Math.PI;

  // Normalize height to PLAYER_CONFIG.height (scaled slightly per NPC variety) and ground feet flush at y=0
  const targetHeight = PLAYER_CONFIG.height * (opts.tint?.scale ?? 1);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const rawHeight = Math.max(0.01, bounds.max.y - bounds.min.y);
  model.scale.multiplyScalar(targetHeight / rawHeight);
  model.updateMatrixWorld(true);
  const scaledBounds = new THREE.Box3().setFromObject(model);
  model.position.y -= scaledBounds.min.y;
  root.add(model);

  const clips = buildClipsForModel(model, pack.anims);
  const mixer = new THREE.AnimationMixer(model);
  const actions: Partial<Record<AnimationMode, THREE.AnimationAction>> = {};
  if (clips.idle) actions.idle = mixer.clipAction(clips.idle);
  if (clips.walk) actions.walk = mixer.clipAction(clips.walk);
  if (clips.run) actions.run = mixer.clipAction(clips.run);
  if (clips.agree) {
    const interactAction = mixer.clipAction(clips.agree);
    interactAction.setLoop(THREE.LoopRepeat, Infinity);
    actions.interact = interactAction;
    actions.work = mixer.clipAction(clips.agree.clone());
  }

  let activeMode: AnimationMode = 'idle';
  let activeAction: THREE.AnimationAction | null = actions.idle ?? actions.walk ?? null;
  if (activeAction) {
    activeAction.reset().play();
    if (opts.initialPhase) {
      activeAction.time = (opts.initialPhase % 1) * activeAction.getClip().duration;
    }
  }

  let interactTimer = 0;
  let workHammerTimer = 0;
  let lastHalfStep = -1;

  const fadeTo = (mode: AnimationMode, duration: number) => {
    const next = actions[mode] ?? actions.idle;
    if (!next || next === activeAction) return;
    activeMode = mode;
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    if (opts.initialPhase && (mode === 'walk' || mode === 'run')) {
      next.time = (opts.initialPhase % 1) * next.getClip().duration;
    }
    next.fadeIn(duration).play();
    activeAction?.fadeOut(duration);
    activeAction = next;
  };

  return {
    root,
    triggerInteract: () => {
      interactTimer = 1.05;
    },
    resetWorkCycle: () => {
      workHammerTimer = 0;
    },
    update: (dt, speed, running, modeOverride, airborne = false, airHeight = 0) => {
      if (interactTimer > 0) interactTimer = Math.max(0, interactTimer - dt);

      // Keep radial contact shadow planted on ground beneath the character while jumping
      if (airHeight > 0.005) {
        contact.position.y = 0.014 - airHeight;
        const shScale = Math.max(0.55, 1 - airHeight * 0.28);
        contact.scale.set(shScale, shScale, 1);
      } else {
        contact.position.y = 0.014;
        contact.scale.set(1, 1, 1);
      }

      const moving = speed > 0.22;
      let targetMode: AnimationMode = modeOverride ?? 'idle';
      if (!modeOverride) {
        if (airborne && actions.run) targetMode = 'run';
        else if (interactTimer > 0 && !moving && actions.interact) targetMode = 'interact';
        else if (moving && running && speed > 5.0 && actions.run) targetMode = 'run';
        else if (moving && actions.walk) targetMode = 'walk';
        else targetMode = 'idle';
      }

      if (targetMode !== activeMode) {
        const fadeDuration = airborne || targetMode === 'run' || activeMode === 'run' ? 0.14 : 0.22;
        fadeTo(targetMode, fadeDuration);
        if (targetMode !== 'walk' && targetMode !== 'run') lastHalfStep = -1;
      }

      let stepHit = false;
      let hammerHit = false;

      if (activeAction) {
        if (airborne) {
          // Hold mid-air athletic stride cleanly instead of cycling legs rapidly in mid-air
          activeAction.setEffectiveTimeScale(0.22);
        } else if (activeMode === 'walk') {
          activeAction.setEffectiveTimeScale(Math.max(0.55, Math.min(1.85, speed / 2.65)));
        } else if (activeMode === 'run') {
          activeAction.setEffectiveTimeScale(Math.max(0.72, Math.min(1.55, speed / 6.2)));
        } else if (activeMode === 'work') {
          activeAction.setEffectiveTimeScale(1.15);
        } else {
          activeAction.setEffectiveTimeScale(1.0);
        }
      }

      mixer.update(dt);

      if (!airborne && (activeMode === 'walk' || activeMode === 'run') && activeAction) {
        const clip = activeAction.getClip();
        if (clip.duration > 0.05 && speed > 0.9) {
          const norm = (activeAction.time % clip.duration) / clip.duration;
          const halfStep = norm < 0.5 ? 0 : 1;
          if (halfStep !== lastHalfStep) {
            if (lastHalfStep !== -1) stepHit = true;
            lastHalfStep = halfStep;
          }
        }
      }

      if (activeMode === 'work') {
        workHammerTimer += dt;
        if (workHammerTimer >= 0.72) {
          workHammerTimer -= 0.72;
          hammerHit = true;
        }
      }

      return { stepHit, hammerHit };
    },
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      contactGeo.dispose();
      for (const m of clonedMats) m.dispose();
    },
  };
}
