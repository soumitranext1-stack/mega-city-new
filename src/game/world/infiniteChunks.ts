import * as THREE from 'three';
import {
  applyFoliageSSS,
  buildAlpineStoneGeometry,
  buildGrassTuftVariants,
  buildSpruceTreeGeometries,
  createSpruceBranchTexture,
  type FoliageSSSHandle,
} from './alpineFoliage';
import {
  ALPINE_CONFIG,
  createSeededRng,
  getInfiniteChunkCoords,
  isChunkInsideCityCore,
  sampleAlpineHeight,
  sampleAlpineNormal,
  worldToAlpineChunk,
} from './alpineMath';

interface StreamedChunk {
  key: string;
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
}

export interface InfiniteChunkStats {
  activeChunks: number;
  chunkX: number;
  chunkZ: number;
  distanceMeters: number;
}

export interface InfiniteChunkStreamer {
  root: THREE.Group;
  update: (playerX: number, playerZ: number) => InfiniteChunkStats;
  updateAtmosphere: (elapsed: number, sunDir: THREE.Vector3, sunColor: THREE.Color) => void;
  dispose: () => void;
}

/**
 * Infinite procedural terrain chunk streamer ("Chalte rhao, duniya khatam nahi hogi!").
 * Streams 80m × 80m displaced alpine terrain chunks endlessly around the player outside
 * the central Mega City plateau and hero Alpine Lake footprint, populating each chunk
 * deterministically with alpha-cut 25-ring spruce trees, grass tufts, and boulders.
 * Chunks leaving streamRadius are disposed cleanly so memory stays flat infinitely.
 */
export function createInfiniteChunkStreamer(opts: {
  sharedGroundMat: THREE.MeshStandardMaterial;
  isSoftwareGl: boolean;
}): InfiniteChunkStreamer {
  const { sharedGroundMat, isSoftwareGl } = opts;
  const root = new THREE.Group();
  root.name = 'infinite_alpine_chunks';

  // Shared vegetation/stone assets across ALL streamed chunks for minimal GPU memory
  const spruceTex = createSpruceBranchTexture();
  const { trunkGeo, foliageGeo } = buildSpruceTreeGeometries();
  const grassGeo = buildGrassTuftVariants()[0];
  const stoneGeo = buildAlpineStoneGeometry();

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1e,
    roughness: 0.94,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    map: spruceTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.76,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  const base = import.meta.env.BASE_URL;
  const rockLoader = new THREE.TextureLoader();
  const rockDiff = rockLoader.load(`${base}assets/textures/mossy_rock/diff.jpg`);
  rockDiff.colorSpace = THREE.SRGBColorSpace;
  rockDiff.wrapS = rockDiff.wrapT = THREE.RepeatWrapping;
  const rockNor = rockLoader.load(`${base}assets/textures/mossy_rock/nor.jpg`);
  rockNor.wrapS = rockNor.wrapT = THREE.RepeatWrapping;
  const rockRough = rockLoader.load(`${base}assets/textures/mossy_rock/rough.jpg`);
  rockRough.wrapS = rockRough.wrapT = THREE.RepeatWrapping;
  const stoneMat = new THREE.MeshStandardMaterial({
    map: rockDiff,
    normalMap: rockNor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: rockRough,
    roughness: 0.9,
    color: 0xd0d4d8,
  });

  const sssHandles: FoliageSSSHandle[] = [
    applyFoliageSSS(foliageMat, { cacheKey: 'inf_spruce', strength: 0.65, windAmp: 0.05, tintHex: 0xc2e655 }),
    applyFoliageSSS(grassMat, { cacheKey: 'inf_grass', strength: 0.8, windAmp: 0.12, tintHex: 0xd8f254 }),
  ];

  const loaded = new Map<string, StreamedChunk>();
  let lastCenterKey = '';
  const dummy = new THREE.Object3D();

  const overlapsHeroAlpine = (cx: number, cz: number): boolean => {
    const size = ALPINE_CONFIG.chunkSize;
    const minX = cx * size;
    const maxX = minX + size;
    const minZ = cz * size;
    const maxZ = minZ + size;
    // Hero alpine terrain covers x in [-265, 265], z in [-670, -145]
    return maxX > -255 && minX < 255 && maxZ > -660 && minZ < -150;
  };

  const buildChunk = (cx: number, cz: number, key: string): StreamedChunk => {
    const size = ALPINE_CONFIG.chunkSize;
    const startX = cx * size;
    const startZ = cz * size;
    const group = new THREE.Group();
    group.name = key;
    const disposables: Array<{ dispose: () => void }> = [];

    const segs = isSoftwareGl ? 16 : 36;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI * 0.5);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const wx = startX + size * 0.5 + pos.getX(i);
      const wz = startZ + size * 0.5 + pos.getZ(i);
      pos.setXYZ(i, wx, sampleAlpineHeight(wx, wz).height, wz);
    }
    geo.computeVertexNormals();
    disposables.push(geo);

    const mesh = new THREE.Mesh(geo, sharedGroundMat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);

    const rng = createSeededRng(((cx * 73856093) ^ (cz * 19349663)) >>> 0);

    // Deterministic instanced spruce trees per chunk
    const treeTarget = isSoftwareGl ? 8 : 16;
    const treeMats: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
    for (let i = 0; i < treeTarget * 2 && treeMats.length < treeTarget; i++) {
      const wx = startX + rng() * size;
      const wz = startZ + rng() * size;
      const { height } = sampleAlpineHeight(wx, wz);
      if (height < 0.8 || height > 30) continue;
      if (sampleAlpineNormal(wx, wz).y < 0.7) continue;
      dummy.position.set(wx, height - 0.25, wz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const s = 0.8 + rng() * 0.75;
      dummy.scale.set(s, s * (0.95 + rng() * 0.25), s);
      dummy.updateMatrix();
      treeMats.push({
        m: dummy.matrix.clone(),
        c: new THREE.Color().setRGB(0.75 + rng() * 0.25, 0.88 + rng() * 0.18, 0.72 + rng() * 0.2),
      });
    }
    if (treeMats.length > 0) {
      const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeMats.length);
      const fInst = new THREE.InstancedMesh(foliageGeo, foliageMat, treeMats.length);
      for (let i = 0; i < treeMats.length; i++) {
        tInst.setMatrixAt(i, treeMats[i].m);
        fInst.setMatrixAt(i, treeMats[i].m);
        fInst.setColorAt(i, treeMats[i].c);
      }
      tInst.instanceMatrix.needsUpdate = true;
      fInst.instanceMatrix.needsUpdate = true;
      if (fInst.instanceColor) fInst.instanceColor.needsUpdate = true;
      group.add(tInst, fInst);
    }

    // Deterministic instanced grass tufts per chunk (dense continuous meadow!)
    const grassTarget = isSoftwareGl ? 90 : 420;
    const gInst = new THREE.InstancedMesh(grassGeo, grassMat, grassTarget);
    let gPlaced = 0;
    for (let i = 0; i < grassTarget * 2 && gPlaced < grassTarget; i++) {
      const wx = startX + rng() * size;
      const wz = startZ + rng() * size;
      const { height } = sampleAlpineHeight(wx, wz);
      if (height < 0.2 || height > 22) continue;
      if (sampleAlpineNormal(wx, wz).y < 0.72) continue;
      dummy.position.set(wx, height - 0.02, wz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const gs = 0.64 + rng() * 0.54;
      dummy.scale.set(gs, gs * (0.74 + rng() * 0.42), gs);
      dummy.updateMatrix();
      gInst.setMatrixAt(gPlaced, dummy.matrix);
      const t = rng();
      gInst.setColorAt(gPlaced, new THREE.Color().setRGB(0.24 + t * 0.22, 0.4 + t * 0.24, 0.12 + t * 0.08));
      gPlaced++;
    }
    if (gPlaced > 0) {
      gInst.count = gPlaced;
      gInst.instanceMatrix.needsUpdate = true;
      if (gInst.instanceColor) gInst.instanceColor.needsUpdate = true;
      group.add(gInst);
    } else {
      gInst.dispose();
    }

    // Deterministic instanced stones per chunk
    const stoneTarget = isSoftwareGl ? 6 : 16;
    const sInst = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneTarget);
    let sPlaced = 0;
    for (let i = 0; i < stoneTarget * 2 && sPlaced < stoneTarget; i++) {
      const wx = startX + rng() * size;
      const wz = startZ + rng() * size;
      const { height } = sampleAlpineHeight(wx, wz);
      if (height < 0.1 || height > 32) continue;
      dummy.position.set(wx, height - 0.15, wz);
      dummy.rotation.set(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4);
      const ss = 0.6 + rng() * 1.9;
      dummy.scale.set(ss, ss * 0.72, ss);
      dummy.updateMatrix();
      sInst.setMatrixAt(sPlaced, dummy.matrix);
      sPlaced++;
    }
    if (sPlaced > 0) {
      sInst.count = sPlaced;
      sInst.instanceMatrix.needsUpdate = true;
      group.add(sInst);
    } else {
      sInst.dispose();
    }

    return { key, group, disposables };
  };

  const disposeChunk = (chunk: StreamedChunk) => {
    root.remove(chunk.group);
    for (const d of chunk.disposables) d.dispose();
  };

  const update = (playerX: number, playerZ: number): InfiniteChunkStats => {
    const { cx, cz } = worldToAlpineChunk(playerX, playerZ);
    const centerKey = `${cx}_${cz}`;
    const distanceMeters = Math.round(Math.hypot(playerX, playerZ));

    if (centerKey !== lastCenterKey) {
      lastCenterKey = centerKey;
      const wanted = getInfiniteChunkCoords(
        playerX,
        playerZ,
        isSoftwareGl ? 2 : ALPINE_CONFIG.streamRadius,
      );
      const keep = new Set<string>();
      for (const cell of wanted) {
        if (isChunkInsideCityCore(cell.cx, cell.cz) || overlapsHeroAlpine(cell.cx, cell.cz)) {
          continue;
        }
        keep.add(cell.key);
        if (!loaded.has(cell.key)) {
          const ch = buildChunk(cell.cx, cell.cz, cell.key);
          loaded.set(cell.key, ch);
          root.add(ch.group);
        }
      }
      for (const [k, ch] of loaded.entries()) {
        if (!keep.has(k)) {
          disposeChunk(ch);
          loaded.delete(k);
        }
      }
    }

    return {
      activeChunks: loaded.size,
      chunkX: cx,
      chunkZ: cz,
      distanceMeters,
    };
  };

  const updateAtmosphere = (elapsed: number, sunDir: THREE.Vector3, sunColor: THREE.Color) => {
    for (const h of sssHandles) h.update(sunDir, sunColor, elapsed);
  };

  const dispose = () => {
    for (const ch of loaded.values()) disposeChunk(ch);
    loaded.clear();
    spruceTex.dispose();
    trunkGeo.dispose();
    foliageGeo.dispose();
    grassGeo.dispose();
    stoneGeo.dispose();
    trunkMat.dispose();
    foliageMat.dispose();
    grassMat.dispose();
    rockDiff.dispose();
    rockNor.dispose();
    rockRough.dispose();
    stoneMat.dispose();
  };

  return { root, update, updateAtmosphere, dispose };
}
