import * as THREE from 'three';
import { type ProceduralTextureSet } from './textures';
import { applyAsphaltPomShader, applySnowPatchShader } from './world/snow';

export interface CityMaterials {
  asphalt: THREE.MeshStandardMaterial;
  roadStripe: THREE.MeshStandardMaterial;
  roadYellow: THREE.MeshStandardMaterial;
  tactileYellow: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  promenade: THREE.MeshStandardMaterial;
  granite: THREE.MeshStandardMaterial;
  curb: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteWarm: THREE.MeshStandardMaterial;
  glassTowerCool: THREE.MeshStandardMaterial;
  glassTowerWarm: THREE.MeshStandardMaterial;
  glassTowerBronze: THREE.MeshStandardMaterial;
  storeGlass: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  brickDark: THREE.MeshStandardMaterial;
  stuccoLight: THREE.MeshStandardMaterial;
  stuccoSand: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  paintedSteelDark: THREE.MeshStandardMaterial;
  paintedSteelTeal: THREE.MeshStandardMaterial;
  paintedSteelAmber: THREE.MeshStandardMaterial;
  paintedSteelRed: THREE.MeshStandardMaterial;
  stainlessSteel: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  plasticSlate: THREE.MeshStandardMaterial;
  ceramicWhite: THREE.MeshStandardMaterial;
  poolTile: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  waterfallFoam: THREE.MeshBasicMaterial;
  fountainPlume: THREE.MeshBasicMaterial;
  fountainGlow: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  dirtSoil: THREE.MeshStandardMaterial;
  treeBark: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  foliageDark: THREE.MeshStandardMaterial;
  flowerGold: THREE.MeshStandardMaterial;
  flowerLavender: THREE.MeshStandardMaterial;
  lampGlow: THREE.MeshStandardMaterial;
  headlightGlow: THREE.MeshStandardMaterial;
  taillightGlow: THREE.MeshStandardMaterial;
  signalRed: THREE.MeshStandardMaterial;
  signalAmber: THREE.MeshStandardMaterial;
  signalGreen: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createCityMaterials(
  tex: ProceduralTextureSet,
  isSoftwareGl: boolean,
): CityMaterials {
  const all: THREE.Material[] = [];
  const clonedTextures: THREE.Texture[] = [];
  const reg = <T extends THREE.Material>(m: T): T => {
    all.push(m);
    return m;
  };
  const cloneRepeat = (base: THREE.CanvasTexture, rx: number, ry: number): THREE.CanvasTexture => {
    const t = base.clone();
    t.repeat.set(rx, ry);
    t.channel = 0;
    t.needsUpdate = true;
    clonedTextures.push(t);
    return t;
  };

  // Asphalt road maps (tiled proportionally along 13m x 248m boulevard length)
  const asphaltTile = cloneRepeat(tex.asphaltMap, 2, 30);
  const asphaltNormTile = cloneRepeat(tex.asphaltNormal, 2, 30);
  const asphaltRoughTile = cloneRepeat(tex.asphaltRough, 2, 30);

  // Sidewalk ashlar stone maps (~0.8m real-world slabs across 92m plaza)
  const swTile = cloneRepeat(tex.sidewalkMap, 28, 28);
  const swNormTile = cloneRepeat(tex.sidewalkNormal, 28, 28);
  const swAOTile = cloneRepeat(tex.sidewalkAO, 28, 28);
  const swRoughTile = cloneRepeat(tex.sidewalkRough, 28, 28);

  // Clean sandstone promenade maps (used with per-runner repeats in cityBuilder)
  const grassTile = cloneRepeat(tex.grassMap, 6, 6);
  const grassNormTile = cloneRepeat(tex.grassNormal, 6, 6);

  // Animated water normal & scrolling waterfall foam clones
  const waterNormTile = cloneRepeat(tex.waterNormal, 3, 3);
  const foamTile = cloneRepeat(tex.foamMap, 4, 1);
  const plumeTile = cloneRepeat(tex.foamMap, 2, 1);

  const asphalt = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphaltTile,
      normalMap: asphaltNormTile,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: asphaltRoughTile,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.48,
    }),
  );
  applyAsphaltPomShader(asphalt, {
    cacheKey: 'city_asphalt',
    isSoftwareGl,
    snowEdgeMix: 0.22,
  });

  const roadStripe = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd9d5ca,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const roadYellow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc99c2e,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const tactileYellow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc9a038,
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const sidewalk = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: swTile,
      normalMap: swNormTile,
      normalScale: new THREE.Vector2(1.25, 1.25),
      aoMap: swAOTile,
      aoMapIntensity: 0.78,
      roughnessMap: swRoughTile,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );

  const promenade = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.promenadeMap,
      normalMap: tex.promenadeNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      aoMap: tex.promenadeAO,
      aoMapIntensity: 0.65,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.3,
    }),
  );

  const granite = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.graniteMap,
      normalMap: tex.graniteNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.62,
      metalness: 0.08,
      envMapIntensity: 0.55,
    }),
  );

  const curb = reg(
    new THREE.MeshStandardMaterial({
      color: 0x76726a,
      normalMap: tex.concreteNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.32,
    }),
  );

  const concrete = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.concreteMap,
      normalMap: tex.concreteNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      aoMap: tex.concreteAO,
      aoMapIntensity: 0.62,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.36,
    }),
  );

  const concreteWarm = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd0c6b6,
      map: tex.concreteMap,
      normalMap: tex.concreteNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      aoMap: tex.concreteAO,
      aoMapIntensity: 0.58,
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.38,
    }),
  );

  const glassTowerCool = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.glassMap,
      normalMap: tex.glassNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.glassRough,
      metalnessMap: tex.glassMetal,
      emissive: 0xffffff,
      emissiveMap: tex.glassEmissive,
      emissiveIntensity: 0,
      roughness: 1.0,
      metalness: 0.88,
      envMapIntensity: 1.75,
    }),
  );

  const glassTowerWarm = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.glassWarmMap,
      normalMap: tex.glassNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.glassRough,
      metalnessMap: tex.glassMetal,
      emissive: 0xffffff,
      emissiveMap: tex.glassWarmEmissive,
      emissiveIntensity: 0,
      roughness: 1.0,
      metalness: 0.84,
      envMapIntensity: 1.65,
    }),
  );

  const glassTowerBronze = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.glassBronzeMap,
      normalMap: tex.glassNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.glassRough,
      metalnessMap: tex.glassMetal,
      emissive: 0xffffff,
      emissiveMap: tex.glassBronzeEmissive,
      emissiveIntensity: 0,
      roughness: 1.0,
      metalness: 0.86,
      envMapIntensity: 1.68,
    }),
  );

  const storeGlass = reg(
    new THREE.MeshStandardMaterial({
      color: 0x7da6bd,
      roughness: 0.06,
      metalness: 0.32,
      transparent: true,
      opacity: isSoftwareGl ? 0.5 : 0.44,
      depthWrite: false,
      envMapIntensity: 1.7,
    }),
  );

  const brick = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.brickMap,
      normalMap: tex.brickNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      aoMap: tex.brickAO,
      aoMapIntensity: 0.72,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );

  const brickDark = reg(
    new THREE.MeshStandardMaterial({
      color: 0x8a7064,
      map: tex.brickMap,
      normalMap: tex.brickNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      aoMap: tex.brickAO,
      aoMapIntensity: 0.68,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );

  const stuccoLight = reg(
    new THREE.MeshStandardMaterial({
      color: 0xe6dfd3,
      map: tex.stuccoMap,
      normalMap: tex.stuccoNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );

  const stuccoSand = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd4be9f,
      map: tex.stuccoMap,
      normalMap: tex.stuccoNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );

  const wood = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.woodMap,
      normalMap: tex.woodNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      aoMap: tex.woodAO,
      aoMapIntensity: 0.55,
      roughness: 0.68,
      metalness: 0.0,
      envMapIntensity: 0.38,
    }),
  );

  const woodDark = reg(
    new THREE.MeshStandardMaterial({
      color: 0x6c4c34,
      map: tex.woodMap,
      normalMap: tex.woodNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.66,
      metalness: 0.0,
      envMapIntensity: 0.38,
    }),
  );

  const paintedSteelDark = reg(
    new THREE.MeshStandardMaterial({
      color: 0x262d36,
      roughness: 0.34,
      metalness: 0.72,
      envMapIntensity: 1.0,
    }),
  );

  const paintedSteelTeal = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1d6878,
      roughness: 0.32,
      metalness: 0.55,
    }),
  );

  const paintedSteelAmber = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc26c24,
      roughness: 0.38,
      metalness: 0.44,
    }),
  );

  const paintedSteelRed = reg(
    new THREE.MeshStandardMaterial({
      color: 0x9e3e36,
      roughness: 0.4,
      metalness: 0.4,
    }),
  );

  const stainlessSteel = reg(
    new THREE.MeshStandardMaterial({
      color: 0xcdd3d9,
      roughness: 0.22,
      metalness: 0.92,
      envMapIntensity: 1.35,
    }),
  );

  const brass = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc9a054,
      roughness: 0.24,
      metalness: 0.94,
      envMapIntensity: 1.35,
    }),
  );

  const plasticSlate = reg(
    new THREE.MeshStandardMaterial({
      color: 0x414a56,
      roughness: 0.42,
      metalness: 0.08,
    }),
  );

  const ceramicWhite = reg(
    new THREE.MeshStandardMaterial({
      color: 0xe3ded4,
      roughness: 0.22,
      metalness: 0.04,
      envMapIntensity: 0.72,
    }),
  );

  const poolTile = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.poolTileMap,
      roughness: 0.34,
      metalness: 0.08,
      envMapIntensity: 0.55,
    }),
  );

  const water = reg(
    new THREE.MeshStandardMaterial({
      color: 0x3b96b3,
      normalMap: waterNormTile,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.1,
      metalness: 0.22,
      transparent: true,
      opacity: 0.68,
      envMapIntensity: 1.55,
    }),
  );

  const waterfallFoam = reg(
    new THREE.MeshBasicMaterial({
      color: 0xf4fbff,
      map: foamTile,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const fountainPlume = reg(
    new THREE.MeshBasicMaterial({
      color: 0xf0f9ff,
      map: plumeTile,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const fountainGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0x9ce8f5,
      emissive: 0x52c8e0,
      emissiveIntensity: 0.25,
      roughness: 0.2,
      transparent: true,
      opacity: 0.85,
    }),
  );

  const grass = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: grassTile,
      normalMap: grassNormTile,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );

  const dirtSoil = reg(
    new THREE.MeshStandardMaterial({
      color: 0x523f2f,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.2,
    }),
  );

  const treeBark = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.barkMap,
      normalMap: tex.barkNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.22,
    }),
  );

  const foliage = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.foliageMap,
      normalMap: tex.foliageNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.3,
    }),
  );
  applySnowPatchShader(foliage, {
    cacheKey: 'mat_foliage',
    isFoliage: true,
    noiseScale: 0.52,
    normalThreshold: 0.3,
    strength: 0.45,
  });

  const foliageDark = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc2d1b6,
      map: tex.foliageMap,
      normalMap: tex.foliageNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );
  applySnowPatchShader(foliageDark, {
    cacheKey: 'mat_foliage_dark',
    isFoliage: true,
    noiseScale: 0.52,
    normalThreshold: 0.3,
    strength: 0.45,
  });

  const flowerGold = reg(
    new THREE.MeshStandardMaterial({ color: 0xd9a130, roughness: 0.78, metalness: 0.0 }),
  );
  const flowerLavender = reg(
    new THREE.MeshStandardMaterial({ color: 0x7d6ca6, roughness: 0.8, metalness: 0.0 }),
  );

  const lampGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d6,
      emissive: 0xffdf9e,
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.0,
    }),
  );

  const headlightGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3cc,
      emissiveIntensity: 1.45,
      roughness: 0.15,
    }),
  );

  const taillightGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xff5a4a,
      emissive: 0xd9261a,
      emissiveIntensity: 1.25,
      roughness: 0.25,
    }),
  );

  const signalRed = reg(
    new THREE.MeshStandardMaterial({ color: 0xd9362b, emissive: 0xc22217, emissiveIntensity: 1.15, roughness: 0.25 }),
  );
  const signalAmber = reg(
    new THREE.MeshStandardMaterial({ color: 0xeba126, emissive: 0x99610b, emissiveIntensity: 0.45, roughness: 0.25 }),
  );
  const signalGreen = reg(
    new THREE.MeshStandardMaterial({ color: 0x38b865, emissive: 0x1e8f48, emissiveIntensity: 1.1, roughness: 0.25 }),
  );

  const tireRubber = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1d2026,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.12,
    }),
  );

  const contactShadow = reg(
    new THREE.MeshBasicMaterial({
      color: 0x6f88ad,
      map: tex.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );

  return {
    asphalt,
    roadStripe,
    roadYellow,
    tactileYellow,
    sidewalk,
    promenade,
    granite,
    curb,
    concrete,
    concreteWarm,
    glassTowerCool,
    glassTowerWarm,
    glassTowerBronze,
    storeGlass,
    brick,
    brickDark,
    stuccoLight,
    stuccoSand,
    wood,
    woodDark,
    paintedSteelDark,
    paintedSteelTeal,
    paintedSteelAmber,
    paintedSteelRed,
    stainlessSteel,
    brass,
    plasticSlate,
    ceramicWhite,
    poolTile,
    water,
    waterfallFoam,
    fountainPlume,
    fountainGlow,
    grass,
    dirtSoil,
    treeBark,
    foliage,
    foliageDark,
    flowerGold,
    flowerLavender,
    lampGlow,
    headlightGlow,
    taillightGlow,
    signalRed,
    signalAmber,
    signalGreen,
    tireRubber,
    contactShadow,
    dispose: () => {
      for (const m of all) m.dispose();
      for (const t of clonedTextures) t.dispose();
    },
  };
}
