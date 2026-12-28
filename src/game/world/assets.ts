import * as THREE from 'three';
import { type CityMaterials } from '../materials';
import { applySnowPatchShader } from './snow';
import { createRoadSignTexture, createSignTexture } from '../textures';
import { createDistanceLod } from './assetPipeline';
import { buildHeadlightBeams } from './volumetricLight';

/** Helper to place a mesh with its bottom sitting flush at yBase. */
function boxPart(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  yBase: number,
  z: number,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, yBase + h * 0.5, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

/** Synthesizes a crisp rooftop helipad circle + H canvas texture. */
function createHelipadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#363b42';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#d9b53b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(88, 72, 20, 112);
  ctx.fillRect(148, 72, 20, 112);
  ctx.fillRect(88, 118, 80, 20);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 1. Stepped Glass Skyscraper (Downtown Financial District)
 * Double-height stone colonnade podium, recessed lobby glazing, protruding vertical
 * anodized mullion fins, floor cornice belts, sky-garden setback terrace, louvered
 * penthouse, optional helipad, and crown mast.
 */
export function buildSkyscraper(
  mats: CityMaterials,
  opts: {
    width: number;
    depth: number;
    height: number;
    warm?: boolean;
    bronze?: boolean;
    hasSpire?: boolean;
    hasHelipad?: boolean;
    signLabel?: string;
    maxAnisotropy?: number;
  },
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h, warm = false, bronze = false, hasSpire = false } = opts;
  const glassMat = bronze
    ? mats.glassTowerBronze
    : warm
      ? mats.glassTowerWarm
      : mats.glassTowerCool;
  const podiumMat = bronze ? mats.granite : warm ? mats.concreteWarm : mats.concrete;
  const trimMat = bronze || warm ? mats.brass : mats.stainlessSteel;
  const finMat = bronze ? mats.woodDark : mats.paintedSteelDark;

  // Ground-floor double-height stone colonnade podium (5.8m tall)
  const podiumH = 5.8;
  g.add(boxPart(w + 2.4, 0.45, d + 2.4, mats.granite, 0, 0, 0, false, true));
  // Recessed dark lobby core behind colonnade columns
  g.add(boxPart(w - 1.2, podiumH - 0.6, d - 1.2, mats.paintedSteelDark, 0, 0.45, 0, false, true));
  // Perimeter lobby glass panels
  const lobbyGlassFront = new THREE.Mesh(new THREE.PlaneGeometry(w - 1.8, podiumH - 1.0), mats.storeGlass);
  lobbyGlassFront.position.set(0, podiumH * 0.5, d * 0.5 - 0.56);
  g.add(lobbyGlassFront);

  // Stone colonnade pillars wrapping podium perimeter
  const colCountX = Math.max(4, Math.round(w / 4.2));
  for (let i = 0; i <= colCountX; i++) {
    const cx = -w * 0.5 - 0.55 + (i / colCountX) * (w + 1.1);
    for (const sz of [-1, 1]) {
      g.add(boxPart(0.72, podiumH - 0.45, 0.72, podiumMat, cx, 0.45, sz * (d * 0.5 + 0.55)));
    }
  }
  const colCountZ = Math.max(3, Math.round(d / 4.2));
  for (let i = 1; i < colCountZ; i++) {
    const cz = -d * 0.5 - 0.55 + (i / colCountZ) * (d + 1.1);
    for (const sx of [-1, 1]) {
      g.add(boxPart(0.72, podiumH - 0.45, 0.72, podiumMat, sx * (w * 0.5 + 0.55), 0.45, cz));
    }
  }

  // Entrance cantilevered canopy + slender stainless tie columns
  const canopyW = Math.min(w * 0.62, 11.4);
  g.add(boxPart(canopyW, 0.36, 3.8, finMat, 0, 3.9, d * 0.5 + 2.5));
  g.add(boxPart(canopyW + 0.16, 0.12, 3.96, trimMat, 0, 4.22, d * 0.5 + 2.5, false, false));
  for (const sx of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.9, 10), trimMat);
    col.position.set(sx * Math.min(w * 0.24, 4.2), 1.95, d * 0.5 + 3.85);
    col.castShadow = true;
    g.add(col);
  }
  // Podium roof fascia & cornice lip
  g.add(boxPart(w + 2.6, 0.85, d + 2.6, podiumMat, 0, podiumH, 0));
  g.add(boxPart(w + 2.9, 0.28, d + 2.9, finMat, 0, podiumH + 0.85, 0, false, true));

  // Primary curtain-wall shaft
  const shaft1Base = podiumH + 1.13;
  const shaft1H = h * 0.6;
  g.add(boxPart(w, shaft1H, d, glassMat, 0, shaft1Base, 0));

  // Horizontal architectural floor-plate cornice bands for true skyscraper scale
  for (let by = 7.2; by < shaft1H - 0.8; by += 7.2) {
    g.add(boxPart(w + 0.48, 0.36, d + 0.48, finMat, 0, shaft1Base + by, 0, false, true));
  }

  // Protruding vertical mullion fins along front/back & side facades
  const finCountX = Math.max(3, Math.floor(w / 3.6));
  for (let i = 1; i < finCountX; i++) {
    const fx = -w * 0.5 + (i / finCountX) * w;
    for (const sz of [-1, 1]) {
      g.add(boxPart(0.24, shaft1H, 0.42, finMat, fx, shaft1Base, sz * (d * 0.5 + 0.12), false, true));
    }
  }
  const finCountZ = Math.max(3, Math.floor(d / 3.6));
  for (let i = 1; i < finCountZ; i++) {
    const fz = -d * 0.5 + (i / finCountZ) * d;
    for (const sx of [-1, 1]) {
      g.add(boxPart(0.42, shaft1H, 0.24, finMat, sx * (w * 0.5 + 0.12), shaft1Base, fz, false, true));
    }
  }

  // Chamfered corner stone pilasters for dramatic sun/shade edge framing
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(
        boxPart(
          1.35,
          shaft1H + 0.45,
          1.35,
          podiumMat,
          sx * (w * 0.5 - 0.16),
          shaft1Base,
          sz * (d * 0.5 - 0.16),
        ),
      );
    }
  }

  // Setback collar & sky-garden terrace
  const tier2Base = shaft1Base + shaft1H;
  g.add(boxPart(w + 0.8, 0.9, d + 0.8, finMat, 0, tier2Base, 0));
  // Perimeter glass parapet on setback terrace
  g.add(boxPart(w + 0.4, 0.72, 0.12, mats.storeGlass, 0, tier2Base + 0.9, d * 0.5 + 0.2, false, false));
  g.add(boxPart(w + 0.4, 0.72, 0.12, mats.storeGlass, 0, tier2Base + 0.9, -d * 0.5 - 0.2, false, false));
  // Sky terrace planter strips
  g.add(boxPart(w - 1.2, 0.58, 1.0, mats.foliage, 0, tier2Base + 0.9, d * 0.5 - 0.75, false, true));
  g.add(boxPart(w - 1.2, 0.58, 1.0, mats.foliageDark, 0, tier2Base + 0.9, -d * 0.5 + 0.75, false, true));

  // Upper setback tower tier
  const tier2W = w * 0.76;
  const tier2D = d * 0.76;
  const tier2H = h * 0.28;
  g.add(boxPart(tier2W, tier2H, tier2D, glassMat, 0, tier2Base + 0.9, 0));
  for (let by = 6.2; by < tier2H - 0.8; by += 6.2) {
    g.add(boxPart(tier2W + 0.42, 0.34, tier2D + 0.42, finMat, 0, tier2Base + 0.9 + by, 0, false, true));
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(
        boxPart(
          0.95,
          tier2H + 0.35,
          0.95,
          podiumMat,
          sx * (tier2W * 0.5 - 0.12),
          tier2Base + 0.9,
          sz * (tier2D * 0.5 - 0.12),
        ),
      );
    }
  }

  // Crown parapet, architectural light band, and louvered mechanical penthouse
  const crownBase = tier2Base + 0.9 + tier2H;
  g.add(boxPart(tier2W + 1.0, 1.15, tier2D + 1.0, podiumMat, 0, crownBase, 0));
  g.add(boxPart(tier2W + 1.12, 0.22, tier2D + 1.12, trimMat, 0, crownBase + 0.55, 0, false, false));

  // Rooftop mechanical penthouse with horizontal louver ribs
  const pentW = tier2W * 0.54;
  const pentD = tier2D * 0.5;
  g.add(boxPart(pentW, 2.9, pentD, finMat, 0, crownBase + 1.15, 0));
  for (let ly = 0.55; ly <= 2.4; ly += 0.58) {
    g.add(boxPart(pentW + 0.24, 0.12, pentD + 0.24, mats.stainlessSteel, 0, crownBase + 1.15 + ly, 0, false, false));
  }

  // Optional rooftop helipad decal
  if (opts.hasHelipad) {
    const hTex = createHelipadTexture(opts.maxAnisotropy ?? 4);
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(tier2W * 0.42, 6.2), Math.min(tier2W * 0.42, 6.2)),
      new THREE.MeshStandardMaterial({ map: hTex, roughness: 0.78, metalness: 0.1 }),
    );
    pad.rotation.x = -Math.PI * 0.5;
    pad.position.set(0, crownBase + 4.12, 0);
    g.add(pad);
  }

  if (hasSpire) {
    // Tapered sculptural pinnacle mast with twin collar rings + aviation beacon
    const mastBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 1.1, 3.2, 12),
      mats.stainlessSteel,
    );
    mastBase.position.set(0, crownBase + 4.05 + 1.6, 0);
    g.add(mastBase);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.44, 12.5, 10),
      mats.stainlessSteel,
    );
    mast.position.set(0, crownBase + 7.2 + 6.25, 0);
    g.add(mast);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), mats.taillightGlow);
    beacon.position.set(0, crownBase + 20.0, 0);
    g.add(beacon);
  }

  if (opts.signLabel && opts.maxAnisotropy) {
    const sTex = createSignTexture(
      opts.signLabel,
      'Financial Center',
      '#152230',
      '#f4f1ea',
      '#cba65c',
      opts.maxAnisotropy,
    );
    const sMat = new THREE.MeshStandardMaterial({
      map: sTex,
      roughness: 0.35,
      metalness: 0.25,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.62, 9.6), 2.2), sMat);
    sign.position.set(0, podiumH + 0.42, d * 0.5 + 1.48);
    g.add(sign);
  }

  return g;
}

/**
 * 2. Commercial Retail Building (Shopping District)
 * Ground-floor glazed storefront with solid jambs, striped/edged awning, fascia sign,
 * upper facade with cross-mullioned recessed windows, cornice belt, downspout, and rooftop AC units.
 */
export function buildRetailBuilding(
  mats: CityMaterials,
  opts: {
    width: number;
    depth: number;
    floors: number;
    title: string;
    subtitle: string;
    awningHex: number;
    facadeType?: 'stucco' | 'brick' | 'sand';
    maxAnisotropy: number;
  },
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, floors, title, subtitle, awningHex, maxAnisotropy } = opts;
  const upperMat =
    opts.facadeType === 'brick'
      ? mats.brick
      : opts.facadeType === 'sand'
        ? mats.stuccoSand
        : mats.stuccoLight;

  const groundH = 4.6;
  const upperH = floors * 3.5;

  // Ground-floor structural stone base
  g.add(boxPart(w, 0.42, d, mats.granite, 0, 0, 0, false, true));
  g.add(boxPart(w, groundH - 0.42, d, mats.concreteWarm, 0, 0.42, 0));

  // Recessed interior dark display volume + transmissive storefront glass
  g.add(boxPart(w - 1.5, 3.3, 0.25, mats.paintedSteelDark, 0, 0.35, d * 0.5 - 0.04, false, true));
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(w - 1.9, 2.95), mats.storeGlass);
  glassPane.position.set(0, 1.92, d * 0.5 + 0.08);
  glassPane.renderOrder = 2;
  g.add(glassPane);

  // Storefront vertical mullions
  for (const mx of [-(w * 0.33), w * 0.33]) {
    g.add(boxPart(0.1, 3.05, 0.12, mats.paintedSteelDark, mx, 0.42, d * 0.5 + 0.08, false, false));
  }

  // Solid doorway jamb piers framing entrance + timber double doors + brass handles
  for (const sx of [-1.45, 1.45]) {
    g.add(boxPart(0.32, 3.4, 0.45, mats.paintedSteelDark, sx, 0.0, d * 0.5 + 0.06));
  }
  g.add(boxPart(2.2, 2.88, 0.14, mats.woodDark, 0, 0.05, d * 0.5 + 0.02));
  for (const hx of [-0.22, 0.22]) {
    g.add(boxPart(0.06, 0.44, 0.1, mats.brass, hx, 1.12, d * 0.5 + 0.14));
  }

  // Cantilevered fabric awning with trim valance lip
  const awningMat = new THREE.MeshStandardMaterial({
    color: awningHex,
    roughness: 0.72,
    metalness: 0.08,
  });
  const awning = new THREE.Mesh(new THREE.BoxGeometry(w - 0.7, 0.2, 2.3), awningMat);
  awning.position.set(0, 3.6, d * 0.5 + 1.1);
  awning.rotation.x = 0.22;
  awning.castShadow = true;
  awning.receiveShadow = true;
  g.add(awning);
  g.add(boxPart(w - 0.7, 0.26, 0.08, awningMat, 0, 3.16, d * 0.5 + 2.18, false, false));

  // Fascia signboard above awning + stone belt molding
  const sTex = createSignTexture(title, subtitle, '#1d2630', '#f6f3ed', '#cba65c', maxAnisotropy);
  const sMat = new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.4, metalness: 0.18 });
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(w - 1.0, 1.18, 0.28), sMat);
  fascia.position.set(0, groundH + 0.16, d * 0.5 + 0.18);
  g.add(fascia);
  g.add(boxPart(w + 0.35, 0.24, d + 0.35, mats.concreteWarm, 0, groundH - 0.1, 0, false, true));

  // Upper facade volume + corner downspout pipe
  g.add(boxPart(w - 0.2, upperH, d - 0.2, upperMat, 0, groundH, 0));
  const downspout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, groundH + upperH, 8),
    mats.paintedSteelDark,
  );
  downspout.position.set(w * 0.5 - 0.22, (groundH + upperH) * 0.5, d * 0.5 + 0.02);
  g.add(downspout);

  // Upper floor recessed window bays with cross mullions & stone sills/lintels
  const cols = Math.max(2, Math.floor((w - 2) / 3.2));
  const spacing = (w - 2.6) / Math.max(1, cols - 1);
  for (let fl = 0; fl < floors; fl++) {
    const wy = groundH + 1.0 + fl * 3.5;
    for (let c = 0; c < cols; c++) {
      const wx = cols === 1 ? 0 : -(w - 2.6) * 0.5 + c * spacing;
      g.add(boxPart(1.56, 1.96, 0.18, mats.paintedSteelDark, wx, wy, d * 0.5 - 0.06, false, true));
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.7), mats.glassTowerCool);
      pane.position.set(wx, wy + 0.98, d * 0.5 + 0.04);
      g.add(pane);
      // Mullion crossbars
      g.add(boxPart(0.06, 1.72, 0.08, mats.paintedSteelDark, wx, wy + 0.12, d * 0.5 + 0.06, false, false));
      g.add(boxPart(1.32, 0.06, 0.08, mats.paintedSteelDark, wx, wy + 1.08, d * 0.5 + 0.06, false, false));
      // Stone window sill & lintel
      g.add(boxPart(1.82, 0.18, 0.36, mats.concreteWarm, wx, wy - 0.14, d * 0.5 + 0.05));
      g.add(boxPart(1.76, 0.14, 0.24, mats.concreteWarm, wx, wy + 1.96, d * 0.5 + 0.04));
    }
  }

  // Cornice parapet & rooftop HVAC units
  const roofY = groundH + upperH;
  g.add(boxPart(w + 0.6, 0.72, d + 0.6, mats.concrete, 0, roofY, 0));
  g.add(boxPart(w + 0.8, 0.18, d + 0.8, mats.paintedSteelDark, 0, roofY + 0.72, 0, false, true));
  g.add(boxPart(1.9, 1.1, 1.4, mats.stainlessSteel, -w * 0.2, roofY + 0.85, -d * 0.1));
  g.add(boxPart(1.2, 0.85, 1.1, mats.plasticSlate, w * 0.22, roofY + 0.85, d * 0.05));

  return g;
}

/**
 * 3. Signature Artisan Workshop HQ (Master Craftsman hub)
 * Brick & timber walls, sawtooth skylight roof with ridge flashing, framed roll-up steel bay door,
 * exhaust flue, lumber rack, and detailed joinery workbench with mallet & vise on courtyard apron.
 */
export function buildArtisanWorkshop(
  mats: CityMaterials,
  maxAnisotropy: number,
): THREE.Group {
  const g = new THREE.Group();
  const w = 15.5;
  const d = 12.0;
  const wallH = 6.2;

  // Raised concrete workshop slab apron + granite border strip
  g.add(boxPart(w + 5.2, 0.16, d + 5.8, mats.concrete, 1.0, 0, 0, false, true));
  g.add(boxPart(0.32, 0.18, d + 5.8, mats.granite, w * 0.5 + 3.45, 0, 0, false, true));

  // Main brick body + stone damp-proof plinth
  g.add(boxPart(w + 0.2, 0.65, d + 0.2, mats.granite, 0, 0.16, 0, false, true));
  g.add(boxPart(w, wallH - 0.65, d, mats.brick, 0, 0.81, 0));

  // Timber vertical cladding accent on the front office half
  g.add(boxPart(0.34, wallH - 0.5, d * 0.48, mats.wood, w * 0.5 + 0.06, 0.36, -d * 0.22));

  // Steel roll-up garage bay door on East (+X) side facing the plaza
  const bayZ = 2.2;
  g.add(boxPart(0.3, 4.1, 4.8, mats.paintedSteelDark, w * 0.5 + 0.05, 0.16, bayZ));
  g.add(boxPart(0.58, 4.4, 0.52, mats.paintedSteelAmber, w * 0.5 + 0.16, 0.16, bayZ - 2.55));
  g.add(boxPart(0.58, 4.4, 0.52, mats.paintedSteelAmber, w * 0.5 + 0.16, 0.16, bayZ + 2.55));
  g.add(boxPart(0.75, 0.22, 5.8, mats.paintedSteelDark, w * 0.5 + 0.28, 4.42, bayZ));
  for (let i = 0; i < 6; i++) {
    g.add(boxPart(0.08, 0.08, 4.5, mats.stainlessSteel, w * 0.5 + 0.22, 0.7 + i * 0.62, bayZ));
  }

  // Timber-framed showroom window on North-East front corner + mullions
  g.add(boxPart(0.28, 2.95, 3.7, mats.paintedSteelDark, w * 0.5 + 0.12, 1.15, -2.7));
  const shopWindow = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.55), mats.storeGlass);
  shopWindow.rotation.y = Math.PI * 0.5;
  shopWindow.position.set(w * 0.5 + 0.28, 2.62, -2.7);
  g.add(shopWindow);
  g.add(boxPart(0.08, 2.6, 0.08, mats.paintedSteelDark, w * 0.5 + 0.3, 1.32, -2.7, false, false));

  // Sawtooth industrial skylight roof (3 angled ridges + ridge cap flashing)
  const ridgeCount = 3;
  const ridgeW = w / ridgeCount;
  for (let i = 0; i < ridgeCount; i++) {
    const rx = -w * 0.5 + ridgeW * (i + 0.5);
    const roofSlope = new THREE.Mesh(
      new THREE.BoxGeometry(ridgeW + 0.45, 0.36, d + 0.85),
      mats.paintedSteelDark,
    );
    roofSlope.position.set(rx, wallH + 1.05, 0);
    roofSlope.rotation.z = -0.34;
    roofSlope.castShadow = true;
    roofSlope.receiveShadow = true;
    g.add(roofSlope);

    const skylight = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 1.5, d - 0.5),
      mats.glassTowerCool,
    );
    skylight.position.set(rx + ridgeW * 0.42, wallH + 0.9, 0);
    g.add(skylight);
  }
  // Rain gutter along East eave
  g.add(boxPart(0.28, 0.2, d + 0.9, mats.stainlessSteel, w * 0.5 + 0.35, wallH + 0.12, 0, false, false));

  // Steel exhaust duct stack with rain hood
  const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 3.8, 12), mats.stainlessSteel);
  flue.position.set(-w * 0.35, wallH + 2.5, -d * 0.3);
  flue.castShadow = true;
  g.add(flue);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.45, 12), mats.paintedSteelDark);
  hood.position.set(-w * 0.35, wallH + 4.7, -d * 0.3);
  g.add(hood);

  // Signboard over East courtyard facade
  const signTex = createSignTexture(
    'MASTER CRAFTSMAN',
    'Atelier & Joinery Workshop',
    '#201a16',
    '#f6f1e6',
    '#d4822a',
    maxAnisotropy,
  );
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45, metalness: 0.15 });
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.48, 6.4), signMat);
  signBoard.position.set(w * 0.5 + 0.34, wallH - 0.62, -0.3);
  g.add(signBoard);

  // Outdoor timber lumber rack (varied oak/walnut planks)
  for (const lz of [-0.95, 0.95]) {
    g.add(boxPart(0.16, 1.5, 0.16, mats.paintedSteelDark, w * 0.5 + 2.2, 0.16, 4.4 + lz));
    g.add(boxPart(0.16, 1.5, 0.16, mats.paintedSteelDark, w * 0.5 + 3.05, 0.16, 4.4 + lz));
  }
  for (let row = 0; row < 3; row++) {
    const plankMat = row % 2 === 0 ? mats.wood : mats.woodDark;
    g.add(boxPart(0.95, 0.22, 2.95, plankMat, w * 0.5 + 2.62, 0.34 + row * 0.4, 4.4));
  }

  // Outdoor joinery workbench with lower shelf, vise, wooden plank, brass caliper, and mallet
  const bx = w * 0.5 + 2.1;
  const bz = -2.2;
  g.add(boxPart(1.18, 0.13, 2.65, mats.wood, bx, 0.96, bz));
  g.add(boxPart(0.96, 0.06, 2.15, mats.woodDark, bx, 0.36, bz));
  for (const lx of [-0.46, 0.46]) {
    for (const lz of [-1.06, 1.06]) {
      g.add(boxPart(0.1, 0.8, 0.1, mats.woodDark, bx + lx, 0.16, bz + lz));
    }
  }
  g.add(boxPart(0.24, 0.16, 0.28, mats.paintedSteelTeal, bx + 0.49, 1.01, bz + 0.65));
  g.add(boxPart(0.32, 0.06, 1.15, mats.woodDark, bx - 0.1, 1.09, bz - 0.25));
  g.add(boxPart(0.22, 0.06, 0.42, mats.brass, bx + 0.24, 1.09, bz - 0.65));
  // Wooden mallet resting on bench
  g.add(boxPart(0.06, 0.06, 0.32, mats.wood, bx + 0.18, 1.1, bz + 0.25));
  g.add(boxPart(0.14, 0.1, 0.1, mats.woodDark, bx + 0.18, 1.09, bz + 0.4));

  return g;
}

/**
 * 4. Modern Residential Townhouse (Residential Neighbourhood)
 */
export function buildTownhouse(
  mats: CityMaterials,
  opts: { width: number; depth: number; floors: number; variant: 'brick' | 'stucco' | 'sand' },
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, floors, variant } = opts;
  const bodyMat =
    variant === 'brick' ? mats.brick : variant === 'sand' ? mats.stuccoSand : mats.stuccoLight;
  const h = floors * 3.3 + 0.8;

  g.add(boxPart(w, 0.52, d, mats.granite, 0, 0, 0));
  g.add(boxPart(w - 0.1, h, d - 0.1, bodyMat, 0, 0.52, 0));
  // Recessed windows & cantilevered upper balconies
  for (let f = 0; f < floors; f++) {
    const wy = 1.2 + f * 3.3;
    for (const wx of [-w * 0.27, w * 0.27]) {
      if (f === 0 && wx < 0) continue; // front door slot
      g.add(boxPart(1.5, 1.85, 0.16, mats.paintedSteelDark, wx, wy, d * 0.5 - 0.05, false, true));
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 1.58), mats.glassTowerCool);
      pane.position.set(wx, wy + 0.92, d * 0.5 + 0.05);
      g.add(pane);
      g.add(boxPart(0.06, 1.6, 0.07, mats.paintedSteelDark, wx, wy + 0.12, d * 0.5 + 0.06, false, false));
      g.add(boxPart(1.72, 0.15, 0.28, mats.concreteWarm, wx, wy - 0.12, d * 0.5 + 0.05));
    }
    if (f >= 1) {
      const by = 0.52 + f * 3.3;
      g.add(boxPart(w * 0.54, 0.22, 1.4, mats.concreteWarm, 0, by, d * 0.5 + 0.65));
      g.add(boxPart(w * 0.54, 0.08, 0.08, mats.paintedSteelDark, 0, by + 1.05, d * 0.5 + 1.3));
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.52, 0.82), mats.storeGlass);
      glass.position.set(0, by + 0.62, d * 0.5 + 1.28);
      g.add(glass);
    }
  }
  // Entrance porch canopy + timber door
  g.add(boxPart(1.8, 2.55, 0.16, mats.woodDark, -w * 0.26, 0.52, d * 0.5 - 0.04));
  g.add(boxPart(2.8, 0.18, 1.35, mats.paintedSteelDark, -w * 0.26, 3.05, d * 0.5 + 0.6));
  // Parapet & rooftop AC unit
  g.add(boxPart(w + 0.4, 0.58, d + 0.4, mats.paintedSteelDark, 0, 0.52 + h, 0));
  g.add(boxPart(1.1, 0.72, 0.85, mats.stainlessSteel, w * 0.24, 1.1 + h, -d * 0.2));
  return g;
}

/**
 * 5. Luxury Cantilevered Villa (Luxury Terrace District)
 */
export function buildLuxuryVilla(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  g.add(boxPart(20.4, 0.36, 18.4, mats.granite, 0, 0, 0, false, true));
  g.add(boxPart(13.5, 3.8, 9.5, mats.stuccoLight, -1.5, 0.36, -2.2));
  g.add(boxPart(6.5, 3.4, 0.25, mats.wood, 1.8, 0.56, 2.6));
  const livingGlass = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 3.1), mats.storeGlass);
  livingGlass.position.set(-4.2, 2.1, 2.62);
  g.add(livingGlass);

  // Cantilevered upper volume with teak soffit & glass terrace railing
  g.add(boxPart(16.0, 3.6, 10.2, mats.ceramicWhite, 0.5, 4.16, -1.0));
  g.add(boxPart(16.4, 0.38, 10.6, mats.wood, 0.5, 7.76, -1.0));
  g.add(boxPart(10.8, 2.1, 0.16, mats.glassTowerWarm, -0.5, 4.86, 4.12, false, true));
  for (const fx of [-3.2, -0.5, 2.2]) {
    g.add(boxPart(0.14, 2.12, 0.22, mats.paintedSteelDark, fx, 4.86, 4.14, false, false));
  }
  // Rooftop planter strip
  g.add(boxPart(5.2, 0.45, 1.1, mats.foliage, 4.6, 8.14, 3.2, false, true));

  // Infinity pool deck basin
  g.add(boxPart(9.8, 0.26, 5.2, mats.ceramicWhite, 3.0, 0.36, 5.4, false, true));
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 4.5), mats.water);
  pool.rotation.x = -Math.PI * 0.5;
  pool.position.set(3.0, 0.64, 5.4);
  g.add(pool);

  return g;
}

/**
 * 6. Industrial Warehouse & Supply Silos (Industrial District)
 */
export function buildWarehouse(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  g.add(boxPart(20, 7.5, 14, mats.concrete, 0, 0, 0));
  g.add(boxPart(20.6, 0.72, 14.6, mats.paintedSteelDark, 0, 7.5, 0));
  for (const sx of [-4.8, 4.8]) {
    g.add(boxPart(5.2, 4.8, 0.28, mats.paintedSteelDark, sx, 0, 7.06));
    g.add(boxPart(5.8, 0.32, 1.8, mats.paintedSteelAmber, sx, 4.9, 7.8));
  }
  for (const sz of [-3.2, 3.2]) {
    const silo = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.1, 9.2, 20),
      mats.stainlessSteel,
    );
    silo.position.set(-12.2, 4.6, sz);
    silo.castShadow = true;
    g.add(silo);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 1.5, 20),
      mats.paintedSteelDark,
    );
    cap.position.set(-12.2, 9.95, sz);
    g.add(cap);
  }
  return g;
}

/**
 * 7. Grand Multi-Tier Civic Fountain (Founder's Plaza centerpiece)
 * Carved stone coping basin, turquoise mosaic floor visible through animated rippled water,
 * warm submerged accent light ring, fluted pedestal, wide upper bowl with 360° overflowing
 * waterfall curtain, foaming splash collars, expanding surface ripples, and a lush tiered
 * aerated vertical geyser column crowned by a lotus bronze nozzle.
 */
export function buildFountain(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();

  // Outer carved stone coping profile (LatheGeometry) with stepped granite plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(7.35, 7.5, 0.14, 40), mats.granite);
  plinth.position.y = 0.07;
  plinth.receiveShadow = true;
  g.add(plinth);

  const copingPts = [
    new THREE.Vector2(5.72, 0.1),
    new THREE.Vector2(6.98, 0.1),
    new THREE.Vector2(6.92, 0.34),
    new THREE.Vector2(6.64, 0.48),
    new THREE.Vector2(6.78, 0.72),
    new THREE.Vector2(6.58, 0.88),
    new THREE.Vector2(5.96, 0.88),
    new THREE.Vector2(5.72, 0.7),
    new THREE.Vector2(5.72, 0.1),
  ];
  const outerRim = new THREE.Mesh(new THREE.LatheGeometry(copingPts, 40), mats.concreteWarm);
  outerRim.castShadow = true;
  outerRim.receiveShadow = true;
  g.add(outerRim);

  // Turquoise mosaic tile pool floor visible under translucent rippled water
  const poolBase = new THREE.Mesh(new THREE.CylinderGeometry(5.84, 5.84, 0.18, 36), mats.poolTile);
  poolBase.position.y = 0.24;
  poolBase.receiveShadow = true;
  g.add(poolBase);

  // Warm/aqua submerged accent LED strip inside basin rim (glows beautifully at dusk)
  const subLight = new THREE.Mesh(new THREE.TorusGeometry(5.55, 0.055, 8, 40), mats.fountainGlow);
  subLight.rotation.x = Math.PI * 0.5;
  subLight.position.y = 0.42;
  g.add(subLight);

  const poolDisk = new THREE.Mesh(new THREE.CylinderGeometry(5.82, 5.82, 0.06, 40), mats.water);
  poolDisk.position.y = 0.72;
  poolDisk.receiveShadow = true;
  g.add(poolDisk);

  // Subtle concentric expanding surface ripple rings on the main pool
  const rippleMat = new THREE.MeshBasicMaterial({
    color: 0xeaf8ff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 3; i++) {
    const rip = new THREE.Mesh(new THREE.RingGeometry(2.35, 2.52, 36), rippleMat.clone());
    rip.rotation.x = -Math.PI * 0.5;
    rip.position.y = 0.76;
    rip.userData.isWaterRipple = true;
    rip.userData.ripplePhase = i / 3;
    g.add(rip);
  }

  // Sculpted classical pedestal + broad upper stone basin (LatheGeometry)
  const pedPts = [
    new THREE.Vector2(0.0, 0.24),
    new THREE.Vector2(1.58, 0.24),
    new THREE.Vector2(1.42, 0.62),
    new THREE.Vector2(0.92, 1.0),
    new THREE.Vector2(0.74, 1.62),
    new THREE.Vector2(1.06, 2.02),
    new THREE.Vector2(0.86, 2.26),
    new THREE.Vector2(0.0, 2.26),
  ];
  const ped = new THREE.Mesh(new THREE.LatheGeometry(pedPts, 28), mats.concreteWarm);
  ped.castShadow = true;
  ped.receiveShadow = true;
  g.add(ped);

  // Mid-height dark granite decorative band around pedestal
  const pedBand = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.08, 8, 28), mats.granite);
  pedBand.rotation.x = Math.PI * 0.5;
  pedBand.position.y = 1.48;
  g.add(pedBand);

  // Wide scalloped upper basin
  const bowlPts = [
    new THREE.Vector2(0.0, 2.12),
    new THREE.Vector2(1.12, 2.16),
    new THREE.Vector2(2.08, 2.48),
    new THREE.Vector2(2.58, 2.74),
    new THREE.Vector2(2.52, 2.94),
    new THREE.Vector2(2.26, 2.9),
    new THREE.Vector2(1.86, 2.66),
    new THREE.Vector2(0.0, 2.52),
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 32), mats.ceramicWhite);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  g.add(bowl);

  const bowlWater = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.06, 32), mats.water);
  bowlWater.position.y = 2.86;
  g.add(bowlWater);

  // 360° overflowing translucent waterfall curtain cascading cleanly from bowl rim into main pool
  const curtainPts = [
    new THREE.Vector2(2.42, 2.86),
    new THREE.Vector2(2.58, 2.66),
    new THREE.Vector2(2.64, 2.2),
    new THREE.Vector2(2.66, 1.45),
    new THREE.Vector2(2.62, 0.72),
  ];
  const waterfallCurtain = new THREE.Mesh(
    new THREE.LatheGeometry(curtainPts, 36),
    mats.waterfallFoam,
  );
  waterfallCurtain.userData.isWaterCurtain = true;
  g.add(waterfallCurtain);

  // Soft frothy splash foam collar ring where the waterfall hits the main pool
  const foamCollar = new THREE.Mesh(new THREE.TorusGeometry(2.62, 0.16, 10, 36), mats.fountainPlume);
  foamCollar.rotation.x = Math.PI * 0.5;
  foamCollar.scale.set(1, 1, 0.55);
  foamCollar.position.y = 0.78;
  g.add(foamCollar);

  // Compact carved bronze lotus nozzle crown sitting cleanly in the upper basin
  const nozzleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.62, 0.36, 16), mats.brass);
  nozzleBase.position.y = 2.96;
  nozzleBase.castShadow = true;
  g.add(nozzleBase);
  const nozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.075, 10, 24), mats.brass);
  nozzleRing.rotation.x = Math.PI * 0.5;
  nozzleRing.position.y = 3.04;
  g.add(nozzleRing);

  // Lush symmetric vertical aerated foaming geyser column (flared soft mist layers — zero hard ball tip!)
  const innerCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.3, 1.95, 16, 1, true),
    mats.fountainPlume,
  );
  innerCore.position.y = 3.98;
  innerCore.userData.isWaterPlume = true;
  g.add(innerCore);

  const midVeil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.72, 1.75, 18, 1, true),
    mats.waterfallFoam,
  );
  midVeil.position.y = 3.82;
  midVeil.userData.isWaterPlume = true;
  g.add(midVeil);

  const outerCrown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.75, 1.38, 1.32, 22, 1, true),
    mats.waterfallFoam,
  );
  outerCrown.position.y = 3.55;
  outerCrown.userData.isWaterPlume = true;
  g.add(outerCrown);

  // Soft aerated mist foam cap where the central geyser peaks and falls back
  const upperFoam = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.16, 8, 24), mats.fountainPlume);
  upperFoam.rotation.x = Math.PI * 0.5;
  upperFoam.scale.set(1, 1, 0.45);
  upperFoam.position.y = 2.94;
  g.add(upperFoam);

  // Small submerged accent ring glow around upper bowl center
  const innerGlow = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.04, 8, 24), mats.fountainGlow);
  innerGlow.rotation.x = Math.PI * 0.5;
  innerGlow.position.y = 2.74;
  g.add(innerGlow);

  return g;
}

/**
 * 8. Timber & Stone Civic Pergola Pavilion (Civic Plaza showcase)
 */
export function buildPergola(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  const w = 7.4;
  const d = 4.2;
  const h = 3.25;

  for (const sx of [-w * 0.45, w * 0.45]) {
    for (const sz of [-d * 0.42, d * 0.42]) {
      // Stone plinth base
      g.add(boxPart(0.56, 0.65, 0.56, mats.granite, sx, 0, sz));
      // Warm oak structural post
      g.add(boxPart(0.28, h - 0.65, 0.28, mats.woodDark, sx, 0.65, sz));
    }
  }
  // Longitudinal perimeter beams
  for (const sz of [-d * 0.42, d * 0.42]) {
    g.add(boxPart(w + 0.55, 0.26, 0.26, mats.woodDark, 0, h, sz));
  }
  // Spaced overhead cedar rafters casting slatted architectural shadows
  for (let i = 0; i < 9; i++) {
    const rx = -w * 0.48 + (i / 8) * (w * 0.96);
    g.add(boxPart(0.14, 0.2, d + 0.7, mats.wood, rx, h + 0.26, 0));
  }
  // Climbing greenery accents draped along corners
  g.add(boxPart(1.1, 0.34, 0.9, mats.foliage, -w * 0.44, h + 0.42, -d * 0.36, false, true));
  g.add(boxPart(1.1, 0.34, 0.9, mats.foliageDark, w * 0.44, h + 0.42, d * 0.36, false, true));

  return g;
}

/**
 * 9. Slatted Park Bench with Cast-Iron Armrests
 */
export function buildBench(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  for (const sx of [-0.78, 0.78]) {
    g.add(boxPart(0.1, 0.46, 0.54, mats.paintedSteelDark, sx, 0, 0));
    g.add(boxPart(0.08, 0.44, 0.08, mats.paintedSteelDark, sx, 0.46, -0.22));
    // Curved armrest top + vertical front post
    g.add(boxPart(0.07, 0.05, 0.42, mats.paintedSteelDark, sx, 0.66, -0.02));
    g.add(boxPart(0.06, 0.2, 0.06, mats.paintedSteelDark, sx, 0.46, 0.16));
  }
  // 3-slat oak seat + 2-slat angled backrest
  for (const sz of [-0.14, 0.02, 0.18]) {
    g.add(boxPart(1.94, 0.06, 0.12, mats.wood, 0, 0.45, sz));
  }
  for (const sy of [0.58, 0.78]) {
    const slat = boxPart(1.94, 0.13, 0.06, mats.wood, 0, sy, -0.22 - (sy - 0.58) * 0.16);
    slat.rotation.x = -0.18;
    g.add(slat);
  }
  return g;
}

/**
 * 10. Fluted Curved LED Streetlight
 */
export function buildStreetlight(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.28, 12), mats.granite);
  foot.position.y = 0.14;
  g.add(foot);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.23, 0.72, 12), mats.paintedSteelDark);
  base.position.y = 0.64;
  base.castShadow = true;
  g.add(base);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.12, 5.2, 10), mats.paintedSteelDark);
  pole.position.y = 3.6;
  pole.castShadow = true;
  g.add(pole);
  // Swept horizontal cantilever arm + recessed warm LED head
  g.add(boxPart(1.5, 0.1, 0.14, mats.paintedSteelDark, 0.7, 6.12, 0, false, false));
  g.add(boxPart(0.68, 0.11, 0.3, mats.paintedSteelDark, 1.22, 6.08, 0, false, false));
  g.add(boxPart(0.56, 0.05, 0.22, mats.lampGlow, 1.22, 6.03, 0, false, false));
  return g;
}

/**
 * 11. Intersection Traffic Light Gantry (steel mast arm + 3-aspect signal head)
 */
export function buildTrafficLight(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.5, 10), mats.granite);
  base.position.y = 0.25;
  g.add(base);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 5.5, 10), mats.paintedSteelDark);
  pole.position.y = 3.25;
  pole.castShadow = true;
  g.add(pole);
  // Cantilever mast arm overhanging road lane
  g.add(boxPart(4.8, 0.16, 0.16, mats.paintedSteelDark, 2.3, 5.6, 0, false, false));
  // 3-aspect signal housing with visors
  const headX = 3.85;
  g.add(boxPart(0.46, 1.26, 0.38, mats.paintedSteelDark, headX, 4.72, 0.14, false, false));
  const lensR = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), mats.signalRed);
  lensR.rotation.x = Math.PI * 0.5;
  lensR.position.set(headX, 5.68, 0.36);
  g.add(lensR);
  const lensA = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), mats.signalAmber);
  lensA.rotation.x = Math.PI * 0.5;
  lensA.position.set(headX, 5.34, 0.36);
  g.add(lensA);
  const lensG = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), mats.signalGreen);
  lensG.rotation.x = Math.PI * 0.5;
  lensG.position.set(headX, 5.0, 0.36);
  g.add(lensG);

  // Pedestrian crossing signal box mounted lower on main pole
  g.add(boxPart(0.32, 0.58, 0.28, mats.paintedSteelDark, 0.18, 2.5, 0.18, false, false));
  return g;
}

/**
 * 12. Street Name / STOP Sign Pole
 */
export function buildStreetSign(
  mats: CityMaterials,
  label: string,
  maxAnisotropy: number,
  variant: 'street' | 'stop' = 'street',
): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.1, 8), mats.stainlessSteel);
  pole.position.y = 1.55;
  pole.castShadow = true;
  g.add(pole);

  const bg = variant === 'stop' ? '#a62620' : '#1b4f3a';
  const border = variant === 'stop' ? '#f6f3ed' : '#f0ece1';
  const tex = createRoadSignTexture(label, bg, '#ffffff', border, maxAnisotropy);
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(variant === 'stop' ? 0.78 : 1.55, variant === 'stop' ? 0.78 : 0.42, 0.06),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.12 }),
  );
  blade.position.set(0, variant === 'stop' ? 2.65 : 2.95, 0);
  g.add(blade);
  return g;
}

/**
 * 13. Civic Wayfinding Map Kiosk
 */
export function buildWayfindingKiosk(
  mats: CityMaterials,
  maxAnisotropy: number,
): THREE.Group {
  const g = new THREE.Group();
  g.add(boxPart(1.65, 0.22, 0.62, mats.granite, 0, 0, 0));
  for (const sx of [-0.66, 0.66]) {
    g.add(boxPart(0.14, 2.25, 0.22, mats.paintedSteelDark, sx, 0.22, 0));
  }
  g.add(boxPart(1.48, 0.14, 0.3, mats.brass, 0, 2.42, 0));
  const tex = createSignTexture(
    'MEGA CITY MAP',
    'Civic Plaza · Workshop · Arcade',
    '#152230',
    '#f4f1ea',
    '#cba65c',
    maxAnisotropy,
  );
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 1.48, 0.14),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.28, metalness: 0.18 }),
  );
  panel.position.set(0, 1.52, 0);
  g.add(panel);
  return g;
}

/**
 * 16. Multi-Part Deciduous Urban Tree with Branching Limbs & Distance THREE.LOD
 * High detail (<58m): tapered bark trunk, 4 forked angled limbs, layered foliage puffs.
 * Low detail (>=58m): clean 2-mesh silhouette to protect mobile GPU frame times.
 */
export function buildTree(mats: CityMaterials, scale = 1, tintHex?: number): THREE.LOD {
  const fMat = tintHex ? mats.foliage.clone() : mats.foliage;
  const fDarkMat = tintHex ? mats.foliageDark.clone() : mats.foliageDark;
  if (tintHex) {
    fMat.color.setHex(tintHex);
    fDarkMat.color.setHex(tintHex).multiplyScalar(0.84);
  }

  // High-detail branching tree
  const high = new THREE.Group();
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.92, 0.14, 12), mats.dirtSoil);
  soil.position.y = 0.07;
  high.add(soil);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 2.35, 10), mats.treeBark);
  trunk.position.y = 1.18;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  high.add(trunk);

  // Forked primary limbs radiating outward
  const branches: Array<[number, number, number, number]> = [
    [0.52, 0.0, 0.42, 0.0],
    [-0.5, 0.12, -0.38, 1.9],
    [0.24, -0.46, 0.28, 3.8],
    [-0.22, 0.44, -0.25, 5.1],
  ];
  for (const [rx, rz, lenOff, ang] of branches) {
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 1.55 + lenOff, 6), mats.treeBark);
    limb.position.set(Math.sin(ang) * 0.35, 2.35, Math.cos(ang) * 0.35);
    limb.rotation.set(rx, 0, rz);
    high.add(limb);
  }

  // Asymmetric layered foliage canopy (textured mottled leaf clusters)
  const clusters: Array<[number, number, number, number, boolean]> = [
    [0, 3.65, 0, 1.55, false],
    [-0.95, 3.15, 0.58, 1.15, true],
    [0.88, 3.22, -0.48, 1.2, false],
    [-0.35, 4.35, -0.32, 1.05, false],
    [0.42, 4.18, 0.48, 0.98, true],
  ];
  for (let i = 0; i < clusters.length; i++) {
    const [cx, cy, cz, r, isDark] = clusters[i];
    const puff = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r, 1),
      isDark ? fDarkMat : fMat,
    );
    puff.position.set(cx, cy, cz);
    puff.scale.set(1.12, 0.84, 1.04);
    // Only main central canopy puff casts shadow to cut shadow pass cost ~80%
    puff.castShadow = i === 0;
    puff.receiveShadow = true;
    high.add(puff);
  }
  high.scale.setScalar(scale);

  // Low-detail mobile silhouette (>= 58m)
  const low = new THREE.Group();
  const lTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 2.4, 6), mats.treeBark);
  lTrunk.position.y = 1.2;
  low.add(lTrunk);
  const lCrown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.95, 0), fMat);
  lCrown.position.y = 3.55;
  lCrown.scale.set(1.1, 0.85, 1.05);
  low.add(lCrown);
  low.scale.setScalar(scale);

  return createDistanceLod({
    id: 'tree',
    highDetail: high,
    lowDetail: low,
    switchDistance: 58,
  });
}

/**
 * 17. Glass Transit Shelter
 */
export function buildBusShelter(mats: CityMaterials): THREE.Group {
  const g = new THREE.Group();
  g.add(boxPart(4.6, 0.14, 1.9, mats.paintedSteelDark, 0, 2.45, 0));
  for (const sx of [-2.05, 2.05]) {
    g.add(boxPart(0.12, 2.45, 0.12, mats.stainlessSteel, sx, 0, -0.78));
  }
  const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 2.1), mats.storeGlass);
  backGlass.position.set(0, 1.3, -0.78);
  g.add(backGlass);
  g.add(boxPart(2.8, 0.08, 0.45, mats.wood, 0, 0.48, -0.35));
  g.add(boxPart(0.08, 0.48, 0.36, mats.paintedSteelDark, -1.1, 0, -0.35));
  g.add(boxPart(0.08, 0.48, 0.36, mats.paintedSteelDark, 1.1, 0, -0.35));
  return g;
}

export type VehicleType = 'sedan' | 'suv' | 'van';

const vehiclePaintCache = new Map<number, THREE.MeshStandardMaterial>();

function getVehiclePaintMaterial(paintHex: number): THREE.MeshStandardMaterial {
  let mat = vehiclePaintCache.get(paintHex);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: paintHex,
      roughness: 0.2,
      metalness: 0.65,
      envMapIntensity: 1.65,
    });
    applySnowPatchShader(mat, {
      cacheKey: `car_paint_${paintHex.toString(16)}`,
      noiseScale: 0.78,
      normalThreshold: 0.42,
      strength: 0.9,
      snowRoughness: 0.9,
    });
    vehiclePaintCache.set(paintHex, mat);
  }
  return mat;
}

// Road car models live in vehicles.ts
export { buildVehicle } from './vehicles';
