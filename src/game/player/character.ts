import * as THREE from 'three';
import { type CityMaterials } from '../materials';

export interface HumanoidRig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  dispose: () => void;
}

export interface CharacterAppearance {
  skinHex: number;
  hairHex: number;
  shirtHex: number;
  pantsHex: number;
  shoeHex: number;
  apronHex?: number;
  scale?: number;
}

export const PLAYER_APPEARANCE: CharacterAppearance = {
  skinHex: 0xd9a682,
  hairHex: 0x221914,
  shirtHex: 0x1e5666, // Rich slate-teal artisan overshirt
  pantsHex: 0x272d36, // Deep charcoal work chinos
  shoeHex: 0x62422e, // Saddle leather craft boots/sneakers
  apronHex: 0x874e28, // Waxed saddle leather Master Craftsman apron
  scale: 1,
};

export const NPC_PRESETS: readonly CharacterAppearance[] = [
  { skinHex: 0xe3b896, hairHex: 0x422d1f, shirtHex: 0x354a63, pantsHex: 0x252a32, shoeHex: 0x1f2328, scale: 1.02 },
  { skinHex: 0x8e5d40, hairHex: 0x181513, shirtHex: 0xa85235, pantsHex: 0x2d333b, shoeHex: 0xd2cdc3, scale: 0.96 },
  { skinHex: 0xd19f7c, hairHex: 0x221b17, shirtHex: 0x42664b, pantsHex: 0x52493d, shoeHex: 0x3b2a1e, scale: 0.98 },
  { skinHex: 0xe7c3a8, hairHex: 0x825a38, shirtHex: 0xb8ae99, pantsHex: 0x283240, shoeHex: 0x4a382b, scale: 0.95 },
  { skinHex: 0x6f4832, hairHex: 0x141210, shirtHex: 0x24586a, pantsHex: 0x23272e, shoeHex: 0x2c2e33, scale: 1.04 },
];

/** Builds a smooth anatomical tapered segment using LatheGeometry (non-boxy silhouette). */
function latheLimb(
  radii: Array<[number, number]>,
  segments = 12,
  scaleX = 1,
  scaleZ = 1,
): THREE.LatheGeometry {
  const pts = radii.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, segments);
  if (scaleX !== 1 || scaleZ !== 1) geo.scale(scaleX, 1, scaleZ);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an articulated, realistic-proportioned humanoid character rig (1.78m tall, 7.5 heads)
 * using contoured LatheGeometry torso/limbs, sculpted head planes, layered clothing,
 * leather apron harness, hands, sneakers, and ankle joints for heel-toe gait roll.
 */
export function buildHumanoidCharacter(
  mats: CityMaterials,
  appearance: CharacterAppearance,
): HumanoidRig {
  const localMats: THREE.Material[] = [];
  const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial(params);
    localMats.push(m);
    return m;
  };

  const skinMat = makeMat({ color: appearance.skinHex, roughness: 0.58, metalness: 0.0 });
  const hairMat = makeMat({ color: appearance.hairHex, roughness: 0.74, metalness: 0.06 });
  const shirtMat = makeMat({ color: appearance.shirtHex, roughness: 0.86, metalness: 0.0 });
  const pantsMat = makeMat({ color: appearance.pantsHex, roughness: 0.89, metalness: 0.0 });
  const shoeMat = makeMat({ color: appearance.shoeHex, roughness: 0.44, metalness: 0.08 });
  const soleMat = makeMat({ color: 0xdfd9ce, roughness: 0.88, metalness: 0.0 });
  const eyeWhiteMat = makeMat({ color: 0xf4f4f2, roughness: 0.2, metalness: 0.0 });
  const irisMat = makeMat({ color: 0x241d17, roughness: 0.14, metalness: 0.12 });
  const lipMat = makeMat({ color: new THREE.Color(appearance.skinHex).multiplyScalar(0.82), roughness: 0.65 });
  const apronMat = appearance.apronHex
    ? makeMat({ color: appearance.apronHex, roughness: 0.48, metalness: 0.06 })
    : null;
  const apronTrimMat = appearance.apronHex
    ? makeMat({ color: 0x5c3318, roughness: 0.56, metalness: 0.06 })
    : null;

  const root = new THREE.Group();
  root.scale.setScalar(appearance.scale ?? 1);

  // Soft radial contact shadow flush on ground
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05), mats.contactShadow);
  contact.rotation.x = -Math.PI * 0.5;
  contact.position.y = 0.014;
  root.add(contact);

  // Hips / pelvis root (y = 0.94m)
  const hips = new THREE.Group();
  hips.position.set(0, 0.94, 0);
  root.add(hips);

  const pelvisGeo = latheLimb(
    [
      [0.08, -0.09],
      [0.165, -0.05],
      [0.162, 0.04],
      [0.145, 0.085],
    ],
    14,
    1.1,
    0.72,
  );
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  // Contoured leather belt + brushed-brass buckle + belt loops
  const beltGeo = latheLimb(
    [
      [0.151, 0.042],
      [0.154, 0.086],
    ],
    16,
    1.11,
    0.74,
  );
  const belt = new THREE.Mesh(beltGeo, apronTrimMat ?? mats.paintedSteelDark);
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.05, 0.024), mats.brass);
  buckle.position.set(0, 0.064, 0.118);
  hips.add(buckle);

  // Spine & sculpted waist/abdomen
  const spine = new THREE.Group();
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  const abdomenGeo = latheLimb(
    [
      [0.142, 0.0],
      [0.136, 0.1],
      [0.152, 0.22],
    ],
    14,
    1.08,
    0.72,
  );
  const abdomen = new THREE.Mesh(abdomenGeo, shirtMat);
  abdomen.castShadow = true;
  spine.add(abdomen);

  const chest = new THREE.Group();
  chest.position.set(0, 0.21, 0);
  spine.add(chest);

  // Broad athletic chest taper with rounded trapezius
  const chestGeo = latheLimb(
    [
      [0.15, 0.0],
      [0.18, 0.12],
      [0.19, 0.22],
      [0.155, 0.285],
      [0.075, 0.305],
    ],
    16,
    1.12,
    0.7,
  );
  const ribcage = new THREE.Mesh(chestGeo, shirtMat);
  ribcage.castShadow = true;
  chest.add(ribcage);

  // Back center seam + shirt yoke detail for third-person rear view
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 0.012), apronTrimMat ?? pantsMat);
  yoke.position.set(0, 0.22, -0.126);
  chest.add(yoke);

  // Button placket down chest front
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.28, 0.016), shirtMat);
  placket.position.set(0, 0.14, 0.125);
  chest.add(placket);
  for (let b = 0; b < 3; b++) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 8), mats.ceramicWhite);
    btn.rotation.x = Math.PI * 0.5;
    btn.position.set(0, 0.08 + b * 0.075, 0.134);
    chest.add(btn);
  }

  // Folded shirt collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.112, 0.058, 14), shirtMat);
  collar.position.set(0, 0.295, -0.005);
  chest.add(collar);

  // Rounded deltoid shoulder caps
  for (const sx of [-1, 1]) {
    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), shirtMat);
    delt.scale.set(0.95, 0.92, 0.92);
    delt.position.set(sx * 0.205, 0.23, 0);
    delt.castShadow = true;
    chest.add(delt);
  }

  // Master Craftsman waxed leather apron (front bib, skirt, brass rivets, calipers, X-back harness & pouch)
  if (apronMat && apronTrimMat) {
    const bib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.25, 0.022), apronMat);
    bib.position.set(0, 0.12, 0.126);
    chest.add(bib);

    const skirtGeo = latheLimb(
      [
        [0.185, -0.25],
        [0.172, -0.05],
        [0.16, 0.06],
      ],
      12,
      1.08,
      0.74,
    );
    // Keep front half only (partial arc) so rear chinos show cleanly
    const apronSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.166, 0.185, 0.32, 14, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
      makeMat({ color: appearance.apronHex!, roughness: 0.48, metalness: 0.06, side: THREE.DoubleSide }),
    );
    apronSkirt.scale.set(1.06, 1, 0.74);
    apronSkirt.position.set(0, -0.09, 0.015);
    skirtGeo.dispose();
    hips.add(apronSkirt);

    // Front tool pocket + rivets + brass caliper + carpenter pencil
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.115, 0.024), apronTrimMat);
    pocket.position.set(0, -0.04, 0.138);
    hips.add(pocket);
    for (const rx of [-0.072, 0.072]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), mats.brass);
      rivet.position.set(rx, 0.008, 0.152);
      hips.add(rivet);
    }
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.09, 0.012), mats.brass);
    caliper.position.set(0.04, 0.032, 0.142);
    hips.add(caliper);
    const pencil = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.088, 6), mats.paintedSteelAmber);
    pencil.position.set(-0.04, 0.03, 0.142);
    pencil.rotation.z = 0.12;
    hips.add(pencil);

    // Over-shoulder leather harness straps
    for (const sx of [-0.086, 0.086]) {
      const strapF = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.25, 0.018), apronTrimMat);
      strapF.position.set(sx, 0.155, 0.124);
      chest.add(strapF);
      const strapTop = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.022, 0.252), apronTrimMat);
      strapTop.position.set(sx, 0.28, 0);
      chest.add(strapTop);
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), mats.brass);
      rivet.position.set(sx, 0.23, 0.134);
      chest.add(rivet);
    }

    // Crisp X-back harness + brass center ring + waist knot + leather carpenter holster
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 8, 14), mats.brass);
    ring.position.set(0, 0.14, -0.128);
    chest.add(ring);

    const backStrapL = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.34, 0.016), apronTrimMat);
    backStrapL.position.set(0, 0.13, -0.124);
    backStrapL.rotation.z = 0.56;
    chest.add(backStrapL);
    const backStrapR = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.34, 0.016), apronTrimMat);
    backStrapR.position.set(0, 0.13, -0.124);
    backStrapR.rotation.z = -0.56;
    chest.add(backStrapR);

    const knot = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, 0.036), apronTrimMat);
    knot.position.set(0, 0.056, -0.122);
    hips.add(knot);
    for (const tx of [-0.024, 0.024]) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.014), apronMat);
      tie.position.set(tx, -0.015, -0.126);
      tie.rotation.z = tx < 0 ? 0.18 : -0.18;
      hips.add(tie);
    }
    // Side leather tool pouch + wooden mallet handle silhouette
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.12, 0.105), apronTrimMat);
    pouch.position.set(0.19, 0.01, -0.015);
    hips.add(pouch);
    const malletHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.18, 8), mats.wood);
    malletHandle.position.set(0.205, -0.06, -0.015);
    malletHandle.rotation.z = 0.12;
    hips.add(malletHandle);
  }

  // Neck & sculpted Head
  const neck = new THREE.Group();
  neck.position.set(0, 0.295, 0);
  chest.add(neck);

  const neckGeo = latheLimb(
    [
      [0.066, 0.0],
      [0.056, 0.055],
      [0.058, 0.1],
    ],
    12,
  );
  const neckCyl = new THREE.Mesh(neckGeo, skinMat);
  neck.add(neckCyl);

  const head = new THREE.Group();
  head.position.set(0, 0.095, 0.005);
  neck.add(head);

  // Smooth contoured skull + tapered chin/jawline
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), skinMat);
  cranium.scale.set(0.9, 1.06, 1.02);
  cranium.position.set(0, 0.118, 0);
  cranium.castShadow = true;
  head.add(cranium);

  const jawGeo = latheLimb(
    [
      [0.045, 0.005],
      [0.072, 0.03],
      [0.085, 0.075],
      [0.088, 0.105],
    ],
    12,
    0.84,
    1.02,
  );
  const jaw = new THREE.Mesh(jawGeo, skinMat);
  jaw.position.set(0, 0.01, 0.018);
  head.add(jaw);

  // Nose bridge & tip
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.046, 6), skinMat);
  nose.rotation.x = 0.32;
  nose.position.set(0, 0.096, 0.108);
  head.add(nose);

  // Mouth line
  const lips = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.009, 0.012), lipMat);
  lips.position.set(0, 0.056, 0.098);
  head.add(lips);

  // Ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), skinMat);
    ear.scale.set(0.55, 1.2, 0.8);
    ear.position.set(sx * 0.094, 0.108, -0.006);
    head.add(ear);
  }

  // Eyes (cornea + iris) & brows
  for (const sx of [-1, 1]) {
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), eyeWhiteMat);
    sclera.scale.set(1.1, 0.72, 0.6);
    sclera.position.set(sx * 0.034, 0.124, 0.09);
    head.add(sclera);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), irisMat);
    iris.position.set(sx * 0.034, 0.124, 0.098);
    head.add(iris);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.01, 0.016), hairMat);
    brow.position.set(sx * 0.034, 0.141, 0.095);
    brow.rotation.z = sx * -0.08;
    head.add(brow);
  }

  // Sculpted layered hair cap + nape taper + sideburns + swept fringe
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 12), hairMat);
  hairCap.scale.set(0.94, 0.9, 1.05);
  hairCap.position.set(0, 0.145, -0.014);
  hairCap.castShadow = true;
  head.add(hairCap);
  const nape = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.072, 0.075, 12), hairMat);
  nape.position.set(0, 0.085, -0.04);
  head.add(nape);
  const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 8), hairMat);
  fringe.scale.set(1.15, 0.42, 0.72);
  fringe.position.set(0.014, 0.194, 0.062);
  fringe.rotation.x = 0.25;
  head.add(fringe);

  // Contoured Arms Builder
  const upperArmGeo = latheLimb(
    [
      [0.044, -0.285],
      [0.052, -0.18],
      [0.058, -0.06],
      [0.054, 0.0],
    ],
    10,
  );
  const forearmGeo = latheLimb(
    [
      [0.032, -0.25],
      [0.04, -0.13],
      [0.045, -0.02],
      [0.042, 0.0],
    ],
    10,
  );

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.228, 0.23, 0);
    chest.add(shoulder);

    const upper = new THREE.Mesh(upperArmGeo, shirtMat);
    upper.castShadow = true;
    shoulder.add(upper);

    // Rolled sleeve cuff ring
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.011, 8, 12), shirtMat);
    cuff.rotation.x = Math.PI * 0.5;
    cuff.position.y = -0.265;
    shoulder.add(cuff);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.285, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.castShadow = true;
    elbow.add(forearm);

    // Brushed stainless-steel wristwatch on player left wrist
    if (side === -1 && appearance.apronHex) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.018, 12), mats.paintedSteelDark);
      band.position.y = -0.22;
      elbow.add(band);
      const caseBody = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 12), mats.stainlessSteel);
      caseBody.rotation.z = Math.PI * 0.5;
      caseBody.position.set(-0.034, -0.22, 0);
      elbow.add(caseBody);
    }

    // Articulated hand (palm + thumb + tapered fingers)
    const hand = new THREE.Group();
    hand.position.set(0, -0.265, 0);
    elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.072, 0.068), skinMat);
    palm.position.y = -0.02;
    hand.add(palm);
    const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.042, 6), skinMat);
    thumb.position.set(-side * 0.014, -0.01, 0.038);
    thumb.rotation.x = 0.45;
    hand.add(thumb);
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.056, 0.064), skinMat);
    fingers.position.set(0, -0.075, 0.004);
    hand.add(fingers);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Contoured Legs & Detailed Multi-Part Leather Sneakers with Ankle Joint
  const thighGeo = latheLimb(
    [
      [0.062, -0.44],
      [0.074, -0.24],
      [0.086, -0.06],
      [0.082, 0.0],
    ],
    12,
  );
  const shinGeo = latheLimb(
    [
      [0.044, -0.4],
      [0.056, -0.22],
      [0.064, -0.08],
      [0.058, 0.0],
    ],
    12,
  );

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.098, -0.045, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.castShadow = true;
    knee.add(shin);

    // Rolled chino ankle cuff
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.009, 8, 12), pantsMat);
    cuff.rotation.x = Math.PI * 0.5;
    cuff.position.y = -0.375;
    knee.add(cuff);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.415, 0.028);
    knee.add(ankle);

    // Detailed sneaker/boot (rubber sole, rounded leather upper, toe cap, heel counter, lace tongue)
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.032, 0.25), soleMat);
    sole.position.set(0, -0.024, 0.022);
    ankle.add(sole);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.068, 0.21), shoeMat);
    upper.position.set(0, 0.02, 0.008);
    upper.castShadow = true;
    ankle.add(upper);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), soleMat);
    toe.scale.set(1.0, 0.65, 1.15);
    toe.position.set(0, 0.008, 0.115);
    ankle.add(toe);
    const heelTab = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.055, 0.024), mats.ceramicWhite);
    heelTab.position.set(0, 0.032, -0.098);
    ankle.add(heelTab);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    dispose: () => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      for (const m of localMats) m.dispose();
    },
  };
}
