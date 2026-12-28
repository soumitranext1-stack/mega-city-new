import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type CityMaterials } from '../materials';
import { buildHeadlightBeams } from './volumetricLight';

/** Original, unbranded road cars built from extruded side profiles. +Z is the front. */
export type VehicleType = 'sedan' | 'suv' | 'van';
type Pt = [number, number]; // [z as a fraction of length, height in metres]

const SPECS = {
  sedan: {
    length: 4.4, width: 1.82, wheelR: 0.36,
    body: [[0.5, 0.45], [0.49, 0.66], [0.42, 0.77], [0.2, 0.9], [-0.33, 0.95], [-0.48, 0.91], [-0.5, 0.66]] as Pt[],
    glass: [[0.21, 0.86], [0.05, 1.36], [-0.17, 1.42], [-0.36, 0.9]] as Pt[],
    roof: [[0.07, 1.33], [0.04, 1.41], [-0.16, 1.47], [-0.22, 1.37]] as Pt[],
    pillar: [-0.06, 0.92, 1.4],
  },
  suv: {
    length: 4.6, width: 1.92, wheelR: 0.39,
    body: [[0.5, 0.5], [0.49, 0.84], [0.42, 0.95], [0.22, 1.05], [-0.48, 1.08], [-0.5, 0.75]] as Pt[],
    glass: [[0.22, 1.01], [0.09, 1.66], [-0.42, 1.7], [-0.48, 1.04]] as Pt[],
    roof: [[0.1, 1.63], [0.07, 1.72], [-0.41, 1.77], [-0.44, 1.67]] as Pt[],
    pillar: [-0.1, 1.05, 1.72],
  },
  van: {
    length: 4.95, width: 1.98, wheelR: 0.38,
    body: [[0.5, 0.5], [0.49, 0.92], [0.43, 1.1], [-0.49, 1.1], [-0.5, 0.6]] as Pt[],
    glass: [[0.43, 1.06], [0.31, 1.86], [0.03, 1.9], [0.03, 1.08]] as Pt[],
    roof: [[0.32, 1.83], [0.29, 1.98], [0.03, 2.12], [-0.48, 2.12], [-0.49, 1.06], [0.02, 1.06], [0.03, 1.87]] as Pt[],
    pillar: [0.04, 1.08, 1.9],
  },
};

const BEVEL = 0.07;

function extrude(shape: THREE.Shape, width: number): THREE.BufferGeometry {
  const depth = width - BEVEL * 2;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 2, curveSegments: 8,
  });
  geo.rotateY(-Math.PI / 2); // shape x becomes world +z
  geo.translate(depth / 2, 0, 0);
  return geo;
}

function polygon(points: Pt[], length: number): THREE.Shape {
  const k = length - BEVEL * 2;
  return new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z * k, y)));
}

/** Lower body with real wheel arches cut into the sill. */
function bodyShape(points: Pt[], length: number, wheelR: number): THREE.Shape {
  const k = length - BEVEL * 2;
  const sill = 0.3;
  const arch = wheelR + 0.09;
  const a = Math.asin((sill - wheelR) / arch);
  const s = new THREE.Shape();
  s.moveTo(-0.5 * k, sill);
  for (const z of [-length * 0.32, length * 0.32]) {
    s.lineTo(z - Math.cos(a) * arch, sill);
    s.absarc(z, wheelR, arch, Math.PI - a, a, true);
  }
  s.lineTo(0.5 * k, sill);
  for (const [z, y] of points) s.lineTo(z * k, y);
  s.closePath();
  return s;
}

interface CarParts {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  top: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  tire: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  shadow: THREE.BufferGeometry;
}

const partsCache = new Map<VehicleType, CarParts>();
const paintCache = new Map<number, THREE.MeshStandardMaterial>();
let glassMat: THREE.MeshStandardMaterial | null = null;

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function getParts(type: VehicleType): CarParts {
  const cached = partsCache.get(type);
  if (cached) return cached;
  const { length, width, wheelR, body, glass, roof, pillar } = SPECS[type];
  const half = length / 2;

  const [pz, y0, y1] = pillar;
  const pillarGeo = box(width - 0.14, y1 - y0, 0.09, 0, (y0 + y1) / 2, pz * length).toNonIndexed();
  const top = mergeGeometries([extrude(polygon(roof, length), width - 0.16), pillarGeo])!;

  const trim: THREE.BufferGeometry[] = [
    box(width - 0.06, 0.2, 0.12, 0, 0.4, half - 0.03),
    box(width - 0.06, 0.2, 0.12, 0, 0.4, -half + 0.03),
    box(width * 0.38, 0.14, 0.04, 0, 0.6, half), // grille
  ];
  const head: THREE.BufferGeometry[] = [];
  const tail: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    trim.push(box(0.2, 0.11, 0.13, sx * (width / 2 + 0.07), glass[0][1] + 0.06, glass[0][0] * length - 0.1));
    head.push(box(0.36, 0.09, 0.05, sx * width * 0.31, 0.66, half - 0.01));
    tail.push(box(0.4, 0.09, 0.05, sx * width * 0.3, 0.76, -half + 0.01));
  }

  const tire = new THREE.CylinderGeometry(wheelR, wheelR, 0.26, 18).rotateZ(Math.PI / 2);
  // Rim: disc, hub and five spokes, merged into one draw call
  const rimBits: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, 0.265, 16).rotateZ(Math.PI / 2),
  ];
  for (const side of [-1, 1]) {
    rimBits.push(
      new THREE.CylinderGeometry(wheelR * 0.15, wheelR * 0.15, 0.03, 10)
        .rotateZ(Math.PI / 2)
        .translate(side * 0.15, 0, 0),
    );
    for (let i = 0; i < 5; i++) {
      rimBits.push(box(0.025, wheelR * 0.56, 0.055, side * 0.14, wheelR * 0.3, 0).rotateX((i * Math.PI * 2) / 5));
    }
  }

  const parts: CarParts = {
    body: extrude(bodyShape(body, length, wheelR), width),
    glass: extrude(polygon(glass, length), width - 0.2),
    top,
    trim: mergeGeometries(trim)!,
    head: mergeGeometries(head)!,
    tail: mergeGeometries(tail)!,
    tire,
    rim: mergeGeometries(rimBits)!,
    shadow: new THREE.PlaneGeometry(width + 0.9, length + 0.8).rotateX(-Math.PI / 2).translate(0, 0.02, 0),
  };
  partsCache.set(type, parts);
  return parts;
}

export function buildVehicle(
  mats: CityMaterials,
  type: VehicleType,
  paintHex: number,
  beamMat?: THREE.ShaderMaterial,
): { group: THREE.Group; wheels: THREE.Mesh[]; halfW: number; halfL: number } {
  const { length, width, wheelR } = SPECS[type];
  const p = getParts(type);

  let paint = paintCache.get(paintHex);
  if (!paint) {
    paint = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.2, metalness: 0.6, envMapIntensity: 1.3 });
    paintCache.set(paintHex, paint);
  }
  glassMat ??= new THREE.MeshStandardMaterial({ color: 0x14222e, roughness: 0.05, metalness: 0.9, envMapIntensity: 1.5 });

  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = false) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    group.add(mesh);
  };
  add(p.shadow, mats.contactShadow);
  add(p.body, paint, true);
  add(p.glass, glassMat, true);
  add(p.top, paint);
  add(p.trim, mats.plasticSlate);
  add(p.head, mats.headlightGlow);
  add(p.tail, mats.taillightGlow);

  if (beamMat) group.add(buildHeadlightBeams(beamMat, width * 0.31, 0.72, length / 2 + 0.07, 11.5));

  const wheels: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wheel = new THREE.Mesh(p.tire, mats.tireRubber);
      wheel.position.set(sx * (width / 2 - 0.1), wheelR, sz * length * 0.32);
      wheel.add(new THREE.Mesh(p.rim, mats.stainlessSteel));
      group.add(wheel);
      wheels.push(wheel);
    }
  }

  return { group, wheels, halfW: width / 2 + 0.08, halfL: length / 2 + 0.12 };
}
