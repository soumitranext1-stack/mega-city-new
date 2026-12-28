import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = import.meta.env.BASE_URL;

export interface CabinInteriorHandle {
  /** Exact interior position & yaw in world space for stepping directly inside the cabin */
  interiorSpawn: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    camYaw: number;
    camPitch: number;
  };
  ensureLoaded: () => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

/** Generates a warm woven alpine cabin rug CanvasTexture with geometric stripes. */
function createCabinRugTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#5c241d';
  ctx.fillRect(0, 0, W, H);

  // Outer cream/ochre borders
  ctx.strokeStyle = '#d9bfa0';
  ctx.lineWidth = 14;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.strokeStyle = '#253540';
  ctx.lineWidth = 8;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  // Central diamond alpine motif
  ctx.fillStyle = '#c88c42';
  for (let i = 0; i < 3; i++) {
    const cx = W * 0.25 + i * W * 0.25;
    const cy = H * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 58);
    ctx.lineTo(cx + 46, cy);
    ctx.lineTo(cx, cy + 58);
    ctx.lineTo(cx - 46, cy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#253540';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30);
    ctx.lineTo(cx + 24, cy);
    ctx.lineTo(cx, cy + 30);
    ctx.lineTo(cx - 24, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c88c42';
  }

  // Subtle woven fiber texture lines
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generates a cozy framed mountain landscape painting CanvasTexture for above the fireplace. */
function createPaintingTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 176;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.65);
  sky.addColorStop(0, '#2c5385');
  sky.addColorStop(0.65, '#f29f6d');
  sky.addColorStop(1, '#ffd49c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H * 0.65);

  // Far mountain peaks
  ctx.fillStyle = '#4a5c7a';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.65);
  ctx.lineTo(48, 52);
  ctx.lineTo(96, 86);
  ctx.lineTo(154, 38);
  ctx.lineTo(210, 82);
  ctx.lineTo(256, 56);
  ctx.lineTo(256, H * 0.65);
  ctx.closePath();
  ctx.fill();

  // Lake reflection
  const water = ctx.createLinearGradient(0, H * 0.65, 0, H);
  water.addColorStop(0, '#72829e');
  water.addColorStop(1, '#1e2c3d');
  ctx.fillStyle = water;
  ctx.fillRect(0, H * 0.65, W, H * 0.35);

  ctx.fillStyle = 'rgba(255,212,156,0.5)';
  ctx.fillRect(92, H * 0.68, 72, 4);
  ctx.fillRect(104, H * 0.75, 48, 3);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Auto-scales & grounds a loaded GLTF object so its bottom rests cleanly at targetY. */
function groundObject(obj: THREE.Object3D, targetHeight: number, targetY = 0): void {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.y, 0.001);
  const scale = targetHeight / maxDim;
  obj.scale.multiplyScalar(scale);
  obj.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(obj);
  obj.position.y += targetY - box2.min.y;
}

/**
 * Populates the hollow walk-in lakeside timber cabin with:
 * - Real PBR wood plank floor (`brown_planks_04`), exposed ceiling beams & woven alpine rug
 * - Stone fireplace & hearth (`brick_wall_001`) with animated glowing embers & warm PointLight
 * - Cozy wooden bed with plaid quilt & pillows + framed alpine painting above mantel
 * - All 6 downloaded CC0 Poly Haven 1K GLTF cabin interior models:
 *   WoodenTable_02, WoodenChair_01 (×2), ArmChair_01, Shelf_01,
 *   book_encyclopedia_set_01, wooden_lantern_01 (glowing warm HDR orange!)
 */
export function buildCabinInterior(opts: {
  cabinRoot: THREE.Group;
  floorY: number;
  disposables: Array<{ dispose: () => void }>;
  isSoftwareGl: boolean;
}): CabinInteriorHandle {
  const { cabinRoot, floorY, disposables, isSoftwareGl } = opts;
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  let disposed = false;
  const texLoader = new THREE.TextureLoader();

  // Real downloaded PBR wood plank floor textures
  const plankDiff = track(texLoader.load(`${BASE}assets/textures/brown_planks_04/diff.jpg`));
  plankDiff.colorSpace = THREE.SRGBColorSpace;
  plankDiff.wrapS = plankDiff.wrapT = THREE.RepeatWrapping;
  plankDiff.repeat.set(3, 2.5);

  const plankRough = track(texLoader.load(`${BASE}assets/textures/brown_planks_04/rough.jpg`));
  plankRough.wrapS = plankRough.wrapT = THREE.RepeatWrapping;
  plankRough.repeat.set(3, 2.5);

  const brickDiff = track(texLoader.load(`${BASE}assets/textures/brick_wall_001/diff.jpg`));
  brickDiff.colorSpace = THREE.SRGBColorSpace;
  brickDiff.wrapS = brickDiff.wrapT = THREE.RepeatWrapping;
  brickDiff.repeat.set(1.6, 2.0);

  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: plankDiff,
      roughnessMap: plankRough,
      roughness: 0.78,
      metalness: 0.04,
      color: 0xc29a72,
    }),
  );
  const innerWallMat = track(
    new THREE.MeshStandardMaterial({
      map: plankDiff,
      roughness: 0.88,
      color: 0x9c724c,
    }),
  );
  const beamMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.92 }),
  );
  const hearthStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: brickDiff,
      roughness: 0.92,
      color: 0x807e7c,
    }),
  );

  // Interior plank floor seated cleanly inside cabin footprint (8.0m × 6.2m)
  const floorMesh = new THREE.Mesh(track(new THREE.BoxGeometry(7.9, 0.14, 6.1)), floorMat);
  floorMesh.position.set(0, floorY, 0);
  floorMesh.receiveShadow = true;
  cabinRoot.add(floorMesh);

  // Interior warm ceiling plank deck + exposed timber rafters
  const ceiling = new THREE.Mesh(track(new THREE.BoxGeometry(7.9, 0.14, 6.1)), innerWallMat);
  ceiling.position.set(0, floorY + 3.55, 0);
  cabinRoot.add(ceiling);
  const beamGeo = track(new THREE.BoxGeometry(0.24, 0.24, 6.0));
  for (const bx of [-2.8, -0.95, 0.95, 2.8]) {
    const b = new THREE.Mesh(beamGeo, beamMat);
    b.position.set(bx, floorY + 3.36, 0);
    cabinRoot.add(b);
  }

  // Interior textured wood-plank back wall liner & right wall liner for authentic cabin grain
  const backLiner = new THREE.Mesh(track(new THREE.PlaneGeometry(7.8, 3.6)), innerWallMat);
  backLiner.position.set(0, floorY + 1.82, -2.96);
  backLiner.receiveShadow = true;
  cabinRoot.add(backLiner);
  const rightLiner = new THREE.Mesh(track(new THREE.PlaneGeometry(6.0, 3.6)), innerWallMat);
  rightLiner.rotation.y = -Math.PI * 0.5;
  rightLiner.position.set(3.86, floorY + 1.82, 0);
  rightLiner.receiveShadow = true;
  cabinRoot.add(rightLiner);

  // Woven alpine rug centered in the main living area
  const rugTex = track(createCabinRugTexture());
  const rugMat = track(
    new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.96, metalness: 0.0 }),
  );
  const rug = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.03, 2.7)), rugMat);
  rug.position.set(-0.2, floorY + 0.085, 0.15);
  rug.receiveShadow = true;
  cabinRoot.add(rug);

  // --- Stone Fireplace & Hearth (Right interior wall: x = +3.45) ---
  const fireplace = new THREE.Group();
  fireplace.position.set(3.42, floorY + 0.07, -0.15);
  fireplace.rotation.y = -Math.PI * 0.5;
  cabinRoot.add(fireplace);

  const hearth = new THREE.Mesh(track(new THREE.BoxGeometry(2.3, 0.24, 1.15)), hearthStoneMat);
  hearth.position.set(0, 0.12, 0.25);
  hearth.receiveShadow = true;
  fireplace.add(hearth);

  // Left, right & upper chimney stone piers leaving real firebox cavity
  const pierGeo = track(new THREE.BoxGeometry(0.56, 1.45, 0.85));
  const pierL = new THREE.Mesh(pierGeo, hearthStoneMat);
  pierL.position.set(-0.78, 0.9, 0);
  const pierR = new THREE.Mesh(pierGeo, hearthStoneMat);
  pierR.position.set(0.78, 0.9, 0);
  const upperChim = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 2.05, 0.85)), hearthStoneMat);
  upperChim.position.set(0, 2.58, 0);
  const mantel = new THREE.Mesh(track(new THREE.BoxGeometry(2.45, 0.16, 0.98)), beamMat);
  mantel.position.set(0, 1.62, 0.08);
  fireplace.add(pierL, pierR, upperChim, mantel);

  // Dark soot backplate inside firebox
  const fireboxBack = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.15, 1.15, 0.18)),
    track(new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 1.0 })),
  );
  fireboxBack.position.set(0, 0.72, -0.28);
  fireplace.add(fireboxBack);

  // Stacked firewood logs & glowing HDR orange embers + crackling flame cones
  const logGeo = track(new THREE.CylinderGeometry(0.11, 0.12, 0.92, 7));
  logGeo.rotateZ(Math.PI * 0.5);
  const log1 = new THREE.Mesh(logGeo, beamMat);
  log1.position.set(0, 0.34, 0.02);
  log1.rotation.y = 0.22;
  const log2 = new THREE.Mesh(logGeo, beamMat);
  log2.position.set(0, 0.36, -0.05);
  log2.rotation.y = -0.3;
  fireplace.add(log1, log2);

  const emberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff9a36,
      emissive: 0xff5a12,
      emissiveIntensity: 3.8,
      roughness: 0.4,
      toneMapped: false,
    }),
  );
  const flameOuter = new THREE.Mesh(track(new THREE.ConeGeometry(0.28, 0.72, 7)), emberMat);
  flameOuter.position.set(0, 0.68, -0.02);
  const flameInner = new THREE.Mesh(
    track(new THREE.ConeGeometry(0.15, 0.48, 6)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xffe484,
        emissive: 0xffae34,
        emissiveIntensity: 4.4,
        roughness: 0.2,
        toneMapped: false,
      }),
    ),
  );
  flameInner.position.set(0.03, 0.62, 0.04);
  fireplace.add(flameOuter, flameInner);

  const fireLight = new THREE.PointLight(0xff842a, 18, 13, 1.5);
  fireLight.position.set(0, 0.95, 0.75);
  fireplace.add(fireLight);

  // Framed alpine painting hanging neatly above the stone fireplace mantel
  const paintingTex = track(createPaintingTexture());
  const paintFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.48, 1.04, 0.08)), beamMat);
  paintFrame.position.set(0, 2.52, 0.46);
  const paintCanvas = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.3, 0.86)),
    track(new THREE.MeshStandardMaterial({ map: paintingTex, roughness: 0.65 })),
  );
  paintCanvas.position.set(0, 2.52, 0.51);
  fireplace.add(paintFrame, paintCanvas);

  // --- Cozy Timber Bed (Back-left corner: x = -2.65, z = -1.75) ---
  const bed = new THREE.Group();
  bed.position.set(-2.65, floorY + 0.07, -1.65);
  cabinRoot.add(bed);

  const bedFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.55, 0.36, 2.2)), beamMat);
  bedFrame.position.set(0, 0.26, 0);
  const headboard = new THREE.Mesh(track(new THREE.BoxGeometry(1.58, 1.05, 0.14)), beamMat);
  headboard.position.set(0, 0.58, -1.06);
  const mattress = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.42, 0.24, 2.02)),
    track(new THREE.MeshStandardMaterial({ color: 0xebe4d8, roughness: 0.9 })),
  );
  mattress.position.set(0, 0.52, 0);
  const blanket = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.46, 0.26, 1.38)),
    track(new THREE.MeshStandardMaterial({ color: 0x7c2d26, roughness: 0.95 })),
  );
  blanket.position.set(0, 0.55, 0.34);
  const pillow = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.95, 0.18, 0.46)),
    track(new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.92 })),
  );
  pillow.position.set(0, 0.68, -0.68);
  bed.add(bedFrame, headboard, mattress, blanket, pillow);

  // Warm ambient interior ceiling lantern light so cabin reads richly lit inside
  const ceilingLight = new THREE.PointLight(0xffbe7a, 8.5, 11, 1.6);
  ceilingLight.position.set(-0.3, floorY + 2.85, 0.2);
  cabinRoot.add(ceilingLight);

  // Warm glowing flame glow anchored right where the downloaded Poly Haven lantern lands on the table
  const tableLanternLight = new THREE.PointLight(0xff9c38, 2.6, 5.0, 1.8);
  tableLanternLight.position.set(-0.02, floorY + 1.05, 0.24);
  cabinRoot.add(tableLanternLight);

  // --- Load All 6 Real Downloaded CC0 Poly Haven Cabin Interior GLTF Models ---
  const gltfLoader = new GLTFLoader();
  const baseFloor = floorY + 0.07;

  const loadModel = (
    url: string,
    optsCfg: {
      height: number;
      x: number;
      y?: number;
      z: number;
      ry?: number;
      onLoaded?: (obj: THREE.Object3D) => void;
    },
  ) => {
    gltfLoader.load(
      url,
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        root.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = !isSoftwareGl;
            child.receiveShadow = true;
          }
        });
        root.rotation.y = optsCfg.ry ?? 0;
        root.position.set(optsCfg.x, 0, optsCfg.z);
        groundObject(root, optsCfg.height, optsCfg.y ?? baseFloor);
        optsCfg.onLoaded?.(root);
        cabinRoot.add(root);
      },
      undefined,
      () => {
        // Ignore gracefully if asset fails to fetch
      },
    );
  };

  // Lazy-load all 9 real CC0 Poly Haven cabin interior GLTF models when player visits Alpine Valley/cabin
  let modelsStarted = false;
  const ensureLoaded = () => {
    if (modelsStarted || disposed) return;
    modelsStarted = true;

    loadModel(`${BASE}assets/cabin/WoodenTable_02/WoodenTable_02_1k.gltf`, {
      height: 0.78,
      x: -0.22,
      z: 0.18,
      ry: 0,
    });
    loadModel(`${BASE}assets/cabin/WoodenChair_01/WoodenChair_01_1k.gltf`, {
      height: 0.92,
      x: -0.95,
      z: 0.16,
      ry: Math.PI * 0.48,
    });
    loadModel(`${BASE}assets/cabin/WoodenChair_01/WoodenChair_01_1k.gltf`, {
      height: 0.92,
      x: 0.55,
      z: -0.35,
      ry: -Math.PI * 0.65,
    });
    loadModel(`${BASE}assets/cabin/ArmChair_01/ArmChair_01_1k.gltf`, {
      height: 0.94,
      x: 1.85,
      z: -1.35,
      ry: Math.PI * 0.34,
    });
    loadModel(`${BASE}assets/cabin/Shelf_01/Shelf_01_1k.gltf`, {
      height: 1.95,
      x: 0.45,
      z: -2.62,
      ry: 0,
    });
    loadModel(`${BASE}assets/cabin/book_encyclopedia_set_01/book_encyclopedia_set_01_1k.gltf`, {
      height: 0.24,
      x: -0.52,
      y: baseFloor + 0.77,
      z: 0.08,
      ry: 0.28,
    });
    loadModel(`${BASE}assets/cabin/wooden_lantern_01/wooden_lantern_01_1k.gltf`, {
      height: 0.38,
      x: -0.02,
      y: baseFloor + 0.77,
      z: 0.24,
      ry: -0.35,
      onLoaded: (obj) => {
        const core = new THREE.Mesh(
          track(new THREE.SphereGeometry(0.055, 10, 8)),
          track(
            new THREE.MeshStandardMaterial({
              color: 0xffd27a,
              emissive: 0xff8a24,
              emissiveIntensity: 4.5,
              toneMapped: false,
            }),
          ),
        );
        core.position.set(0, 0.16, 0);
        obj.add(core);
      },
    });
    loadModel(`${BASE}assets/cabin/vintage_wooden_drawer_01/vintage_wooden_drawer_01_1k.gltf`, {
      height: 0.86,
      x: -1.32,
      z: -2.62,
      ry: 0,
    });
    loadModel(`${BASE}assets/cabin/ceramic_vase_01/ceramic_vase_01_1k.gltf`, {
      height: 0.34,
      x: -1.32,
      y: baseFloor + 0.86,
      z: -2.62,
      ry: 0.35,
    });
    loadModel(`${BASE}assets/cabin/brass_candleholders/brass_candleholders_1k.gltf`, {
      height: 0.28,
      x: 3.32,
      y: baseFloor + 1.69,
      z: -0.35,
      ry: -Math.PI * 0.5,
      onLoaded: (obj) => {
        const tipMat = track(
          new THREE.MeshStandardMaterial({
            color: 0xffe49c,
            emissive: 0xff9a2e,
            emissiveIntensity: 4.0,
            toneMapped: false,
          }),
        );
        const tip = new THREE.Mesh(track(new THREE.ConeGeometry(0.018, 0.055, 6)), tipMat);
        tip.position.set(0, 0.27, 0);
        obj.add(tip);
      },
    });
  };

  // Compute exact world-space camera perch inside the cabin showing table, lantern, books, chairs, armchair, shelf, bed & crackling fireplace!
  cabinRoot.updateMatrixWorld(true);
  const localSpawn = new THREE.Vector3(-0.95, floorY + 0.08, 0.68);
  const worldSpawn = localSpawn.applyMatrix4(cabinRoot.matrixWorld);
  // Look diagonally across the room so fireplace & painting frame right, table/lantern center, shelf/bed back-left!
  const interiorYaw = -Math.PI * 0.68 - 0.40;

  return {
    interiorSpawn: {
      x: worldSpawn.x,
      y: worldSpawn.y,
      z: worldSpawn.z,
      yaw: interiorYaw,
      camYaw: interiorYaw,
      camPitch: 0.08,
    },
    ensureLoaded,
    update: (elapsed: number) => {
      const flicker =
        1.0 + Math.sin(elapsed * 11.4) * 0.12 + Math.sin(elapsed * 19.2) * 0.07;
      fireLight.intensity = 18 * flicker;
      flameOuter.scale.set(1.0 + Math.sin(elapsed * 14) * 0.08, flicker, 1.0);
      flameInner.scale.set(1.0, 0.92 + Math.cos(elapsed * 18) * 0.16, 1.0);
      tableLanternLight.intensity = 2.6 + Math.sin(elapsed * 7.8) * 0.3;
    },
    dispose: () => {
      disposed = true;
    },
  };
}
