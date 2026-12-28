import * as THREE from 'three';

export interface ImpostorAsset {
  texture: THREE.WebGLRenderTarget;
  material: THREE.MeshBasicMaterial;
  crossGeo: THREE.BufferGeometry;
  width: number;
  height: number;
  dispose: () => void;
}

/**
 * Builds a 4-triangle crossed vertical billboard geometry anchored flush at y = 0.
 * Used for distant 2D photo impostors so they read volumetrically from any yaw angle
 * with almost zero GPU vertex overhead.
 */
export function createCrossBillboardGeometry(
  width: number,
  height: number,
  centerY: number,
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const y0 = centerY - hh;
  const y1 = centerY + hh;

  // Two orthogonal quads rotated 45° / 135° so straight-on street views never show edge-on slivers
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const angles = [0, Math.PI * 0.5];

  for (let i = 0; i < angles.length; i++) {
    const c = Math.cos(angles[i]);
    const s = Math.sin(angles[i]);
    const base = pos.length / 3;
    pos.push(
      -hw * c, y0, -hw * s,
       hw * c, y0,  hw * s,
      -hw * c, y1, -hw * s,
       hw * c, y1,  hw * s,
    );
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Renders any real 3D Object3D offscreen onto a transparent 2D WebGLRenderTarget
 * and returns a crisp alpha-cutout 2D photo impostor (material + 4-tri cross quad).
 * Mirrors the proven foliage.ts billboard baking pipeline (NoToneMapping + tight frustum).
 */
export function bakeObjectImpostor(
  renderer: THREE.WebGLRenderer,
  source: THREE.Object3D,
  opts?: { size?: number; alphaTest?: number; viewElevation?: number; lightingBoost?: number },
): ImpostorAsset {
  const size = opts?.size ?? 256;
  const alphaTest = opts?.alphaTest ?? 0.28;
  const viewElevation = opts?.viewElevation ?? 0.14;
  const boost = opts?.lightingBoost ?? 1.0;

  const rt = new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const bakeScene = new THREE.Scene();
  const clone = source.clone(true);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.updateMatrixWorld(true);
  bakeScene.add(clone);

  // Calibrated outdoor morning lighting matching Mega City's sky/sun palette
  const hemi = new THREE.HemisphereLight(0xe4f1ff, 0x827d6a, 1.45 * boost);
  bakeScene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3de, 2.0 * boost);
  sun.position.set(10, 14, 12);
  bakeScene.add(sun);
  const fill = new THREE.DirectionalLight(0xc8dcf4, 0.85 * boost);
  fill.position.set(-8, 6, -8);
  bakeScene.add(fill);

  const box = new THREE.Box3().setFromObject(clone);
  if (box.isEmpty()) {
    box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  }
  const sizeVec = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(sizeVec);
  box.getCenter(center);

  // Center horizontally in bake frame so the billboard lines up cleanly around origin
  clone.position.x -= center.x;
  clone.position.z -= center.z;
  const minY = box.min.y;
  clone.position.y -= minY;
  clone.updateMatrixWorld(true);

  const maxHoriz = Math.max(sizeVec.x, sizeVec.z, 0.2);
  const height = Math.max(sizeVec.y, 0.2);
  const halfExtent = Math.max(height * 0.56, maxHoriz * 0.56);
  const centerY = height * 0.5;
  const dist = Math.max(12, halfExtent * 5.2);

  const cam = new THREE.OrthographicCamera(
    -halfExtent,
    halfExtent,
    halfExtent,
    -halfExtent,
    0.1,
    dist * 4,
  );
  cam.position.set(0, centerY + dist * viewElevation, dist);
  cam.lookAt(0, centerY, 0);

  const prevTarget = renderer.getRenderTarget();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();
  const prevAutoClear = renderer.autoClear;
  const prevToneMapping = renderer.toneMapping;

  renderer.autoClear = true;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, false);
  renderer.render(bakeScene, cam);

  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.autoClear = prevAutoClear;
  renderer.toneMapping = prevToneMapping;

  // WebGLRenderTarget stores linear-space color from bake; let the main pass tone-map & encode sRGB once
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map: rt.texture,
    alphaTest,
    side: THREE.DoubleSide,
  });

  const quadDim = halfExtent * 2;
  const crossGeo = createCrossBillboardGeometry(quadDim, quadDim, centerY);

  return {
    texture: rt,
    material,
    crossGeo,
    width: quadDim,
    height: quadDim,
    dispose: () => {
      crossGeo.dispose();
      material.dispose();
      rt.dispose();
    },
  };
}

/**
 * Wraps a detailed 3D object and its baked 2D photo impostor inside a THREE.LOD
 * so full 3D renders up close (< switchDist) and swaps to the crisp 4-triangle
 * 2D photo impostor at distance (>= switchDist).
 */
export function createNear3DFar2DLod(
  high3D: THREE.Object3D,
  impostor: ImpostorAsset,
  switchDist: number,
  opts?: { cullDist?: number },
): THREE.LOD {
  const lod = new THREE.LOD();
  lod.addLevel(high3D, 0);

  const farMesh = new THREE.Mesh(impostor.crossGeo, impostor.material);
  farMesh.castShadow = false;
  farMesh.receiveShadow = false;
  farMesh.userData.sharedImpostor = true;
  lod.addLevel(farMesh, switchDist);

  if (opts?.cullDist !== undefined) {
    const empty = new THREE.Object3D();
    lod.addLevel(empty, opts.cullDist);
  }
  return lod;
}
