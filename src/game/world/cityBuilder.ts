import * as THREE from 'three';
import { type CircleCollider, type ColliderAABB, type DynamicBoxCollider, WORLD_CONFIG } from '../config';
import { chunkKey, computeActiveChunks } from '../rules';
import { type CityMaterials } from '../materials';
import { buildInstancedProps } from './assetPipeline';
import {
  buildArtisanWorkshop,
  buildBench,
  buildBusShelter,
  buildFountain,
  buildLuxuryVilla,
  buildPergola,
  buildRetailBuilding,
  buildSkyscraper,
  buildStreetlight,
  buildStreetSign,
  buildTownhouse,
  buildTrafficLight,
  buildVehicle,
  buildWarehouse,
  buildWayfindingKiosk,
} from './assets';
import {
  ALL_ROAD_LINES,
  BLOCK_EDGE,
  GRAND_ROAD_LINES,
  LANDMARKS,
  OUTER_ROAD_LINES,
  ROAD_HALF_WIDTH,
  ROAD_LINES,
} from './districts';
import {
  type ExternalAssetPack,
  instantiateProp,
  type NatureAssetPack,
  type PropPlacement,
} from './externalAssets';
import {
  buildRealisticTree,
  buildTreeProxy,
  createFoliageAssetBank,
  FallingPetalsSystem,
  type FoliageAssetBank,
  type TreeSpecies,
} from './foliage';
import { bakeObjectImpostor, createNear3DFar2DLod, type ImpostorAsset } from './impostor';
import {
  buildRealisticLawns,
  buildRealisticPlanter,
  mountRealNatureAssets,
  type PlanterUpgradeHandle,
} from './landscaping';
import { createFrozenLake, type FrozenLakeHandle } from './frozenLake';
import {
  applyAsphaltPomShader,
  applySnowPatchShader,
  applySnowSSS,
  buildSnowBanksAlongRoads,
  buildTyreTrackRibbons,
  createSnowTexturePack,
} from './snow';
import { buildProceduralSupercar } from './supercar';

export interface CityWorld {
  root: THREE.Group;
  colliders: ColliderAABB[];
  circleColliders: CircleCollider[];
  staticBoxes: DynamicBoxCollider[];
  waterPlumes: THREE.Object3D[];
  waterRipples: THREE.Mesh[];
  petals: FallingPetalsSystem;
  foliageBank: FoliageAssetBank;
  frozenLake: FrozenLakeHandle;
  heroSupercars: {
    groups: THREE.Object3D[];
    probeAnchor: THREE.Vector3;
    reflectiveMaterials: THREE.MeshPhysicalMaterial[];
  };
  updateSnowSSS: (sunDir: THREE.Vector3, sunColor: THREE.Color) => void;
  syncLawnTextures: () => void;
  populateExternalProps: (pack: ExternalAssetPack, renderer?: THREE.WebGLRenderer) => void;
  populateNatureAssets: (renderer: THREE.WebGLRenderer, pack: NatureAssetPack) => void;
  updateStreaming: (playerX: number, playerZ: number, radius: number) => number;
  updateLandmarkMarkers: (playerX: number, playerZ: number) => void;
  dispose: () => void;
}

/**
 * Builds the 6-district Mega City into 40m x 40m streaming chunks, using
 * instanced road markings/bollards, THREE.LOD trees, tactile curb ramps,
 * traffic signal gantries, and continuous horizon terrain so no edge void appears.
 */
export function buildMegaCity(
  mats: CityMaterials,
  maxAnisotropy: number,
  isSoftwareGl = false,
): CityWorld {
  const root = new THREE.Group();
  const colliders: ColliderAABB[] = [];
  const circleColliders: CircleCollider[] = [];
  const staticBoxes: DynamicBoxCollider[] = [];
  const waterPlumes: THREE.Object3D[] = [];
  const waterRipples: THREE.Mesh[] = [];
  const chunks = new Map<string, THREE.Group>();
  const proxyChunks = new Map<string, THREE.Group>();
  const localMaterials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];
  const propImpostors: ImpostorAsset[] = [];
  const planterHandles: PlanterUpgradeHandle[] = [];
  let disposeMountedNature: (() => void) | null = null;

  const accentMatCache = new Map<number, THREE.MeshBasicMaterial>();
  const getAccentMat = (hex: number): THREE.MeshBasicMaterial => {
    let m = accentMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: hex });
      accentMatCache.set(hex, m);
      localMaterials.push(m);
    }
    return m;
  };

  const getChunk = (x: number, z: number): THREE.Group => {
    const cx = Math.floor(x / WORLD_CONFIG.chunkSize);
    const cz = Math.floor(z / WORLD_CONFIG.chunkSize);
    const key = chunkKey(cx, cz);
    let grp = chunks.get(key);
    if (!grp) {
      grp = new THREE.Group();
      grp.name = `chunk_${key}`;
      chunks.set(key, grp);
      root.add(grp);
    }
    return grp;
  };

  const getProxyChunk = (x: number, z: number): THREE.Group => {
    const cx = Math.floor(x / WORLD_CONFIG.chunkSize);
    const cz = Math.floor(z / WORLD_CONFIG.chunkSize);
    const key = chunkKey(cx, cz);
    let grp = proxyChunks.get(key);
    if (!grp) {
      grp = new THREE.Group();
      grp.name = `proxy_${key}`;
      grp.visible = false;
      proxyChunks.set(key, grp);
      root.add(grp);
    }
    return grp;
  };

  /**
   * Registers an ultra-lightweight (~12–24 tri) "frozen stand-in" box proxy in the
   * matching chunk's proxy group. Shown automatically whenever the full detailed
   * chunk streams out so buildings never pop into thin air at long distances.
   */
  const addProxyBox = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    w: number,
    h: number,
    d: number,
    bodyMat: THREE.Material,
    opts?: { accentHex?: number; hasSpire?: boolean },
  ) => {
    const grp = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMat);
    box.position.y = h * 0.5;
    grp.add(box);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.5, Math.min(1.4, Math.max(0.45, h * 0.04)), d + 0.5),
      opts?.accentHex !== undefined ? getAccentMat(opts.accentHex) : mats.paintedSteelDark,
    );
    cap.position.y = h + Math.min(0.7, Math.max(0.22, h * 0.02));
    grp.add(cap);

    if (opts?.hasSpire) {
      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.45, 16, 6),
        mats.paintedSteelDark,
      );
      spire.position.y = h + 8.5;
      grp.add(spire);
    }

    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    getProxyChunk(x, z).add(grp);
  };

  const addStatic = (
    obj: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    colliderSize?: { w: number; d: number; pad?: number; circleRadius?: number },
  ) => {
    obj.position.set(x, y, z);
    obj.rotation.y = rotY;
    getChunk(x, z).add(obj);
    if (colliderSize) {
      if (colliderSize.circleRadius !== undefined) {
        circleColliders.push({ x, z, r: colliderSize.circleRadius });
        return;
      }
      const p = colliderSize.pad ?? 0.25;
      const sinR = Math.sin(rotY);
      const cosR = Math.cos(rotY);
      const isAxisAligned = Math.abs(sinR) < 0.04 || Math.abs(cosR) < 0.04;
      if (!isAxisAligned) {
        // Exact rotated OBB for diagonal cars, circular benches, angled kiosk & tool cart
        staticBoxes.push({
          x,
          z,
          cos: cosR,
          sin: sinR,
          halfW: colliderSize.w * 0.5 + p,
          halfL: colliderSize.d * 0.5 + p,
        });
      } else {
        const swap = Math.abs(sinR) >= 0.707;
        const hw = (swap ? colliderSize.d : colliderSize.w) * 0.5 + p;
        const hd = (swap ? colliderSize.w : colliderSize.d) * 0.5 + p;
        colliders.push({
          minX: x - hw,
          maxX: x + hw,
          minZ: z - hd,
          maxZ: z + hd,
        });
      }
    }
  };

  // --- 0. WINTER PROCEDURAL SNOW, ICE, TYRE-TRACK & BLUE-GREY AO PACK ---
  const snowPack = createSnowTexturePack(maxAnisotropy);
  mats.contactShadow.map = snowPack.carContactAO;
  mats.contactShadow.color.setHex(0xffffff);
  mats.contactShadow.opacity = 0.88;
  mats.contactShadow.needsUpdate = true;

  // Ground snow blanket material: layered noise color, fine grain normal, ice ~0.20 / snow ~0.90 roughness!
  const snowGroundColor = snowPack.colorMap.clone();
  snowGroundColor.repeat.set(92, 92);
  snowGroundColor.needsUpdate = true;
  const snowGroundNormal = snowPack.normalMap.clone();
  snowGroundNormal.repeat.set(92, 92);
  snowGroundNormal.needsUpdate = true;
  const snowGroundRough = snowPack.roughnessMap.clone();
  snowGroundRough.repeat.set(92, 92);
  snowGroundRough.needsUpdate = true;
  localTextures.push(snowGroundColor, snowGroundNormal, snowGroundRough);

  const snowGroundMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: snowGroundColor,
    normalMap: snowGroundNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: snowGroundRough,
    roughness: 1.0, // Driven by roughnessMap: ice ~0.20, loose snow ~0.90
    metalness: 0.04,
    envMapIntensity: 1.65,
  });
  localMaterials.push(snowGroundMat);

  // Core city snow-ice apron (broad organic drifts & icy puddles catching the pink/blue evening sky)
  const snowApronColor = snowPack.colorMap.clone();
  snowApronColor.repeat.set(22, 22);
  snowApronColor.needsUpdate = true;
  const snowApronNormal = snowPack.normalMap.clone();
  snowApronNormal.repeat.set(22, 22);
  snowApronNormal.needsUpdate = true;
  const snowApronRough = snowPack.roughnessMap.clone();
  snowApronRough.repeat.set(22, 22);
  snowApronRough.needsUpdate = true;
  localTextures.push(snowApronColor, snowApronNormal, snowApronRough);

  const snowApronMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: snowApronColor,
    normalMap: snowApronNormal,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: snowApronRough,
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 1.9,
  });
  localMaterials.push(snowApronMat);

  // Sculpted plowed snowbank material (vertexColors carry soft blue-grey ground contact AO!)
  const snowBankColor = snowPack.colorMap.clone();
  snowBankColor.repeat.set(4, 4);
  snowBankColor.needsUpdate = true;
  const snowBankNormal = snowPack.normalMap.clone();
  snowBankNormal.repeat.set(4, 4);
  snowBankNormal.needsUpdate = true;
  const snowBankRough = snowPack.roughnessMap.clone();
  snowBankRough.repeat.set(4, 4);
  snowBankRough.needsUpdate = true;
  localTextures.push(snowBankColor, snowBankNormal, snowBankRough);

  const snowBankMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: snowBankColor,
    normalMap: snowBankNormal,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: snowBankRough,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 1.35,
  });
  const snowSSS = applySnowSSS(snowBankMat);
  localMaterials.push(snowBankMat);

  // Dedicated city roadbed material with procedural Parallax Occlusion Mapping (cracks & potholes!)
  const snowRoadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: snowPack.roadColorMap,
    normalMap: snowPack.roadNormalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: snowPack.roadRoughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 1.18,
  });
  applyAsphaltPomShader(snowRoadMat, {
    cacheKey: 'city_boulevard_road',
    isSoftwareGl,
    snowEdgeMix: 0.28,
  });
  localMaterials.push(snowRoadMat);

  // Dust plaza stone, promenade & park turf with the same shared layered-noise snow patch shader
  applySnowPatchShader(mats.sidewalk, {
    cacheKey: 'sidewalk_snow',
    noiseScale: 0.14,
    normalThreshold: 0.14,
    strength: 0.84,
    snowRoughness: 0.9,
  });
  applySnowPatchShader(mats.promenade, {
    cacheKey: 'promenade_snow',
    noiseScale: 0.22,
    normalThreshold: 0.24,
    strength: 0.58,
    snowRoughness: 0.9,
  });

  // Soft blue-grey contact AO decal material for the base of every tree (never black!)
  const treeAOMat = new THREE.MeshBasicMaterial({
    map: snowPack.treeContactAO,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  localMaterials.push(treeAOMat);
  const treeAOGeo = new THREE.PlaneGeometry(3.2, 3.2);
  treeAOGeo.rotateX(-Math.PI * 0.5);

  // --- 1. CONTINUOUS BASE TERRAIN (fitted to the 496m Mega City plateau so infinite Alpine terrain & lake sit cleanly outside!) ---
  const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(496, 496), snowGroundMat);
  baseGround.rotation.x = -Math.PI * 0.5;
  baseGround.position.y = -0.06;
  baseGround.receiveShadow = true;
  root.add(baseGround);

  const coreGround = new THREE.Mesh(new THREE.PlaneGeometry(488, 488), snowApronMat);
  coreGround.rotation.x = -Math.PI * 0.5;
  coreGround.position.y = -0.02;
  coreGround.receiveShadow = true;
  root.add(coreGround);

  const bay = new THREE.Mesh(new THREE.PlaneGeometry(340, 480), mats.water);
  bay.rotation.x = -Math.PI * 0.5;
  bay.position.set(455, -0.04, 160);
  root.add(bay);

  // Soft rolling coastal headland domes kept on south side only (north horizon is pure ridged Alpine peaks!)
  const hillGeo = new THREE.SphereGeometry(145, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const hillMat = snowGroundMat.clone();
  hillMat.color.setHex(0xdce6f5);
  const hillCoords: Array<[number, number, number, number]> = [
    [-475, 190, 1.7, 0.3],
    [-415, 405, 1.4, 0.22],
    [0, 485, 1.8, 0.25],
  ];
  for (const [hx, hz, sx, sy] of hillCoords) {
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.position.set(hx, -2, hz);
    hill.scale.set(sx, sy, sx * 0.85);
    root.add(hill);
  }

  // --- 2. ROAD NETWORK, SNOW/ICE ROADBED, TYRE TRACKS & INSTANCED MARKINGS ---
  const roadLen = 528;
  const roadW = ROAD_HALF_WIDTH * 2;
  const dashTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const yellowTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const edgeTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const manholeTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const drainTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const stripeTransforms: Array<{ x: number; y: number; z: number; rotY?: number; scaleX?: number; scaleZ?: number }> = [];

  for (const pos of ALL_ROAD_LINES) {
    const isOuter = OUTER_ROAD_LINES.includes(pos as (typeof OUTER_ROAD_LINES)[number]);
    const isGrand = GRAND_ROAD_LINES.includes(pos as (typeof GRAND_ROAD_LINES)[number]);
    const yBase = isGrand ? 0.006 : isOuter ? 0.008 : 0.01;
    // Snowy/icy roadbed with pressed grain normal & ice 0.2 / snow 0.9 roughness map
    const ns = new THREE.Mesh(new THREE.PlaneGeometry(roadW, roadLen), snowRoadMat);
    ns.rotation.x = -Math.PI * 0.5;
    ns.position.set(pos, yBase, 0);
    ns.receiveShadow = true;
    root.add(ns);

    const ew = new THREE.Mesh(new THREE.PlaneGeometry(roadW, roadLen), snowRoadMat);
    ew.rotation.x = -Math.PI * 0.5;
    ew.rotation.z = Math.PI * 0.5;
    ew.position.set(0, yBase + 0.002, pos);
    ew.receiveShadow = true;
    root.add(ew);

    for (let d = -252; d <= 252; d += 12) {
      // Skip markings inside any intersection box
      if (
        Math.abs(Math.abs(d) - 56) < 10 ||
        Math.abs(Math.abs(d) - 136) < 10 ||
        Math.abs(Math.abs(d) - 216) < 10
      ) {
        continue;
      }
      // Double solid yellow centerline segments
      yellowTransforms.push({ x: pos - 0.16, y: 0.031, z: d, rotY: 0 });
      yellowTransforms.push({ x: pos + 0.16, y: 0.031, z: d, rotY: 0 });
      yellowTransforms.push({ x: d, y: 0.032, z: pos - 0.16, rotY: Math.PI * 0.5 });
      yellowTransforms.push({ x: d, y: 0.032, z: pos + 0.16, rotY: Math.PI * 0.5 });
      // Crisp outer shoulder white edge dashes
      for (const side of [-1, 1]) {
        edgeTransforms.push({ x: pos + side * (ROAD_HALF_WIDTH - 0.65), y: 0.03, z: d, rotY: 0 });
        edgeTransforms.push({ x: d, y: 0.031, z: pos + side * (ROAD_HALF_WIDTH - 0.65), rotY: Math.PI * 0.5 });
      }
      // Cast-iron manhole covers & drain grates inside main city grid
      if (Math.abs(d) % 24 === 0 && Math.abs(d) <= 132 && !isGrand) {
        manholeTransforms.push({ x: pos + 1.8, y: 0.029, z: d + 4 });
        manholeTransforms.push({ x: d - 4, y: 0.03, z: pos - 1.8 });
        drainTransforms.push({ x: pos - (ROAD_HALF_WIDTH - 0.45), y: 0.029, z: d, rotY: 0 });
        drainTransforms.push({ x: d, y: 0.03, z: pos + (ROAD_HALF_WIDTH - 0.45), rotY: Math.PI * 0.5 });
      }
    }
    // Subtle white lane dashes near major approaches
    for (const d of [-38, 38, -96, 96, -176, 176]) {
      dashTransforms.push({ x: pos - 3.0, y: 0.032, z: d, rotY: 0 });
      dashTransforms.push({ x: pos + 3.0, y: 0.032, z: d, rotY: 0 });
    }
  }

  // Batched double yellow centerline markings (single draw call)
  const yellowGeo = new THREE.PlaneGeometry(0.14, 12.1);
  yellowGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(yellowGeo, mats.roadYellow, yellowTransforms, false, false));

  // Batched outer shoulder lines (single draw call)
  const edgeGeo = new THREE.PlaneGeometry(0.16, 12.1);
  edgeGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(edgeGeo, mats.roadStripe, edgeTransforms, false, false));

  // Subtle dashed lane guides
  const dashGeo = new THREE.PlaneGeometry(0.22, 4.2);
  dashGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(dashGeo, mats.roadStripe, dashTransforms, false, false));

  // Cast-iron manhole covers & curbside storm drain grates for street authenticity
  const manholeGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.02, 16);
  root.add(buildInstancedProps(manholeGeo, mats.paintedSteelDark, manholeTransforms, false, false));
  const drainGeo = new THREE.BoxGeometry(0.52, 0.02, 1.05);
  root.add(buildInstancedProps(drainGeo, mats.paintedSteelDark, drainTransforms, false, false));

  // Zebra crosswalk stripes + solid stop bars at all 4 central intersections (single InstancedMesh)
  const crosswalkOffsets = [-47.5, 47.5];
  for (const rx of ROAD_LINES) {
    for (const cz of crosswalkOffsets) {
      for (let s = -4.2; s <= 4.2; s += 1.4) {
        stripeTransforms.push({ x: rx + s, y: 0.034, z: cz, rotY: 0, scaleX: 1, scaleZ: 1 });
      }
      // Solid stop bars ahead of crosswalks
      const barZ = cz < 0 ? cz + 3.1 : cz - 3.1;
      stripeTransforms.push({ x: rx + 2.8, y: 0.035, z: barZ, rotY: Math.PI * 0.5, scaleX: 0.72, scaleZ: 1.55 });
    }
  }
  const zebraGeo = new THREE.PlaneGeometry(0.68, 3.2);
  zebraGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(zebraGeo, mats.roadStripe, stripeTransforms, false, false));

  // Flat painted straight-lane directional arrows flush on asphalt (replaces protruding 3D cone wedge!)
  const arrowTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  for (const rx of ROAD_LINES) {
    // ShapeGeometry rotated by -PI/2 has normal +Y (upward) and arrowhead pointing -Z (North) at rotY=0.
    // On both -56 and +56 boulevards: (rx - 3.1) lane travels South (+Z), (rx + 3.1) lane travels North (-Z).
    arrowTransforms.push({ x: rx - 2.9, y: 0.036, z: -28, rotY: Math.PI });
    arrowTransforms.push({ x: rx + 2.9, y: 0.036, z: 28, rotY: 0 });
  }
  const arrowShape = new THREE.Shape();
  // Shaft + arrowhead pointing toward +Y in shape space -> rotated -PI/2 around X to face +Y normal & point -Z (North)
  arrowShape.moveTo(-0.18, -1.55);
  arrowShape.lineTo(0.18, -1.55);
  arrowShape.lineTo(0.18, 0.28);
  arrowShape.lineTo(0.62, 0.28);
  arrowShape.lineTo(0, 1.55);
  arrowShape.lineTo(-0.62, 0.28);
  arrowShape.lineTo(-0.18, 0.28);
  arrowShape.closePath();
  const arrowGeo = new THREE.ShapeGeometry(arrowShape);
  arrowGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(arrowGeo, mats.roadStripe, arrowTransforms, false, false));

  // Continuous pressed dual-wheel tyre-track ribbons along EVERY traffic lane (normal map + blue-grey AO + icy ruts!)
  const tyreTracks = buildTyreTrackRibbons(snowPack, root);
  localMaterials.push(...tyreTracks.materials);

  // --- 3. ELEVATED SIDEWALKS, GRANITE CURBS & TACTILE RAMPS (Y = 0.12) ---
  const swH = WORLD_CONFIG.sidewalkHeight;

  // Lumpy plowed snowbanks along both curbs of the inner (±56) and outer (±136) boulevards (gaps at intersections!)
  buildSnowBanksAlongRoads([...ROAD_LINES, ...OUTER_ROAD_LINES], swH, snowBankMat, getChunk);

  // Real planar-reflection frozen mirror lake on open North-East Civic Plaza strip (Prompt 7)
  const frozenLake = createFrozenLake({
    cx: 25.5,
    cz: -10.5,
    rx: 8.6,
    rz: 5.8,
    y: swH + 0.032,
    rimMat: mats.granite,
    maxAnisotropy,
    isSoftwareGl,
  });
  root.add(frozenLake.group);

  const centralPad = new THREE.Mesh(
    new THREE.BoxGeometry(BLOCK_EDGE * 2, swH, BLOCK_EDGE * 2),
    mats.sidewalk,
  );
  centralPad.position.set(0, swH * 0.5, 0);
  centralPad.receiveShadow = true;
  root.add(centralPad);

  // Granite curb frame around central Civic Plaza perimeter
  const curbThick = 0.42;
  for (const sz of [-1, 1]) {
    const edgeNS = new THREE.Mesh(
      new THREE.BoxGeometry(BLOCK_EDGE * 2 + curbThick, swH + 0.04, curbThick),
      mats.granite,
    );
    edgeNS.position.set(0, (swH + 0.04) * 0.5, sz * (BLOCK_EDGE + curbThick * 0.25));
    edgeNS.receiveShadow = true;
    root.add(edgeNS);

    const edgeEW = new THREE.Mesh(
      new THREE.BoxGeometry(curbThick, swH + 0.04, BLOCK_EDGE * 2 + curbThick),
      mats.granite,
    );
    edgeEW.position.set(sz * (BLOCK_EDGE + curbThick * 0.25), (swH + 0.04) * 0.5, 0);
    edgeEW.receiveShadow = true;
    root.add(edgeEW);
  }

  // Tactile yellow ADA curb ramps at the 4 Civic Plaza corners
  const tactileGeo = new THREE.PlaneGeometry(2.2, 0.85);
  tactileGeo.rotateX(-Math.PI * 0.5);
  const tactileSpots = [
    { x: -45.2, y: swH + 0.025, z: -43.5, rotY: Math.PI * 0.5 },
    { x: 45.2, y: swH + 0.025, z: -43.5, rotY: Math.PI * 0.5 },
    { x: -45.2, y: swH + 0.025, z: 43.5, rotY: Math.PI * 0.5 },
    { x: 45.2, y: swH + 0.025, z: 43.5, rotY: Math.PI * 0.5 },
    { x: 0, y: swH + 0.025, z: -45.2, rotY: 0 },
    { x: 0, y: swH + 0.025, z: 45.2, rotY: 0 },
  ];
  root.add(buildInstancedProps(tactileGeo, mats.tactileYellow, tactileSpots, false, true));

  // Mid-ring, outer-ring & grand perimeter sidewalk aprons across 520m city
  const outerPadCenters: Array<[number, number, number, number]> = [
    [-96, -96, 66, 66],
    [0, -96, 98, 66],
    [96, -96, 66, 66],
    [96, 0, 66, 98],
    [96, 96, 66, 66],
    [0, 96, 98, 66],
    [-96, 0, 66, 98],
    [-96, 96, 66, 66],
    // Between ±136 and ±216 ring boulevards + grand outer apron (±240)
    [-176, 0, 64, 418],
    [176, 0, 64, 418],
    [0, -176, 288, 64],
    [0, 176, 288, 64],
    [-240, 0, 34, 520],
    [240, 0, 34, 520],
    [0, -240, 446, 34],
    [0, 240, 446, 34],
  ];
  for (const [cx, cz, pw, pd] of outerPadCenters) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(pw, swH, pd), mats.sidewalk);
    pad.position.set(cx, swH * 0.5, cz);
    pad.receiveShadow = true;
    root.add(pad);
  }

  // Shared photographic alpha-cutout foliage asset bank (used by trees, shrubs & planters)
  const foliageBank = createFoliageAssetBank(maxAnisotropy);

  // --- 4. CIVIC PLAZA SHOWCASE (Realistic Lawns, Pergolas, Granite Rings, Planters, Kiosk) ---
  const lawnRes = buildRealisticLawns(
    [
      { x: 17, z: -23, w: 18, d: 15 },
      { x: 17, z: 22, w: 18, d: 14 },
      { x: -17, z: -23, w: 18, d: 15 },
      { x: -17, z: 30, w: 14, d: 10 },
    ],
    swH,
    mats,
    foliageBank.leafMat.oak,
    getChunk,
    [
      // Keep pergolas, Cafe Verde patio tables & hero oak trunks clear of tall shrubs/grass
      { x: -16.5, z: -22.5, rx: 4.1, rz: 2.5 },
      { x: 16.5, z: -22.5, rx: 4.1, rz: 2.5 },
      { x: 22.5, z: 19.5, rx: 1.9, rz: 1.9 },
      { x: 22.5, z: 24.5, rx: 1.9, rz: 1.9 },
      { x: 18.5, z: 22, rx: 1.2, rz: 1.2 },
      { x: -16.5, z: 32, rx: 1.2, rz: 1.2 },
    ],
  );
  const syncLawnTextures = (): void => {
    for (const item of lawnRes.lawnMaterials) {
      // Blanket the civic lawns in layered snow with fine crystalline grain & ice patches (0.20 / 0.90)
      const col = snowPack.colorMap.clone();
      col.repeat.set(Math.max(2, item.repeatX * 0.5), Math.max(2, item.repeatY * 0.5));
      col.needsUpdate = true;
      const nor = snowPack.normalMap.clone();
      nor.repeat.set(Math.max(2, item.repeatX * 0.5), Math.max(2, item.repeatY * 0.5));
      nor.needsUpdate = true;
      const rgh = snowPack.roughnessMap.clone();
      rgh.repeat.set(Math.max(2, item.repeatX * 0.5), Math.max(2, item.repeatY * 0.5));
      rgh.needsUpdate = true;
      item.mat.map = col;
      item.mat.normalMap = nor;
      item.mat.normalScale.set(1.5, 1.5);
      item.mat.roughnessMap = rgh;
      item.mat.roughness = 1.0;
      item.mat.metalness = 0.04;
      item.mat.envMapIntensity = 1.6;
      item.mat.color.setHex(0xffffff);
      item.mat.needsUpdate = true;
      localTextures.push(col, nor, rgh);
    }
  };
  // Apply snow blanket immediately on initial build so lawns match the winter world before async textures resolve
  syncLawnTextures();

  // Decorative dark granite plaza medallion rings around Founder's Fountain
  const innerPlazaRing = new THREE.Mesh(new THREE.RingGeometry(8.2, 11.4, 40), mats.granite);
  innerPlazaRing.rotation.x = -Math.PI * 0.5;
  innerPlazaRing.position.set(0, swH + 0.018, 0);
  innerPlazaRing.receiveShadow = true;
  root.add(innerPlazaRing);

  const outerPlazaBand = new THREE.Mesh(new THREE.RingGeometry(13.6, 14.35, 44), mats.paintedSteelDark);
  outerPlazaBand.rotation.x = -Math.PI * 0.5;
  outerPlazaBand.position.set(0, swH + 0.02, 0);
  root.add(outerPlazaBand);

  // Cardinal promenade runners with clean dressed sandstone ashlar flags (no tie-rod dots!)
  const runnerMatNS = mats.promenade.clone();
  const nsTexMap = runnerMatNS.map?.clone();
  const nsTexNorm = runnerMatNS.normalMap?.clone();
  const nsTexAO = runnerMatNS.aoMap?.clone();
  if (nsTexMap) {
    nsTexMap.repeat.set(2, 26);
    nsTexMap.needsUpdate = true;
    runnerMatNS.map = nsTexMap;
  }
  if (nsTexNorm) {
    nsTexNorm.repeat.set(2, 26);
    nsTexNorm.needsUpdate = true;
    runnerMatNS.normalMap = nsTexNorm;
  }
  if (nsTexAO) {
    nsTexAO.repeat.set(2, 26);
    nsTexAO.needsUpdate = true;
    runnerMatNS.aoMap = nsTexAO;
  }

  const runnerMatEW = mats.promenade.clone();
  const ewTexMap = runnerMatEW.map?.clone();
  const ewTexNorm = runnerMatEW.normalMap?.clone();
  const ewTexAO = runnerMatEW.aoMap?.clone();
  if (ewTexMap) {
    ewTexMap.repeat.set(26, 2);
    ewTexMap.needsUpdate = true;
    runnerMatEW.map = ewTexMap;
  }
  if (ewTexNorm) {
    ewTexNorm.repeat.set(26, 2);
    ewTexNorm.needsUpdate = true;
    runnerMatEW.normalMap = ewTexNorm;
  }
  if (ewTexAO) {
    ewTexAO.repeat.set(26, 2);
    ewTexAO.needsUpdate = true;
    runnerMatEW.aoMap = ewTexAO;
  }

  // Apply shared layered-noise snow patches onto cloned promenade runners (clone() drops onBeforeCompile!)
  applySnowPatchShader(runnerMatNS, {
    cacheKey: 'runner_ns_snow',
    noiseScale: 0.22,
    normalThreshold: 0.30,
    strength: 0.62,
    snowRoughness: 0.9,
  });
  applySnowPatchShader(runnerMatEW, {
    cacheKey: 'runner_ew_snow',
    noiseScale: 0.22,
    normalThreshold: 0.30,
    strength: 0.62,
    snowRoughness: 0.9,
  });

  const nsRunner = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 90), runnerMatNS);
  nsRunner.rotation.x = -Math.PI * 0.5;
  nsRunner.position.set(0, swH + 0.014, 0);
  nsRunner.receiveShadow = true;
  root.add(nsRunner);

  const ewRunner = new THREE.Mesh(new THREE.PlaneGeometry(90, 5.2), runnerMatEW);
  ewRunner.rotation.x = -Math.PI * 0.5;
  ewRunner.position.set(0, swH + 0.014, 0);
  ewRunner.receiveShadow = true;
  root.add(ewRunner);

  // Stepping stone path leading from central promenade to Master Craftsman Workshop
  const inlayGeo = new THREE.PlaneGeometry(1.6, 1.0);
  inlayGeo.rotateX(-Math.PI * 0.5);
  const inlaySpots: Array<{ x: number; y: number; z: number }> = [];
  for (let z = 14; z <= 36; z += 4.2) {
    inlaySpots.push({ x: -1.65, y: swH + 0.022, z });
    inlaySpots.push({ x: 1.65, y: swH + 0.022, z });
  }
  for (let x = -18; x <= -6; x += 2.6) {
    inlaySpots.push({ x, y: swH + 0.022, z: 10.5 });
  }
  root.add(buildInstancedProps(inlayGeo, mats.granite, inlaySpots, false, true));

  // Instanced steel bollards along North & South plaza edges (single draw call + circle colliders)
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.135, 0.88, 10);
  const bollardSpots: Array<{ x: number; y: number; z: number }> = [];
  for (let bx = -42; bx <= 42; bx += 6) {
    if (Math.abs(bx) < 6) continue;
    bollardSpots.push({ x: bx, y: swH + 0.44, z: -45.1 });
    bollardSpots.push({ x: bx, y: swH + 0.44, z: 45.1 });
    circleColliders.push({ x: bx, z: -45.1, r: 0.18 });
    circleColliders.push({ x: bx, z: 45.1, r: 0.18 });
  }
  root.add(buildInstancedProps(bollardGeo, mats.paintedSteelDark, bollardSpots, true, true));

  // Two civic timber pergolas flanking the plaza walkways
  addStatic(buildPergola(mats), -16.5, swH + 0.34, -22.5, 0, { w: 7.4, d: 4.2, pad: 0.1 });
  addStatic(buildPergola(mats), 16.5, swH + 0.34, -22.5, 0, { w: 7.4, d: 4.2, pad: 0.1 });

  // Realistic sculpted granite planters (upgrade cleanly to real shrub_02 + orange flower_gazania + lavender spikes)
  const planterConfigs: Array<{ x: number; z: number; w: number; d: number; flower: 'gold' | 'lavender'; seed: number }> = [
    { x: -6.2, z: 23, w: 3.2, d: 1.3, flower: 'gold', seed: 101 },
    { x: 6.2, z: 23, w: 3.2, d: 1.3, flower: 'lavender', seed: 202 },
    { x: -6.2, z: -15, w: 3.0, d: 1.25, flower: 'lavender', seed: 303 },
    { x: 6.2, z: -15, w: 3.0, d: 1.25, flower: 'gold', seed: 404 },
  ];
  for (const pc of planterConfigs) {
    const built = buildRealisticPlanter(mats, foliageBank.leafMat.oak, {
      width: pc.w,
      depth: pc.d,
      flower: pc.flower,
      seed: pc.seed,
    });
    planterHandles.push(built.upgradeHandle);
    addStatic(built.group, pc.x, swH, pc.z, 0, { w: pc.w, d: pc.d });
  }

  // Civic Wayfinding Map Kiosk beside South-East plaza approach
  addStatic(buildWayfindingKiosk(mats, maxAnisotropy), 6.2, swH, 32, -0.35, { w: 1.6, d: 0.6 });

  // Outdoor patio tables with parasols beside Cafe Verde (round exact colliders)
  for (const [tx, tz] of [
    [22.5, 19.5],
    [22.5, 24.5],
  ] as const) {
    const tableGrp = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.08, 10), mats.paintedSteelDark);
    base.position.y = 0.04;
    tableGrp.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.35, 8), mats.paintedSteelDark);
    pole.position.y = 1.18;
    tableGrp.add(pole);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.06, 14), mats.wood);
    top.position.y = 0.76;
    top.castShadow = true;
    tableGrp.add(top);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.48, 8), mats.stuccoLight);
    canopy.position.y = 2.48;
    canopy.castShadow = true;
    tableGrp.add(canopy);
    addStatic(tableGrp, tx, swH, tz, 0, { w: 1.5, d: 1.5, circleRadius: 0.78 });
  }

  // Grand Multi-Tier Founder's Fountain (exact circular basin collider) + ultra-light distant stand-in
  const fountain = buildFountain(mats);
  fountain.traverse((o) => {
    if (o.userData.isWaterPlume) waterPlumes.push(o);
    if (o.userData.isWaterRipple && o instanceof THREE.Mesh) waterRipples.push(o);
  });
  addStatic(fountain, 0, swH, 0, 0, { w: 13.6, d: 13.6, circleRadius: 7.15 });
  {
    const fProxy = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.1, 1.0, 12), mats.granite);
    basin.position.y = 0.5;
    fProxy.add(basin);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 0.2, 12), mats.water);
    pool.position.y = 0.95;
    fProxy.add(pool);
    const spout = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4.6, 8), mats.stuccoLight);
    spout.position.y = 2.6;
    fProxy.add(spout);
    fProxy.position.set(0, swH, 0);
    getProxyChunk(0, 0).add(fProxy);
  }

  // Circular plaza benches facing Founder's Fountain (rotated OBBs)
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const bx = Math.sin(ang) * 10.2;
    const bz = Math.cos(ang) * 10.2;
    addStatic(buildBench(mats), bx, swH, bz, ang + Math.PI, { w: 1.9, d: 0.7, pad: 0.14 });
  }

  // --- 5. SIGNATURE ARTISAN WORKSHOP HQ & CAFE VERDE ---
  const workshop = buildArtisanWorkshop(mats, maxAnisotropy);
  addStatic(workshop, -27, swH, 10, 0, { w: 15.6, d: 12.0, pad: 0.35 });
  addProxyBox(-27, swH, 10, 0, 15.6, 7.6, 12.0, mats.brick, { accentHex: 0xc9742a });

  const cafe = buildRetailBuilding(mats, {
    width: 11.5,
    depth: 9.5,
    floors: 1,
    title: 'CAFE VERDE',
    subtitle: 'Coffee & Bakery',
    awningHex: 0x2f6a4b,
    facadeType: 'stucco',
    maxAnisotropy,
  });
  addStatic(cafe, 31, swH, 22, -Math.PI * 0.5, { w: 11.5, d: 9.5, pad: 0.35 });
  addProxyBox(31, swH, 22, -Math.PI * 0.5, 11.5, 5.2, 9.5, mats.stuccoLight, { accentHex: 0x2f6a4b });

  // --- 6. DOWNTOWN FINANCIAL DISTRICT (Cool, Warm & Bronze Glass Skyscrapers) ---
  addStatic(
    buildSkyscraper(mats, {
      width: 22,
      depth: 18,
      height: 68,
      warm: false,
      hasSpire: true,
      signLabel: 'MERIDIAN',
      maxAnisotropy,
    }),
    0,
    swH,
    -82,
    0,
    { w: 24.4, d: 20.4, pad: 0.3 },
  );
  addProxyBox(0, swH, -82, 0, 22, 68, 18, mats.glassTowerCool, { hasSpire: true });

  addStatic(
    buildSkyscraper(mats, {
      width: 18,
      depth: 18,
      height: 54,
      bronze: true,
      hasHelipad: true,
      signLabel: 'APEX',
      maxAnisotropy,
    }),
    -30,
    swH,
    -84,
    0,
    { w: 20.4, d: 20.4, pad: 0.3 },
  );
  addProxyBox(-30, swH, -84, 0, 18, 54, 18, mats.glassTowerBronze);

  addStatic(
    buildSkyscraper(mats, { width: 17, depth: 17, height: 48, warm: true }),
    30,
    swH,
    -84,
    0,
    { w: 19.4, d: 19.4, pad: 0.3 },
  );
  addProxyBox(30, swH, -84, 0, 17, 48, 17, mats.glassTowerWarm);

  addStatic(
    buildSkyscraper(mats, { width: 20, depth: 20, height: 42, bronze: true }),
    -82,
    swH,
    -84,
    0,
    { w: 22.4, d: 22.4, pad: 0.3 },
  );
  addProxyBox(-82, swH, -84, 0, 20, 42, 20, mats.glassTowerBronze);

  // --- 7. COMMERCIAL SHOPPING ARCADE (East across avenue) ---
  addStatic(
    buildRetailBuilding(mats, {
      width: 14,
      depth: 11,
      floors: 2,
      title: 'OAK & LOOM',
      subtitle: 'Furniture Gallery',
      awningHex: 0x1f6f7e,
      facadeType: 'sand',
      maxAnisotropy,
    }),
    82,
    swH,
    -18,
    -Math.PI * 0.5,
    { w: 14, d: 11, pad: 0.35 },
  );
  addProxyBox(82, swH, -18, -Math.PI * 0.5, 14, 9.2, 11, mats.stuccoSand, { accentHex: 0x1f6f7e });

  addStatic(
    buildRetailBuilding(mats, {
      width: 15,
      depth: 11,
      floors: 3,
      title: 'HARBOR ARCADE',
      subtitle: 'Design & Living',
      awningHex: 0xb64b3a,
      facadeType: 'brick',
      maxAnisotropy,
    }),
    82,
    swH,
    0,
    -Math.PI * 0.5,
    { w: 15, d: 11, pad: 0.35 },
  );
  addProxyBox(82, swH, 0, -Math.PI * 0.5, 15, 12.6, 11, mats.brick, { accentHex: 0xb64b3a });

  addStatic(
    buildRetailBuilding(mats, {
      width: 13.5,
      depth: 11,
      floors: 2,
      title: 'STUDIO NORD',
      subtitle: 'Homeware & Lighting',
      awningHex: 0x354b63,
      facadeType: 'stucco',
      maxAnisotropy,
    }),
    82,
    swH,
    18,
    -Math.PI * 0.5,
    { w: 13.5, d: 11, pad: 0.35 },
  );
  addProxyBox(82, swH, 18, -Math.PI * 0.5, 13.5, 9.2, 11, mats.stuccoLight, { accentHex: 0x354b63 });
  addStatic(buildBusShelter(mats), 65.5, swH, -6, -Math.PI * 0.5, { w: 4.6, d: 1.9, pad: 0.15 });

  // --- 8. INDUSTRIAL MANUFACTURING & TIMBER DEPOT ---
  addStatic(buildWarehouse(mats), -84, swH, 10, Math.PI * 0.5, { w: 20, d: 14, pad: 0.4 });
  addProxyBox(-84, swH, 10, Math.PI * 0.5, 20, 9.2, 14, mats.concrete);
  addStatic(buildWarehouse(mats), -84, swH, -24, Math.PI * 0.5, { w: 20, d: 14, pad: 0.4 });
  addProxyBox(-84, swH, -24, Math.PI * 0.5, 20, 9.2, 14, mats.concrete);
  addStatic(
    buildRetailBuilding(mats, {
      width: 14,
      depth: 11,
      floors: 1,
      title: 'STEEL & TIMBER',
      subtitle: 'Supply Co.',
      awningHex: 0xc9742a,
      facadeType: 'brick',
      maxAnisotropy,
    }),
    -82,
    swH,
    82,
    Math.PI * 0.5,
    { w: 14, d: 11, pad: 0.35 },
  );
  addProxyBox(-82, swH, 82, Math.PI * 0.5, 14, 5.4, 11, mats.brick, { accentHex: 0xc9742a });

  // --- 9. RESIDENTIAL NEIGHBOURHOOD ---
  const townCoords: Array<[number, number, number, 'brick' | 'stucco' | 'sand']> = [
    [78, 78, 0, 'brick'],
    [94, 78, 0, 'stucco'],
    [78, 96, Math.PI, 'sand'],
    [94, 96, Math.PI, 'brick'],
    [-20, 82, Math.PI, 'stucco'],
    [-4, 82, Math.PI, 'brick'],
    [12, 82, Math.PI, 'sand'],
    [28, 82, Math.PI, 'stucco'],
  ];
  for (const [tx, tz, rot, variant] of townCoords) {
    addStatic(
      buildTownhouse(mats, { width: 11, depth: 9.5, floors: 3, variant }),
      tx,
      swH,
      tz,
      rot,
      { w: 11, d: 9.5, pad: 0.35 },
    );
    const townMat =
      variant === 'brick' ? mats.brick : variant === 'sand' ? mats.stuccoSand : mats.stuccoLight;
    addProxyBox(tx, swH, tz, rot, 11, 10.6, 9.5, townMat);
  }

  // --- 10. LUXURY TERRACE DISTRICT ---
  addStatic(buildLuxuryVilla(mats), 82, swH, -82, 0, { w: 18, d: 15, pad: 0.35 });
  addProxyBox(82, swH, -82, 0, 18, 7.6, 15, mats.stuccoLight, { accentHex: 0xc5a25d });
  addStatic(buildLuxuryVilla(mats), 104, swH, -82, -Math.PI * 0.5, { w: 18, d: 15, pad: 0.35 });
  addProxyBox(104, swH, -82, -Math.PI * 0.5, 18, 7.6, 15, mats.stuccoLight, { accentHex: 0xc5a25d });

  // --- 11. PARKED BAY VEHICLES & HERO SUPERCAR SHOWROOM (seated flush on sidewalk elevation swH) ---
  const parkedConfigs: Array<[number, number, number, 'sedan' | 'suv' | 'van', number]> = [
    [-19, 22.4, Math.PI * 0.5, 'van', 0xdce0e5],
    [40, 2, 0, 'sedan', 0x355c7d],
    [40, -14, Math.PI, 'suv', 0x7b3e3e],
    [68, 22, 0, 'sedan', 0x2d4a43],
    [68, -28, Math.PI, 'van', 0xc9742a],
  ];
  for (const [vx, vz, rot, type, color] of parkedConfigs) {
    const { group, halfW, halfL } = buildVehicle(mats, type, color);
    addStatic(group, vx, swH, vz, rot, { w: halfW * 2, d: halfL * 2, pad: 0.1 });
  }

  // Hero Procedural Showcase Supercars (clearcoat metallic flake + live CubeCamera reflections!)
  const heroSupercarGroups: THREE.Object3D[] = [];
  const heroReflectiveMats: THREE.MeshPhysicalMaterial[] = [];
  const showcaseSpecs: Array<[number, number, number, number, number]> = [
    // [x, z, rotY, paintHex, caliperHex] — clearly framed from Spawn (0, 27) & Title sweep!
    [-3.6, 15.2, 2.48, 0x7120e8, 0xf4c418], // Electric Violet w/ yellow calipers (rear 3/4 view!)
    [4.6, 14.2, -2.55, 0xf4c214, 0xd82020], // Solar Yellow w/ red calipers
    [-9.8, 28.4, 0.55, 0x1680f0, 0xf4c418], // Cobalt Blue w/ yellow calipers
    [40.0, -5.8, 0.0, 0xda1e2c, 0xf4c418], // Crimson Red facing boulevard & frozen lake
  ];
  for (const [sx, sz, rotY, paintHex, caliperHex] of showcaseSpecs) {
    const sc = buildProceduralSupercar(mats, paintHex, {
      uniqueMaterial: true,
      caliperHex,
    });
    addStatic(sc.group, sx, swH, sz, rotY, {
      w: sc.halfW * 2,
      d: sc.halfL * 2,
      pad: 0.14,
    });
    heroSupercarGroups.push(sc.group);
    heroReflectiveMats.push(...sc.reflectiveMaterials);
  }
  const heroSupercars = {
    groups: heroSupercarGroups,
    probeAnchor: new THREE.Vector3(0, swH + 0.9, 13.8),
    reflectiveMaterials: heroReflectiveMats,
  };

  // --- 12. INTERSECTION TRAFFIC LIGHT GANTRIES & STREET SIGNS ---
  addStatic(buildTrafficLight(mats), -45.4, swH, -45.4, Math.PI, { w: 0.6, d: 0.6, circleRadius: 0.34 });
  addStatic(buildTrafficLight(mats), 45.4, swH, -45.4, 0, { w: 0.6, d: 0.6, circleRadius: 0.34 });
  addStatic(buildTrafficLight(mats), -45.4, swH, 45.4, Math.PI, { w: 0.6, d: 0.6, circleRadius: 0.34 });
  addStatic(buildTrafficLight(mats), 45.4, swH, 45.4, 0, { w: 0.6, d: 0.6, circleRadius: 0.34 });

  addStatic(buildStreetSign(mats, 'PLAZA AVE', maxAnisotropy, 'street'), -44.2, swH, -44.2, 0, { w: 0.4, d: 0.4, circleRadius: 0.18 });
  addStatic(buildStreetSign(mats, 'MARKET ST', maxAnisotropy, 'street'), 44.2, swH, 44.2, -Math.PI * 0.5, { w: 0.4, d: 0.4, circleRadius: 0.18 });
  addStatic(buildStreetSign(mats, 'STOP', maxAnisotropy, 'stop'), -44.5, swH, 43.0, 0, { w: 0.4, d: 0.4, circleRadius: 0.18 });
  addStatic(buildStreetSign(mats, 'STOP', maxAnisotropy, 'stop'), 44.5, swH, -43.0, Math.PI, { w: 0.4, d: 0.4, circleRadius: 0.18 });

  // --- 13. STREETLIGHTS & BRANCHING THREE.LOD TREES ---
  const lampPositions: Array<[number, number, number]> = [
    [-46.5, -34, 0],
    [-46.5, 0, 0],
    [-46.5, 34, 0],
    [46.5, -34, Math.PI],
    [46.5, 0, Math.PI],
    [46.5, 34, Math.PI],
    [-32, -46.5, -Math.PI * 0.5],
    [0, -46.5, -Math.PI * 0.5],
    [32, -46.5, -Math.PI * 0.5],
    [-32, 46.5, Math.PI * 0.5],
    [0, 46.5, Math.PI * 0.5],
    [32, 46.5, Math.PI * 0.5],
  ];
  for (const [lx, lz, rot] of lampPositions) {
    addStatic(buildStreetlight(mats), lx, swH, lz, rot, { w: 0.5, d: 0.5, circleRadius: 0.28 });
  }

  // --- 13. REALISTIC 3-TIER LOD TREES (Sakura Cherry Blossom, Oak, Golden) & FALLING PETALS ---
  const petalSources: Array<{ x: number; z: number; species: TreeSpecies }> = [];

  const soilCollarGeo = new THREE.CylinderGeometry(0.86, 0.98, 0.12, 10);
  const placeTree = (x: number, y: number, z: number, scale: number, species: TreeSpecies, seed: number) => {
    const rotY = (seed * 1.37) % (Math.PI * 2);
    const tree = buildRealisticTree(foliageBank, species, scale, seed);
    tree.traverse((child) => {
      if (child instanceof THREE.Mesh) child.userData.sharedTreeGeo = true;
    });
    const soil = new THREE.Mesh(soilCollarGeo, mats.dirtSoil);
    soil.position.y = 0.06;
    soil.receiveShadow = true;
    soil.userData.sharedTreeGeo = true;
    tree.add(soil);
    // Soft blue-grey ambient occlusion contact disc at the base of every tree (never black!)
    const treeAO = new THREE.Mesh(treeAOGeo, treeAOMat);
    treeAO.position.y = 0.032;
    treeAO.scale.setScalar(Math.max(0.85, scale * 1.12));
    treeAO.userData.sharedTreeGeo = true;
    tree.add(treeAO);
    // Solid trunk collider (allows walking freely beneath the raised >=2.2m canopy!)
    const trunkR = Math.max(0.38, 0.42 * scale);
    addStatic(tree, x, y, z, rotY, { w: trunkR * 2, d: trunkR * 2, circleRadius: trunkR });
    petalSources.push({ x, z, species });
    // Ultra-lightweight 4-tri real-snapshot cross-billboard inside proxyChunk so distant trees blend seamlessly!
    const farProxy = buildTreeProxy(foliageBank, species, scale, seed);
    farProxy.traverse((child) => {
      if (child instanceof THREE.Mesh) child.userData.sharedTreeGeo = true;
    });
    farProxy.position.set(x, y, z);
    farProxy.rotation.y = rotY;
    getProxyChunk(x, z).add(farProxy);
  };

  // Hero Sakura & Lush Oak groves around Founder's Plaza, Cafe Verde & Workshop
  const heroTreeList: Array<[number, number, number, TreeSpecies]> = [
    // Iconic Cherry Blossom ring framing Founder's Fountain & spawn promenade
    [-11.8, 22, 1.12, 'sakura'],
    [11.8, 22, 1.16, 'sakura'],
    [-14.2, 6, 1.12, 'sakura'],
    [14.2, 6, 1.14, 'sakura'],
    [-11.5, -18, 1.24, 'sakura'],
    [11.5, -18, 1.18, 'sakura'],
    [-22.5, -26, 1.22, 'sakura'],
    [22.5, -26, 1.26, 'sakura'],
    // Lush Oak & Golden accents filling Civic Plaza lawns
    [22.5, -16, 1.12, 'oak'],
    [18.5, 22, 1.22, 'oak'],
    [14.5, 30, 1.08, 'golden'],
    [-16.5, 32, 1.1, 'oak'],
    [42, -32, 1.15, 'oak'],
    [42, 32, 1.12, 'sakura'],
    [-42, -30, 1.14, 'golden'],
    [-42, 32, 1.12, 'sakura'],
    // Sakura Avenue lining mid-ring intersections
    [68, 60, 1.18, 'oak'],
    [68, -60, 1.18, 'sakura'],
    [-14, -68, 1.2, 'sakura'],
    [14, -68, 1.14, 'sakura'],
    [28, 64, 1.12, 'oak'],
    [-28, 64, 1.1, 'sakura'],
  ];
  for (let i = 0; i < heroTreeList.length; i++) {
    const [tx, tz, sc, sp] = heroTreeList[i];
    placeTree(tx, swH, tz, sc, sp, 1000 + i * 31);
  }

  // --- 13b. EXPANDED OUTER RING & GRAND PERIMETER CITY ARCHITECTURE (520m x 520m) ---
  const outerSkyscrapers: Array<[number, number, number, number, number, 'cool' | 'warm' | 'bronze', string?]> = [
    [-164, -158, 22, 72, 22, 'cool'],
    [-96, -166, 26, 86, 22, 'warm', 'HORIZON'],
    [-34, -166, 22, 78, 20, 'bronze'],
    [28, -166, 24, 94, 22, 'cool', 'SOVEREIGN'],
    [92, -166, 20, 64, 20, 'warm'],
    [-166, -88, 22, 58, 22, 'bronze'],
    [-166, -24, 20, 48, 20, 'cool'],
    [166, -158, 20, 52, 20, 'warm'],
    // Grand Northern Perimeter Skyline (along Z = -240)
    [-176, -240, 24, 88, 22, 'cool'],
    [-112, -240, 26, 104, 22, 'bronze', 'ZENITH'],
    [-46, -240, 24, 82, 22, 'warm'],
    [18, -240, 28, 118, 24, 'cool', 'APEX PRIME'],
    [88, -240, 24, 76, 22, 'bronze'],
    [156, -240, 22, 68, 22, 'warm'],
  ];
  for (const [sx, sz, sw, sh, sd, tone, sign] of outerSkyscrapers) {
    addStatic(
      buildSkyscraper(mats, {
        width: sw,
        depth: sd,
        height: sh,
        warm: tone === 'warm',
        bronze: tone === 'bronze',
        hasSpire: sh > 80,
        hasHelipad: sh > 60 && sh <= 80,
        signLabel: sign,
        maxAnisotropy,
      }),
      sx,
      swH,
      sz,
      0,
      { w: sw + 2.4, d: sd + 2.4, pad: 0.3 },
    );
    const pMat =
      tone === 'bronze' ? mats.glassTowerBronze : tone === 'warm' ? mats.glassTowerWarm : mats.glassTowerCool;
    addProxyBox(sx, swH, sz, 0, sw, sh, sd, pMat, { hasSpire: sh > 80 });
  }

  // East Waterfront Commercial Strip & Luxury Terrace Expansion
  const outerRetail: Array<[number, number, number, string, string, number, 'brick' | 'stucco' | 'sand']> = [
    [162, -26, -Math.PI * 0.5, 'BAYVIEW', 'Bistro & Market', 0x1f6f7e, 'stucco'],
    [162, 6, -Math.PI * 0.5, 'MARINA LOFT', 'Interior Studio', 0x354b63, 'sand'],
    [162, 34, -Math.PI * 0.5, 'SOLSTICE', 'Gallery & Design', 0xb64b3a, 'brick'],
  ];
  for (const [rx, rz, rot, title, subtitle, awning, facade] of outerRetail) {
    addStatic(
      buildRetailBuilding(mats, {
        width: 15,
        depth: 11,
        floors: 2,
        title,
        subtitle,
        awningHex: awning,
        facadeType: facade,
        maxAnisotropy,
      }),
      rx,
      swH,
      rz,
      rot,
      { w: 15, d: 11, pad: 0.35 },
    );
    const fMat = facade === 'brick' ? mats.brick : facade === 'sand' ? mats.stuccoSand : mats.stuccoLight;
    addProxyBox(rx, swH, rz, rot, 15, 9.2, 11, fMat, { accentHex: awning });
  }

  // South-East Outer & Perimeter Residential Avenue Townhouses
  const outerTowns: Array<[number, number, number, 'brick' | 'stucco' | 'sand']> = [
    [-40, 162, Math.PI, 'brick'],
    [-20, 162, Math.PI, 'sand'],
    [0, 162, Math.PI, 'stucco'],
    [20, 162, Math.PI, 'brick'],
    [40, 162, Math.PI, 'stucco'],
    [82, 162, Math.PI, 'sand'],
    [102, 162, Math.PI, 'brick'],
    [162, 82, -Math.PI * 0.5, 'stucco'],
    [162, 102, -Math.PI * 0.5, 'sand'],
    [162, 122, -Math.PI * 0.5, 'brick'],
    // Grand South Avenue townhouses
    [-28, 240, Math.PI, 'stucco'],
    [4, 240, Math.PI, 'brick'],
    [36, 240, Math.PI, 'sand'],
    [78, 240, Math.PI, 'stucco'],
    [110, 240, Math.PI, 'brick'],
    [152, 240, Math.PI, 'sand'],
  ];
  for (const [tx, tz, rot, variant] of outerTowns) {
    addStatic(
      buildTownhouse(mats, { width: 11, depth: 9.5, floors: 3, variant }),
      tx,
      swH,
      tz,
      rot,
      { w: 11, d: 9.5, pad: 0.35 },
    );
    const townMat =
      variant === 'brick' ? mats.brick : variant === 'sand' ? mats.stuccoSand : mats.stuccoLight;
    addProxyBox(tx, swH, tz, rot, 11, 10.6, 9.5, townMat);
  }

  // South-West Outer & Perimeter Industrial Logistics Warehouses
  for (const [wx, wz, rot] of [
    [-162, 50, Math.PI * 0.5],
    [-162, 92, Math.PI * 0.5],
    [-162, 146, Math.PI * 0.5],
    [-102, 162, Math.PI],
    [-240, 20, Math.PI * 0.5],
    [-240, 88, Math.PI * 0.5],
    [-240, 154, Math.PI * 0.5],
  ] as const) {
    addStatic(buildWarehouse(mats), wx, swH, wz, rot, { w: 20, d: 14, pad: 0.4 });
    addProxyBox(wx, swH, wz, rot, 20, 9.2, 14, mats.concrete);
  }

  // Additional Luxury Villas overlooking the eastern bay
  for (const [vx, vz] of [
    [162, -78],
    [162, -110],
    [240, -64],
    [240, -104],
    [240, 24],
    [240, 72],
  ] as const) {
    addStatic(buildLuxuryVilla(mats), vx, swH, vz, -Math.PI * 0.5, { w: 18, d: 15, pad: 0.35 });
    addProxyBox(vx, swH, vz, -Math.PI * 0.5, 18, 7.6, 15, mats.stuccoLight, { accentHex: 0xc5a25d });
  }

  // Outer Boulevard Streetlamps & Sakura/Oak Tree-Lined Grand Parkways
  for (const pos of [-104, -32, 32, 104]) {
    addStatic(buildStreetlight(mats), -127.5, swH, pos, 0, { w: 0.5, d: 0.5, circleRadius: 0.28 });
    addStatic(buildStreetlight(mats), 127.5, swH, pos, Math.PI, { w: 0.5, d: 0.5, circleRadius: 0.28 });
    addStatic(buildStreetlight(mats), pos, swH, -127.5, -Math.PI * 0.5, { w: 0.5, d: 0.5, circleRadius: 0.28 });
    addStatic(buildStreetlight(mats), pos, swH, 127.5, Math.PI * 0.5, { w: 0.5, d: 0.5, circleRadius: 0.28 });
  }
  const speciesCycle: readonly TreeSpecies[] = ['sakura', 'oak', 'golden', 'sakura'];
  let tIdx = 0;
  for (let p = -188; p <= 188; p += 32) {
    const sp1 = speciesCycle[tIdx++ % speciesCycle.length];
    const sp2 = speciesCycle[tIdx++ % speciesCycle.length];
    placeTree(-188, swH, p, 1.24, sp1, 3000 + tIdx * 17);
    placeTree(p, swH, 188, 1.22, sp2, 3500 + tIdx * 19);
    if (Math.abs(p) > 40) {
      placeTree(148, swH, p, 1.15, p % 64 === 0 ? 'sakura' : 'oak', 4000 + tIdx * 23);
      placeTree(-228, swH, p, 1.28, 'oak', 4500 + tIdx * 29);
      placeTree(228, swH, p, 1.2, sp1, 5000 + tIdx * 31);
    }
  }

  // Single-draw-call falling cherry blossom petals & drifting leaves system
  const petals = new FallingPetalsSystem(petalSources, 260);
  root.add(petals.mesh);

  // Distant decorative backdrop towers kept strictly west/south of the northern Alpine Lake valley
  const bgSpecs: Array<[number, number, number, number, number, number]> = [
    [-325, -135, 28, 72, 28, 2],
  ];
  for (const [bx, bz, bw, bh, bd, matIdx] of bgSpecs) {
    const towerMat =
      matIdx === 2 ? mats.glassTowerBronze : matIdx === 1 ? mats.glassTowerWarm : mats.glassTowerCool;
    const tGrp = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), towerMat);
    shaft.position.y = bh * 0.5;
    tGrp.add(shaft);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.9, 1.4, bd + 0.9), mats.paintedSteelDark);
    cap.position.y = bh + 0.7;
    tGrp.add(cap);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, bh * 0.14, bd * 0.72), towerMat);
    crown.position.y = bh + 1.4 + bh * 0.07;
    tGrp.add(crown);
    tGrp.position.set(bx, 0, bz);
    root.add(tGrp);
  }

  // --- 14. DISTANT LANDMARK LOCATOR MARKERS (fade in cleanly beyond 26m so places are easy to spot) ---
  const MARKER_LABELS: Record<string, { label: string; y: number }> = {
    artisan_workshop: { label: 'WORKSHOP HQ', y: 8.2 },
    founders_fountain: { label: 'CIVIC PLAZA', y: 6.8 },
    meridian_tower: { label: 'MERIDIAN TOWER', y: 12.2 },
    harbor_arcade: { label: 'HARBOR ARCADE', y: 9.5 },
    alder_residences: { label: 'ALDER STREET', y: 9.0 },
    crestview_villa: { label: 'CRESTVIEW', y: 7.4 },
    timber_depot: { label: 'TIMBER DEPOT', y: 8.2 },
  };
  const landmarkSprites: Array<{ sprite: THREE.Sprite; x: number; z: number; mat: THREE.SpriteMaterial }> = [];

  for (const lm of LANDMARKS) {
    const info = MARKER_LABELS[lm.id];
    if (!info) continue;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 84;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Crisp floating dark slate tag with subtle accent bar
      ctx.fillStyle = 'rgba(16, 24, 36, 0.84)';
      ctx.fillRect(10, 4, 300, 56);
      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 2;
      ctx.strokeRect(10, 4, 300, 56);
      ctx.fillStyle = lm.accentHex;
      ctx.fillRect(10, 4, 12, 56);

      // Small downward pointer triangle so marker pins clearly to its building
      ctx.fillStyle = lm.accentHex;
      ctx.beginPath();
      ctx.moveTo(150, 60);
      ctx.lineTo(170, 60);
      ctx.lineTo(160, 78);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F6F3ED';
      ctx.font = 'bold 25px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(info.label, 166, 33);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    localTextures.push(tex);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
    });
    localMaterials.push(mat);
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(lm.x, info.y, lm.z);
    sprite.scale.set(10, 10 * (84 / 320), 1);
    sprite.renderOrder = 10;
    sprite.visible = false;
    root.add(sprite);
    landmarkSprites.push({ sprite, x: lm.x, z: lm.z, mat });
  }

  let lastKey = '';
  let lastRadius = -1;
  let lastVisibleCount = 0;
  const updateStreaming = (playerX: number, playerZ: number, radius: number): number => {
    const cx = Math.floor(playerX / WORLD_CONFIG.chunkSize);
    const cz = Math.floor(playerZ / WORLD_CONFIG.chunkSize);
    const k = `${cx},${cz}`;
    if (k === lastKey && radius === lastRadius) {
      return lastVisibleCount;
    }
    lastKey = k;
    lastRadius = radius;
    const active = computeActiveChunks(
      playerX,
      playerZ,
      WORLD_CONFIG.chunkSize,
      radius,
      chunks.keys(),
    );
    let visibleCount = 0;
    chunks.forEach((grp, key) => {
      const show = active.has(key);
      grp.visible = show;
      const proxy = proxyChunks.get(key);
      if (proxy) proxy.visible = !show;
      if (show) visibleCount++;
    });
    // Ensure any proxy-only chunk stays visible as a frozen stand-in
    proxyChunks.forEach((proxy, key) => {
      if (!chunks.has(key)) proxy.visible = true;
    });
    lastVisibleCount = visibleCount;
    return visibleCount;
  };

  const updateLandmarkMarkers = (playerX: number, playerZ: number): void => {
    for (let i = 0; i < landmarkSprites.length; i++) {
      const item = landmarkSprites[i];
      const dist = Math.hypot(item.x - playerX, item.z - playerZ);
      if (dist < 26 || dist > 220) {
        item.sprite.visible = false;
        continue;
      }
      const alpha = Math.min(0.82, (dist - 26) / 28);
      item.mat.opacity = alpha;
      const w = Math.max(6.4, Math.min(14.5, dist * 0.095));
      item.sprite.scale.set(w, w * (84 / 320), 1);
      item.sprite.visible = true;
    }
  };

  // --- 15. POPULATE REAL CC0 POLY HAVEN GLTF PROPS & FERRARI SHOWCASE CARS ---
  const populateExternalProps = (pack: ExternalAssetPack, renderer?: THREE.WebGLRenderer): void => {
    const placements: PropPlacement[] = [

      // Poly Haven vintage/modern street lamps lining Civic Plaza promenade
      { id: 'street_lamp_01', x: -8.5, y: swH, z: 16, rotY: Math.PI * 0.5, targetHeight: 4.5, collider: { w: 0.5, d: 0.5, pad: 0.05 } },
      { id: 'street_lamp_01', x: 8.5, y: swH, z: 16, rotY: -Math.PI * 0.5, targetHeight: 4.5, collider: { w: 0.5, d: 0.5, pad: 0.05 } },
      { id: 'street_lamp_01', x: -8.5, y: swH, z: -26, rotY: Math.PI * 0.5, targetHeight: 4.5, collider: { w: 0.5, d: 0.5, pad: 0.05 } },
      { id: 'street_lamp_01', x: 8.5, y: swH, z: -26, rotY: -Math.PI * 0.5, targetHeight: 4.5, collider: { w: 0.5, d: 0.5, pad: 0.05 } },

      // Real painted wooden park benches flanking the fountain approach
      { id: 'painted_wooden_bench', x: -5.4, y: swH, z: 19, rotY: Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.5, d: 0.72, pad: 0.1 } },
      { id: 'painted_wooden_bench', x: 5.4, y: swH, z: 19, rotY: -Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.5, d: 0.72, pad: 0.1 } },
      { id: 'painted_wooden_bench', x: -5.4, y: swH, z: -20, rotY: Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.5, d: 0.72, pad: 0.1 } },
      { id: 'painted_wooden_bench', x: 5.4, y: swH, z: -20, rotY: -Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.5, d: 0.72, pad: 0.1 } },

      // Real planter boxes beside Cafe Verde & Harborfront Arcade
      { id: 'planter_box_01', x: 24.5, y: swH, z: 17, rotY: 0, targetHeight: 0.65, collider: { w: 1.65, d: 0.78, pad: 0.08 } },
      { id: 'planter_box_01', x: 24.5, y: swH, z: 27, rotY: 0, targetHeight: 0.65, collider: { w: 1.65, d: 0.78, pad: 0.08 } },
      { id: 'planter_box_01', x: 74, y: swH, z: -12, rotY: Math.PI * 0.5, targetHeight: 0.65, collider: { w: 1.65, d: 0.78, pad: 0.08 } },
      { id: 'planter_box_01', x: 74, y: swH, z: 12, rotY: Math.PI * 0.5, targetHeight: 0.65, collider: { w: 1.65, d: 0.78, pad: 0.08 } },

      // Real fire hydrants at major intersection corners
      { id: 'fire_hydrant', x: -44.2, y: swH, z: 40, rotY: 0, targetHeight: 0.85, collider: { w: 0.55, d: 0.55, pad: 0.05 } },
      { id: 'fire_hydrant', x: 44.2, y: swH, z: 40, rotY: Math.PI, targetHeight: 0.85, collider: { w: 0.55, d: 0.55, pad: 0.05 } },
      { id: 'fire_hydrant', x: 44.2, y: swH, z: -40, rotY: Math.PI, targetHeight: 0.85, collider: { w: 0.55, d: 0.55, pad: 0.05 } },
      { id: 'fire_hydrant', x: -44.2, y: swH, z: -40, rotY: 0, targetHeight: 0.85, collider: { w: 0.55, d: 0.55, pad: 0.05 } },

      // Real street utility boxes near intersections
      { id: 'utility_box_01', x: -43.5, y: swH, z: 16, rotY: Math.PI * 0.5, targetHeight: 1.25, collider: { w: 0.9, d: 0.65, pad: 0.08 } },
      { id: 'utility_box_01', x: 65, y: swH, z: -38, rotY: -Math.PI * 0.5, targetHeight: 1.25, collider: { w: 0.9, d: 0.65, pad: 0.08 } },
      { id: 'utility_box_01', x: -67, y: swH, z: -40, rotY: 0, targetHeight: 1.25, collider: { w: 0.9, d: 0.65, pad: 0.08 } },

      // Real concrete road barriers framing Timber Depot & service bay
      { id: 'concrete_road_barrier', x: -68, y: swH, z: 21, rotY: Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.6, d: 0.7 } },
      { id: 'concrete_road_barrier', x: -68, y: swH, z: 24, rotY: Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.6, d: 0.7 } },
      { id: 'concrete_road_barrier', x: -68, y: swH, z: 4, rotY: Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.6, d: 0.7 } },
      { id: 'concrete_road_barrier', x: -127, y: swH, z: 68, rotY: Math.PI * 0.5, targetHeight: 0.9, collider: { w: 1.6, d: 0.7 } },

      // Real Craftsman Workshop props right beside Master Craftsman Workshop HQ
      { id: 'tool_cart', x: -20.2, y: swH, z: 13.8, rotY: -Math.PI * 0.35, targetHeight: 1.0, collider: { w: 1.2, d: 0.75 } },
      { id: 'metal_toolbox', x: -20.4, y: swH, z: 11.4, rotY: 0.25, targetHeight: 0.36, collider: { w: 0.65, d: 0.4, pad: 0.05 } },
      { id: 'bench_vice_01', x: -22.2, y: swH + 0.86, z: 15.8, rotY: 0.5, targetHeight: 0.24 },
    ];

    // Bake crisp 2D photo impostors once per repeated street-prop type so distant views swap 3D -> 4-tri photo quads
    const cachedImpostors = new Map<string, ImpostorAsset>();
    const getOrBakeImpostor = (id: PropPlacement['id'], scaledSample: THREE.Group): ImpostorAsset | null => {
      if (!renderer) return null;
      if (id !== 'street_lamp_01' && id !== 'painted_wooden_bench' && id !== 'planter_box_01') {
        return null;
      }
      let imp = cachedImpostors.get(id);
      if (!imp) {
        imp = bakeObjectImpostor(renderer, scaledSample, {
          size: 256,
          alphaTest: 0.3,
          viewElevation: 0.12,
        });
        cachedImpostors.set(id, imp);
        propImpostors.push(imp);
      }
      return imp;
    };

    // Original unbranded showcase supercars
    for (const [x, z, rotY, hex] of [
      [10, -64, Math.PI * 0.25, 0xc21e1e],
      [86, -64, -Math.PI * 0.22, 0xd4a42a],
      [66, 6, 0, 0x204d78],
    ]) {
      const { group } = buildProceduralSupercar(mats, hex, {});
      addStatic(group, x, swH, z, rotY, { w: 2.0, d: 4.5, pad: 0.15 });
    }

    for (const pl of placements) {
      const inst = instantiateProp(pack, pl);
      if (!inst) continue;
      // Add soft blue-grey contact AO shadow under each parked Ferrari showcase car
      if (pl.id === 'ferrari') {
        const carAO = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 5.4), mats.contactShadow);
        carAO.rotation.x = -Math.PI * 0.5;
        carAO.position.y = 0.036;
        carAO.renderOrder = 1;
        inst.add(carAO);
      }
      // Wrap repeated props inside near-3D / far-2D-photo THREE.LOD for smooth GPU scaling
      const imp = getOrBakeImpostor(pl.id, inst);
      if (imp) {
        // Reset inst local transform before wrapping inside LOD
        inst.position.set(0, 0, 0);
        inst.rotation.set(0, 0, 0);
        const switchDist = pl.id === 'street_lamp_01' ? 38 : 30;
        const lod = createNear3DFar2DLod(inst, imp, switchDist, { cullDist: 165 });
        addStatic(lod, pl.x, pl.y, pl.z, pl.rotY, pl.collider);

        // Also register ultra-lightweight 4-tri 2D photo stand-in inside proxyChunk for distant streetlamps
        if (pl.id === 'street_lamp_01') {
          const farLamp = new THREE.Mesh(imp.crossGeo, imp.material);
          farLamp.userData.sharedImpostor = true;
          farLamp.position.set(pl.x, pl.y, pl.z);
          farLamp.rotation.y = pl.rotY;
          getProxyChunk(pl.x, pl.z).add(farLamp);
        }
      } else {
        addStatic(inst, pl.x, pl.y, pl.z, pl.rotY, pl.collider);
      }
    }
    // Re-sync chunk visibility so newly added props obey active streaming radius
    lastKey = '';
    updateStreaming(0, 27, Math.max(1, lastRadius));
  };

  const populateNatureAssets = (renderer: THREE.WebGLRenderer, pack: NatureAssetPack): void => {
    disposeMountedNature?.();
    disposeMountedNature = mountRealNatureAssets(renderer, pack, lawnRes, planterHandles, getChunk);
    lastKey = '';
    updateStreaming(0, 27, Math.max(1, lastRadius));
  };

  updateStreaming(0, 27, 2);
  updateLandmarkMarkers(0, 27);

  return {
    root,
    colliders,
    circleColliders,
    staticBoxes,
    waterPlumes,
    waterRipples,
    petals,
    foliageBank,
    frozenLake,
    heroSupercars,
    updateSnowSSS: snowSSS.update,
    syncLawnTextures,
    populateExternalProps,
    populateNatureAssets,
    updateStreaming,
    updateLandmarkMarkers,
    dispose: () => {
      disposeMountedNature?.();
      for (const imp of propImpostors) imp.dispose();
      frozenLake.dispose();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          if (!obj.userData.sharedTreeGeo && !obj.userData.sharedImpostor) {
            obj.geometry.dispose();
          }
          if ((obj.userData.isWaterRipple || obj.userData.localPlanterMat) && obj.material instanceof THREE.Material) {
            obj.material.dispose();
          }
        }
      });
      for (const d of lawnRes.disposables) d.dispose();
      soilCollarGeo.dispose();
      treeAOGeo.dispose();
      snowPack.dispose();
      petals.dispose();
      foliageBank.dispose();
      for (const m of localMaterials) m.dispose();
      for (const t of localTextures) t.dispose();
      hillMat.dispose();
      nsTexMap?.dispose();
      nsTexNorm?.dispose();
      nsTexAO?.dispose();
      runnerMatNS.dispose();
      ewTexMap?.dispose();
      ewTexNorm?.dispose();
      ewTexAO?.dispose();
      runnerMatEW.dispose();
    },
  };
}
