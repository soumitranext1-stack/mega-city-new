import * as THREE from 'three';

/** Deterministic PRNG for reproducible procedural textures (zero flicker/drift). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/**
 * Converts a grayscale height canvas into a true tangent-space RGB Normal Map
 * using a wrapped 3x3 Sobel filter (OpenGL +Y up convention).
 */
function heightToNormalCanvas(
  heightCanvas: HTMLCanvasElement,
  strength: number,
): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const [outC, outCtx] = makeCanvas(w, h);
  const dst = outCtx.createImageData(w, h);
  const dd = dst.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.hypot(dX, dY, 1);

      const idx = (y * w + x) * 4;
      dd[idx] = Math.round(((-dX * invLen) * 0.5 + 0.5) * 255);
      dd[idx + 1] = Math.round(((-dY * invLen) * 0.5 + 0.5) * 255);
      dd[idx + 2] = Math.round(((invLen) * 0.5 + 0.5) * 255);
      dd[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);
  return outC;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  // Use UV channel 0 so aoMap works natively across every BufferGeometry without duplicating uv1 buffers
  tex.channel = 0;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRough: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  sidewalkAO: THREE.CanvasTexture;
  sidewalkRough: THREE.CanvasTexture;
  promenadeMap: THREE.CanvasTexture;
  promenadeNormal: THREE.CanvasTexture;
  promenadeAO: THREE.CanvasTexture;
  graniteMap: THREE.CanvasTexture;
  graniteNormal: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  concreteAO: THREE.CanvasTexture;
  stuccoMap: THREE.CanvasTexture;
  stuccoNormal: THREE.CanvasTexture;
  glassMap: THREE.CanvasTexture;
  glassNormal: THREE.CanvasTexture;
  glassRough: THREE.CanvasTexture;
  glassMetal: THREE.CanvasTexture;
  glassWarmMap: THREE.CanvasTexture;
  glassBronzeMap: THREE.CanvasTexture;
  glassEmissive: THREE.CanvasTexture;
  glassWarmEmissive: THREE.CanvasTexture;
  glassBronzeEmissive: THREE.CanvasTexture;
  brickMap: THREE.CanvasTexture;
  brickNormal: THREE.CanvasTexture;
  brickAO: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodNormal: THREE.CanvasTexture;
  woodAO: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassNormal: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  foliageMap: THREE.CanvasTexture;
  foliageNormal: THREE.CanvasTexture;
  poolTileMap: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  foamMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    created.push(t);
    return t;
  };

  // 1. Realistic Sun-Bleached Urban Asphalt (512x512) with patch repairs, oil strips, aggregate, tire wear & cracks
  const [asphC, asph] = makeCanvas(512, 512);
  const [asphHC, asphH] = makeCanvas(512, 512);
  const [asphRC, asphR] = makeCanvas(512, 512);
  {
    const rng = mulberry32(101);
    asph.fillStyle = '#4c5159';
    asph.fillRect(0, 0, 512, 512);
    asphH.fillStyle = '#808080';
    asphH.fillRect(0, 0, 512, 512);
    asphR.fillStyle = '#dedede';
    asphR.fillRect(0, 0, 512, 512);

    // Subtle dusty shoulder edges along curbs (left/right edges of lane strip)
    for (const edgeX of [0, 512]) {
      const dg = asph.createLinearGradient(edgeX, 0, edgeX === 0 ? 78 : 434, 0);
      dg.addColorStop(0, 'rgba(132,126,114,0.38)');
      dg.addColorStop(1, 'rgba(132,126,114,0)');
      asph.fillStyle = dg;
      asph.fillRect(edgeX === 0 ? 0 : 434, 0, 78, 512);
    }

    // Large organic tonal mottling / weather patches
    for (let p = 0; p < 22; p++) {
      const px = rng() * 512;
      const py = rng() * 512;
      const rad = 36 + rng() * 72;
      const lighter = rng() > 0.45;
      const pg = asph.createRadialGradient(px, py, 6, px, py, rad);
      pg.addColorStop(0, lighter ? 'rgba(106,110,118,0.22)' : 'rgba(42,46,52,0.28)');
      pg.addColorStop(1, 'rgba(76,81,89,0)');
      asph.fillStyle = pg;
      asph.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }

    // Occasional rectangular repaired bitumen patch
    for (let rp = 0; rp < 2; rp++) {
      const rx = 40 + rng() * 280;
      const ry = 30 + rng() * 340;
      const rw = 80 + rng() * 95;
      const rh = 65 + rng() * 90;
      asph.fillStyle = 'rgba(46,50,56,0.52)';
      asph.fillRect(rx, ry, rw, rh);
      asph.strokeStyle = 'rgba(28,31,36,0.5)';
      asph.lineWidth = 3;
      asph.strokeRect(rx, ry, rw, rh);
      asphR.fillStyle = 'rgba(145,145,145,0.55)';
      asphR.fillRect(rx, ry, rw, rh);
    }

    // Longitudinal tire-track polishing & center oil darkening (runs along V axis)
    for (const tx of [118, 200, 312, 394]) {
      const g = asph.createLinearGradient(tx - 26, 0, tx + 26, 0);
      g.addColorStop(0, 'rgba(34,37,42,0)');
      g.addColorStop(0.5, 'rgba(34,37,42,0.32)');
      g.addColorStop(1, 'rgba(34,37,42,0)');
      asph.fillStyle = g;
      asph.fillRect(tx - 26, 0, 52, 512);

      const rg = asphR.createLinearGradient(tx - 26, 0, tx + 26, 0);
      rg.addColorStop(0, 'rgba(140,140,140,0)');
      rg.addColorStop(0.5, 'rgba(140,140,140,0.68)');
      rg.addColorStop(1, 'rgba(140,140,140,0)');
      asphR.fillStyle = rg;
      asphR.fillRect(tx - 26, 0, 52, 512);
    }

    // Coarse multi-scale mineral stone aggregate (clearly visible at street height)
    for (let i = 0; i < 32000; i++) {
      const x = Math.floor(rng() * 512);
      const y = Math.floor(rng() * 512);
      const r = rng();
      const s = r > 0.9 ? 3 : r > 0.55 ? 2 : 1;
      const v = Math.floor(46 + rng() * 68);
      asph.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      asph.fillRect(x, y, s, s);
      const hv = Math.floor(72 + rng() * 116);
      asphH.fillStyle = `rgb(${hv},${hv},${hv})`;
      asphH.fillRect(x, y, s, s);
      const rv = Math.floor(155 + rng() * 92);
      asphR.fillStyle = `rgb(${rv},${rv},${rv})`;
      asphR.fillRect(x, y, s, s);
    }

    // Fine sealed tar cracks
    asph.strokeStyle = 'rgba(26,28,33,0.62)';
    asphH.strokeStyle = 'rgb(28,28,28)';
    asphR.strokeStyle = 'rgb(112,112,112)';
    for (let c = 0; c < 6; c++) {
      let x = rng() * 512;
      let y = rng() * 512;
      asph.beginPath();
      asphH.beginPath();
      asphR.beginPath();
      asph.moveTo(x, y);
      asphH.moveTo(x, y);
      asphR.moveTo(x, y);
      for (let s = 0; s < 16; s++) {
        x += (rng() - 0.45) * 32;
        y += rng() * 28;
        asph.lineTo(x, y);
        asphH.lineTo(x, y);
        asphR.lineTo(x, y);
      }
      asph.lineWidth = 1.8;
      asphH.lineWidth = 2.4;
      asphR.lineWidth = 2.6;
      asph.stroke();
      asphH.stroke();
      asphR.stroke();
    }
  }
  const asphaltMap = track(finalizeTexture(asphC, true, maxAnisotropy));
  const asphaltNormal = track(finalizeTexture(heightToNormalCanvas(asphHC, 3.0), false, maxAnisotropy));
  const asphaltRough = track(finalizeTexture(asphRC, false, maxAnisotropy));

  // 2. Architectural Travertine/Slate Ashlar Pavers (512x512) — warm grounded contrast, NO flat white glare
  const [swC, sw] = makeCanvas(512, 512);
  const [swHC, swH] = makeCanvas(512, 512);
  const [swAO, swA] = makeCanvas(512, 512);
  const [swRC, swR] = makeCanvas(512, 512);
  {
    const rng = mulberry32(202);
    sw.fillStyle = '#4e4b45'; // deep recessed mortar joint
    sw.fillRect(0, 0, 512, 512);
    swH.fillStyle = '#242424';
    swH.fillRect(0, 0, 512, 512);
    swA.fillStyle = '#686868'; // dark AO in joints
    swA.fillRect(0, 0, 512, 512);
    swR.fillStyle = '#ececec';
    swR.fillRect(0, 0, 512, 512);

    const cols = 4;
    const rows = 4;
    const cw = 512 / cols;
    const ch = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const shift = r % 2 === 0 ? 0 : cw * 0.5;
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + shift;
        const y = r * ch;
        const tint = Math.floor((rng() - 0.5) * 28);
        const warm = Math.floor((rng() - 0.5) * 10);
        // Grounded mid-value warm sandstone/gray (never blown out)
        const baseR = 136 + tint + warm;
        const baseG = 131 + tint + Math.floor(warm * 0.5);
        const baseB = 122 + tint;
        sw.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
        sw.fillRect(x + 4, y + 4, cw - 8, ch - 8);

        // Soft inner bevel edge for crisp architectural read
        sw.strokeStyle = `rgba(220,214,202,0.18)`;
        sw.lineWidth = 2;
        sw.strokeRect(x + 6, y + 6, cw - 12, ch - 12);

        swH.fillStyle = `rgb(${195 + Math.floor(tint * 0.4)},${195 + Math.floor(tint * 0.4)},${195 + Math.floor(tint * 0.4)})`;
        swH.fillRect(x + 4, y + 4, cw - 8, ch - 8);

        // AO halo bright in slab center, darker right inside edges
        const aog = swA.createRadialGradient(
          x + cw * 0.5,
          y + ch * 0.5,
          12,
          x + cw * 0.5,
          y + ch * 0.5,
          cw * 0.65,
        );
        aog.addColorStop(0, '#f5f5f5');
        aog.addColorStop(0.85, '#dcdcdc');
        aog.addColorStop(1, '#989898');
        swA.fillStyle = aog;
        swA.fillRect(x + 4, y + 4, cw - 8, ch - 8);

        const rv = Math.floor(175 + rng() * 55);
        swR.fillStyle = `rgb(${rv},${rv},${rv})`;
        swR.fillRect(x + 4, y + 4, cw - 8, ch - 8);
      }
    }
    // Natural stone mineral speckle & subtle weather mottling
    for (let p = 0; p < 18; p++) {
      const px = rng() * 512;
      const py = rng() * 512;
      const rad = 28 + rng() * 64;
      const pg = sw.createRadialGradient(px, py, 4, px, py, rad);
      pg.addColorStop(0, rng() > 0.5 ? 'rgba(84,78,66,0.16)' : 'rgba(195,188,174,0.12)');
      pg.addColorStop(1, 'rgba(130,124,114,0)');
      sw.fillStyle = pg;
      sw.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 16000; i++) {
      const x = Math.floor(rng() * 512);
      const y = Math.floor(rng() * 512);
      const dark = rng() > 0.45;
      const sz = rng() > 0.8 ? 3 : 2;
      sw.fillStyle = dark ? 'rgba(42,38,32,0.16)' : 'rgba(212,204,190,0.12)';
      sw.fillRect(x, y, sz, sz);
      const hv = dark ? 132 : 218;
      swH.fillStyle = `rgba(${hv},${hv},${hv},0.28)`;
      swH.fillRect(x, y, sz, sz);
    }
  }
  const sidewalkMap = track(finalizeTexture(swC, true, maxAnisotropy));
  const sidewalkNormal = track(finalizeTexture(heightToNormalCanvas(swHC, 3.2), false, maxAnisotropy));
  const sidewalkAO = track(finalizeTexture(swAO, false, maxAnisotropy));
  const sidewalkRough = track(finalizeTexture(swRC, false, maxAnisotropy));

  // 2b. Clean Dressed Sandstone Promenade Flags (512x512 — zero tie-rod dots!)
  const [pmC, pm] = makeCanvas(512, 512);
  const [pmHC, pmH] = makeCanvas(512, 512);
  const [pmAO, pmA] = makeCanvas(512, 512);
  {
    const rng = mulberry32(228);
    pm.fillStyle = '#5c554a';
    pm.fillRect(0, 0, 512, 512);
    pmH.fillStyle = '#282828';
    pmH.fillRect(0, 0, 512, 512);
    pmA.fillStyle = '#707070';
    pmA.fillRect(0, 0, 512, 512);

    const rows = 4;
    const rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 3;
      const rw = 512 / cols;
      const shift = r % 2 === 0 ? 0 : rw * 0.5;
      for (let c = -1; c <= cols; c++) {
        const x = c * rw + shift;
        const y = r * rh;
        const v = Math.floor((rng() - 0.5) * 26);
        const warm = Math.floor((rng() - 0.5) * 14);
        pm.fillStyle = `rgb(${176 + v + warm},${164 + v + Math.floor(warm * 0.5)},${144 + v})`;
        pm.fillRect(x + 3, y + 3, rw - 6, rh - 6);
        pm.strokeStyle = 'rgba(235,224,202,0.22)';
        pm.lineWidth = 2;
        pm.strokeRect(x + 5, y + 5, rw - 10, rh - 10);

        pmH.fillStyle = `rgb(${200 + Math.floor(v * 0.4)},${200 + Math.floor(v * 0.4)},${200 + Math.floor(v * 0.4)})`;
        pmH.fillRect(x + 3, y + 3, rw - 6, rh - 6);

        const aog = pmA.createRadialGradient(x + rw * 0.5, y + rh * 0.5, 16, x + rw * 0.5, y + rh * 0.5, rw * 0.65);
        aog.addColorStop(0, '#f4f4f4');
        aog.addColorStop(0.84, '#d8d8d8');
        aog.addColorStop(1, '#929292');
        pmA.fillStyle = aog;
        pmA.fillRect(x + 3, y + 3, rw - 6, rh - 6);
      }
    }
    // Natural travertine sandstone pitting & streaks
    for (let i = 0; i < 12000; i++) {
      const x = Math.floor(rng() * 512);
      const y = Math.floor(rng() * 512);
      const w = rng() > 0.72 ? 4 : 2;
      pm.fillStyle = rng() > 0.46 ? 'rgba(92,78,58,0.14)' : 'rgba(235,224,206,0.14)';
      pm.fillRect(x, y, w, 1);
      pmH.fillStyle = rng() > 0.5 ? 'rgba(140,140,140,0.22)' : 'rgba(218,218,218,0.22)';
      pmH.fillRect(x, y, w, 1);
    }
  }
  const promenadeMap = track(finalizeTexture(pmC, true, maxAnisotropy));
  const promenadeNormal = track(finalizeTexture(heightToNormalCanvas(pmHC, 2.8), false, maxAnisotropy));
  const promenadeAO = track(finalizeTexture(pmAO, false, maxAnisotropy));

  // 3. Dark Flamed Granite Plaza Accent (256x256)
  const [gnC, gn] = makeCanvas(256, 256);
  const [gnHC, gnH] = makeCanvas(256, 256);
  {
    const rng = mulberry32(252);
    gn.fillStyle = '#4c525a';
    gn.fillRect(0, 0, 256, 256);
    gnH.fillStyle = '#808080';
    gnH.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6500; i++) {
      const x = Math.floor(rng() * 256);
      const y = Math.floor(rng() * 256);
      const v = Math.floor(48 + rng() * 56);
      gn.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      gn.fillRect(x, y, 2, 2);
      const hv = Math.floor(90 + rng() * 80);
      gnH.fillStyle = `rgb(${hv},${hv},${hv})`;
      gnH.fillRect(x, y, 2, 2);
    }
    // Fine ashlar cuts
    gn.strokeStyle = 'rgba(28,31,36,0.65)';
    gn.lineWidth = 2;
    gn.strokeRect(1, 1, 126, 126);
    gn.strokeRect(129, 129, 126, 126);
    gn.strokeRect(129, 1, 126, 126);
    gn.strokeRect(1, 129, 126, 126);
    gnH.strokeStyle = '#303030';
    gnH.lineWidth = 3;
    gnH.strokeRect(1, 1, 126, 126);
    gnH.strokeRect(129, 129, 126, 126);
  }
  const graniteMap = track(finalizeTexture(gnC, true, maxAnisotropy, 4, 4));
  const graniteNormal = track(finalizeTexture(heightToNormalCanvas(gnHC, 2.0), false, maxAnisotropy, 4, 4));

  // 4. Architectural Board-Formed Concrete (512x512)
  const [cnC, cn] = makeCanvas(512, 512);
  const [cnHC, cnH] = makeCanvas(512, 512);
  const [cnAO, cnA] = makeCanvas(512, 512);
  {
    const rng = mulberry32(303);
    cn.fillStyle = '#aba49a';
    cn.fillRect(0, 0, 512, 512);
    cnH.fillStyle = '#909090';
    cnH.fillRect(0, 0, 512, 512);
    cnA.fillStyle = '#eaeaea';
    cnA.fillRect(0, 0, 512, 512);

    const pw = 128;
    const ph = 128;
    for (let y = 0; y < 512; y += ph) {
      for (let x = 0; x < 512; x += pw) {
        const delta = Math.floor((rng() - 0.5) * 18);
        cn.fillStyle = `rgb(${168 + delta},${163 + delta},${154 + delta})`;
        cn.fillRect(x + 2, y + 2, pw - 4, ph - 4);
        cn.strokeStyle = 'rgba(54,50,46,0.48)';
        cn.lineWidth = 2;
        cn.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
        cnH.strokeStyle = '#303030';
        cnH.lineWidth = 3;
        cnH.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
        cnA.strokeStyle = '#828282';
        cnA.lineWidth = 5;
        cnA.strokeRect(x + 2, y + 2, pw - 4, ph - 4);

        const offs = [
          [20, 20],
          [pw - 20, 20],
          [20, ph - 20],
          [pw - 20, ph - 20],
        ];
        for (const [ox, oy] of offs) {
          cn.fillStyle = 'rgba(65,62,56,0.42)';
          cn.beginPath();
          cn.arc(x + ox, y + oy, 3, 0, Math.PI * 2);
          cn.fill();
          cnH.fillStyle = '#181818';
          cnH.beginPath();
          cnH.arc(x + ox, y + oy, 3.2, 0, Math.PI * 2);
          cnH.fill();
          cnA.fillStyle = '#707070';
          cnA.beginPath();
          cnA.arc(x + ox, y + oy, 4, 0, Math.PI * 2);
          cnA.fill();
        }
      }
    }
    for (let i = 0; i < 6000; i++) {
      const x = Math.floor(rng() * 512);
      const y = Math.floor(rng() * 512);
      cn.fillStyle = rng() > 0.5 ? 'rgba(50,48,44,0.09)' : 'rgba(225,220,212,0.06)';
      cn.fillRect(x, y, 2, 2);
    }
  }
  const concreteMap = track(finalizeTexture(cnC, true, maxAnisotropy));
  const concreteNormal = track(finalizeTexture(heightToNormalCanvas(cnHC, 2.4), false, maxAnisotropy));
  const concreteAO = track(finalizeTexture(cnAO, false, maxAnisotropy));

  // 4b. Fine Architectural Stucco / Plaster (256x256) so walls never look like flat plastic
  const [stC, st] = makeCanvas(256, 256);
  const [stHC, stH] = makeCanvas(256, 256);
  {
    const rng = mulberry32(353);
    st.fillStyle = '#ddd7cd';
    st.fillRect(0, 0, 256, 256);
    stH.fillStyle = '#808080';
    stH.fillRect(0, 0, 256, 256);
    for (let p = 0; p < 16; p++) {
      const px = rng() * 256;
      const py = rng() * 256;
      const rad = 22 + rng() * 48;
      const pg = st.createRadialGradient(px, py, 2, px, py, rad);
      pg.addColorStop(0, rng() > 0.5 ? 'rgba(120,112,102,0.09)' : 'rgba(255,252,246,0.1)');
      pg.addColorStop(1, 'rgba(220,215,205,0)');
      st.fillStyle = pg;
      st.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 8500; i++) {
      const x = Math.floor(rng() * 256);
      const y = Math.floor(rng() * 256);
      const v = Math.floor(195 + rng() * 48);
      st.fillStyle = `rgba(${v},${v - 4},${v - 10},0.22)`;
      st.fillRect(x, y, 2, 2);
      const hv = Math.floor(85 + rng() * 88);
      stH.fillStyle = `rgb(${hv},${hv},${hv})`;
      stH.fillRect(x, y, 2, 2);
    }
  }
  const stuccoMap = track(finalizeTexture(stC, true, maxAnisotropy, 3, 2));
  const stuccoNormal = track(finalizeTexture(heightToNormalCanvas(stHC, 2.0), false, maxAnisotropy, 3, 2));

  // 5. High-Detail Curtain-Wall Skyscraper Glass Facades + Per-Window Dusk Emissive Maps (1024x1024)
  const buildGlassFacade = (seed: number, palette: 'cool' | 'warm' | 'bronze') => {
    const [gC, g] = makeCanvas(1024, 1024);
    const [hC, h] = makeCanvas(1024, 1024);
    const [rC, r] = makeCanvas(1024, 1024);
    const [mC, m] = makeCanvas(1024, 1024);
    const [eC, e] = makeCanvas(1024, 1024);
    const rng = mulberry32(seed);
    e.fillStyle = '#000000';
    e.fillRect(0, 0, 1024, 1024);

    const frameCol = palette === 'bronze' ? '#3d332c' : palette === 'warm' ? '#4a4e52' : '#2a3744';
    const spandrelCol = palette === 'bronze' ? '#2c2520' : palette === 'warm' ? '#384047' : '#1f2e3b';
    g.fillStyle = frameCol;
    g.fillRect(0, 0, 1024, 1024);
    h.fillStyle = '#e8e8e8'; // raised mullions
    h.fillRect(0, 0, 1024, 1024);
    r.fillStyle = '#181818';
    r.fillRect(0, 0, 1024, 1024);
    m.fillStyle = '#c4c4c4';
    m.fillRect(0, 0, 1024, 1024);

    const cols = 8;
    const rows = 10;
    const cw = 1024 / cols;
    const ch = 1024 / rows;

    for (let row = 0; row < rows; row++) {
      const y = row * ch;
      const spandrelH = ch * 0.25;
      g.fillStyle = spandrelCol;
      g.fillRect(0, y, 1024, spandrelH);
      h.fillStyle = '#b4b4b4';
      h.fillRect(0, y, 1024, spandrelH);
      r.fillStyle = '#686868';
      r.fillRect(0, y, 1024, spandrelH);
      m.fillStyle = '#dadada';
      m.fillRect(0, y, 1024, spandrelH);

      // Fine ventilation louver line across spandrel
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(0, y + spandrelH * 0.45, 1024, 3);

      for (let col = 0; col < cols; col++) {
        const x = col * cw;
        const paneX = x + 6;
        const paneY = y + spandrelH + 5;
        const paneW = cw - 12;
        const paneH = ch - spandrelH - 10;

        // Recessed glass pane height
        h.fillStyle = '#404040';
        h.fillRect(paneX, paneY, paneW, paneH);

        // Sky-reflected gradient + simulated interior depth (office floors, warm lights, blinds)
        const grad = g.createLinearGradient(paneX, paneY, paneX, paneY + paneH);
        const lit = rng();
        if (lit > 0.76) {
          grad.addColorStop(0, palette === 'bronze' ? '#b8a082' : palette === 'warm' ? '#a8b7c0' : '#7ea8cc');
          grad.addColorStop(0.5, palette === 'bronze' ? '#d4b78c' : '#cbd4dc');
          grad.addColorStop(1, palette === 'bronze' ? '#5c4b39' : '#3a4e60');
        } else if (lit > 0.35) {
          grad.addColorStop(0, palette === 'bronze' ? '#5f6f7a' : palette === 'warm' ? '#4a6b85' : '#3a6890');
          grad.addColorStop(0.58, palette === 'bronze' ? '#2e3a42' : '#254056');
          grad.addColorStop(1, '#14222f');
        } else {
          grad.addColorStop(0, palette === 'bronze' ? '#3d4c54' : '#2c4c68');
          grad.addColorStop(1, '#101b27');
        }
        g.fillStyle = grad;
        g.fillRect(paneX, paneY, paneW, paneH);

        // Simulated horizontal office ceiling slab reflection
        g.fillStyle = 'rgba(225, 238, 250, 0.14)';
        g.fillRect(paneX, paneY + 3, paneW, 8);

        // Occasional Venetian blind drop
        let blindDrop = 0;
        if (rng() > 0.56) {
          blindDrop = paneH * (0.22 + rng() * 0.36);
          g.fillStyle = 'rgba(220, 224, 226, 0.24)';
          g.fillRect(paneX + 2, paneY + 2, paneW - 4, blindDrop);
          for (let by = paneY + 6; by < paneY + blindDrop; by += 5) {
            g.fillStyle = 'rgba(30,38,48,0.16)';
            g.fillRect(paneX + 2, by, paneW - 4, 1);
          }
        }

        // Individual window dusk lighting (warm amber/soft cool offices — zero flat glowing walls!)
        const nightRoll = rng();
        if (nightRoll > 0.52) {
          const eg = e.createLinearGradient(paneX, paneY, paneX, paneY + paneH);
          const bright = nightRoll > 0.8 ? 1 : 0.52;
          const coolOffice = nightRoll > 0.9;
          const topCol = coolOffice
            ? `rgba(182, 218, 245, ${bright})`
            : `rgba(255, 216, 152, ${bright})`;
          const botCol = coolOffice
            ? `rgba(98, 138, 175, ${bright * 0.65})`
            : `rgba(188, 136, 76, ${bright * 0.6})`;
          eg.addColorStop(0, topCol);
          eg.addColorStop(0.6, topCol);
          eg.addColorStop(1, botCol);
          e.fillStyle = eg;
          e.fillRect(paneX + 4, paneY + 4, paneW - 8, paneH - 8);
          if (blindDrop > 0) {
            e.fillStyle = 'rgba(0,0,0,0.45)';
            e.fillRect(paneX + 4, paneY + 4, paneW - 8, blindDrop);
          }
        }

        // Crisp aluminum mullion frame
        g.strokeStyle = palette === 'bronze' ? '#7a6959' : palette === 'warm' ? '#7d8388' : '#5f7384';
        g.lineWidth = 6;
        g.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
        r.strokeStyle = '#9c9c9c';
        r.lineWidth = 6;
        r.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
        m.strokeStyle = '#e8e8e8';
        m.lineWidth = 6;
        m.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
      }
    }
    return { gC, hC, rC, mC, eC };
  };
  const coolGlass = buildGlassFacade(404, 'cool');
  const warmGlass = buildGlassFacade(409, 'warm');
  const bronzeGlass = buildGlassFacade(419, 'bronze');
  const glassMap = track(finalizeTexture(coolGlass.gC, true, maxAnisotropy));
  const glassNormal = track(finalizeTexture(heightToNormalCanvas(coolGlass.hC, 3.0), false, maxAnisotropy));
  const glassRough = track(finalizeTexture(coolGlass.rC, false, maxAnisotropy));
  const glassMetal = track(finalizeTexture(coolGlass.mC, false, maxAnisotropy));
  const glassWarmMap = track(finalizeTexture(warmGlass.gC, true, maxAnisotropy));
  const glassBronzeMap = track(finalizeTexture(bronzeGlass.gC, true, maxAnisotropy));
  const glassEmissive = track(finalizeTexture(coolGlass.eC, true, maxAnisotropy));
  const glassWarmEmissive = track(finalizeTexture(warmGlass.eC, true, maxAnisotropy));
  const glassBronzeEmissive = track(finalizeTexture(bronzeGlass.eC, true, maxAnisotropy));

  // 6. Kiln Masonry Brick with deep recessed mortar Normal & AO (512x512)
  const [brC, br] = makeCanvas(512, 512);
  const [brHC, brH] = makeCanvas(512, 512);
  const [brAO, brA] = makeCanvas(512, 512);
  {
    const rng = mulberry32(505);
    br.fillStyle = '#9b9284';
    br.fillRect(0, 0, 512, 512);
    brH.fillStyle = '#262626';
    brH.fillRect(0, 0, 512, 512);
    brA.fillStyle = '#606060';
    brA.fillRect(0, 0, 512, 512);

    const bw = 64;
    const bh = 24;
    const rows = Math.ceil(512 / bh);
    for (let r = 0; r < rows; r++) {
      const shift = r % 2 === 0 ? 0 : bw * 0.5;
      for (let c = -1; c <= 512 / bw; c++) {
        const x = c * bw + shift;
        const y = r * bh;
        const v = Math.floor((rng() - 0.5) * 32);
        const rr = Math.min(200, Math.max(85, 142 + v));
        const gg = Math.min(150, Math.max(58, 82 + Math.floor(v * 0.65)));
        const bb = Math.min(125, Math.max(44, 62 + Math.floor(v * 0.45)));
        br.fillStyle = `rgb(${rr},${gg},${bb})`;
        br.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        const hv = Math.floor(185 + (rng() - 0.5) * 40);
        brH.fillStyle = `rgb(${hv},${hv},${hv})`;
        brH.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        brA.fillStyle = '#f2f2f2';
        brA.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      }
    }
    for (let i = 0; i < 6500; i++) {
      const x = Math.floor(rng() * 512);
      const y = Math.floor(rng() * 512);
      br.fillStyle = rng() > 0.5 ? 'rgba(30,18,12,0.14)' : 'rgba(220,180,150,0.08)';
      br.fillRect(x, y, 2, 2);
    }
  }
  const brickMap = track(finalizeTexture(brC, true, maxAnisotropy));
  const brickNormal = track(finalizeTexture(heightToNormalCanvas(brHC, 3.2), false, maxAnisotropy));
  const brickAO = track(finalizeTexture(brAO, false, maxAnisotropy));

  // 7. Natural Oak / Teak Wood Planks (512x512)
  const [wdC, wd] = makeCanvas(512, 512);
  const [wdHC, wdH] = makeCanvas(512, 512);
  const [wdAO, wdA] = makeCanvas(512, 512);
  {
    const rng = mulberry32(606);
    wd.fillStyle = '#8b5f38';
    wd.fillRect(0, 0, 512, 512);
    wdH.fillStyle = '#909090';
    wdH.fillRect(0, 0, 512, 512);
    wdA.fillStyle = '#eaeaea';
    wdA.fillRect(0, 0, 512, 512);

    const planks = 8;
    const ph = 512 / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      const shift = Math.floor((rng() - 0.5) * 24);
      wd.fillStyle = `rgb(${144 + shift},${98 + Math.floor(shift * 0.78)},${58 + Math.floor(shift * 0.45)})`;
      wd.fillRect(0, y + 1, 512, ph - 2);
      for (let i = 0; i < 28; i++) {
        const gy = y + 3 + rng() * (ph - 6);
        wd.strokeStyle = rng() > 0.5 ? 'rgba(64,34,14,0.2)' : 'rgba(205,155,98,0.14)';
        wd.lineWidth = 1 + rng() * 1.4;
        wd.beginPath();
        wdH.beginPath();
        wd.moveTo(0, gy);
        wdH.moveTo(0, gy);
        for (let x = 32; x <= 512; x += 32) {
          const yy = gy + Math.sin(x * 0.02 + p) * 2.2;
          wd.lineTo(x, yy);
          wdH.lineTo(x, yy);
        }
        wd.stroke();
        wdH.strokeStyle = rng() > 0.5 ? 'rgba(70,70,70,0.35)' : 'rgba(195,195,195,0.35)';
        wdH.lineWidth = 1.2;
        wdH.stroke();
      }
      wd.fillStyle = 'rgba(38,22,10,0.58)';
      wd.fillRect(0, y, 512, 2);
      wdH.fillStyle = '#202020';
      wdH.fillRect(0, y, 512, 3);
      wdA.fillStyle = '#555555';
      wdA.fillRect(0, y, 512, 4);
    }
  }
  const woodMap = track(finalizeTexture(wdC, true, maxAnisotropy));
  const woodNormal = track(finalizeTexture(heightToNormalCanvas(wdHC, 2.2), false, maxAnisotropy));
  const woodAO = track(finalizeTexture(wdAO, false, maxAnisotropy));

  // 8. Rich Park Grass (512x512)
  const [grC, gr] = makeCanvas(512, 512);
  const [grHC, grH] = makeCanvas(512, 512);
  {
    const rng = mulberry32(707);
    gr.fillStyle = '#406533';
    gr.fillRect(0, 0, 512, 512);
    grH.fillStyle = '#808080';
    grH.fillRect(0, 0, 512, 512);

    for (let x = 0; x < 512; x += 64) {
      gr.fillStyle = (x / 64) % 2 === 0 ? 'rgba(92,134,62,0.18)' : 'rgba(42,68,32,0.16)';
      gr.fillRect(x, 0, 64, 512);
    }
    for (let i = 0; i < 18000; i++) {
      const x = Math.floor(rng() * 512);
      const y = Math.floor(rng() * 512);
      const rr = Math.floor(54 + rng() * 38);
      const gg = Math.floor(86 + rng() * 48);
      const bb = Math.floor(38 + rng() * 24);
      gr.fillStyle = `rgb(${rr},${gg},${bb})`;
      gr.fillRect(x, y, 2, 3);
      const hv = Math.floor(85 + rng() * 100);
      grH.fillStyle = `rgb(${hv},${hv},${hv})`;
      grH.fillRect(x, y, 2, 3);
    }
  }
  const grassMap = track(finalizeTexture(grC, true, maxAnisotropy));
  const grassNormal = track(finalizeTexture(heightToNormalCanvas(grHC, 1.8), false, maxAnisotropy));

  // 9. Tree Bark (256x256)
  const [bkC, bk] = makeCanvas(256, 256);
  const [bkHC, bkH] = makeCanvas(256, 256);
  {
    const rng = mulberry32(808);
    bk.fillStyle = '#4e3b2d';
    bk.fillRect(0, 0, 256, 256);
    bkH.fillStyle = '#808080';
    bkH.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 180; i++) {
      const x = rng() * 256;
      const w = 2 + rng() * 5;
      const dark = rng() > 0.45;
      bk.fillStyle = dark ? 'rgba(34,24,18,0.52)' : 'rgba(104,84,66,0.34)';
      bk.fillRect(x, 0, w, 256);
      bkH.fillStyle = dark ? 'rgba(40,40,40,0.6)' : 'rgba(195,195,195,0.5)';
      bkH.fillRect(x, 0, w, 256);
    }
  }
  const barkMap = track(finalizeTexture(bkC, true, maxAnisotropy, 1, 2));
  const barkNormal = track(finalizeTexture(heightToNormalCanvas(bkHC, 2.8), false, maxAnisotropy, 1, 2));

  // 10. Mottled Leaf Foliage Canopy Texture (256x256) — breaks up flat green balls!
  const [flC, fl] = makeCanvas(256, 256);
  const [flHC, flH] = makeCanvas(256, 256);
  {
    const rng = mulberry32(909);
    fl.fillStyle = '#385c2d';
    fl.fillRect(0, 0, 256, 256);
    flH.fillStyle = '#606060';
    flH.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i++) {
      const x = rng() * 256;
      const y = rng() * 256;
      const rad = 3 + rng() * 6;
      const shade = rng();
      if (shade > 0.65) fl.fillStyle = 'rgba(108,148,68,0.75)';
      else if (shade > 0.3) fl.fillStyle = 'rgba(66,104,48,0.8)';
      else fl.fillStyle = 'rgba(36,62,28,0.82)';
      fl.beginPath();
      fl.ellipse(x, y, rad, rad * 0.65, rng() * Math.PI, 0, Math.PI * 2);
      fl.fill();

      const hv = Math.round(90 + shade * 150);
      flH.fillStyle = `rgb(${hv},${hv},${hv})`;
      flH.beginPath();
      flH.ellipse(x, y, rad, rad * 0.65, rng() * Math.PI, 0, Math.PI * 2);
      flH.fill();
    }
  }
  const foliageMap = track(finalizeTexture(flC, true, maxAnisotropy, 2, 2));
  const foliageNormal = track(finalizeTexture(heightToNormalCanvas(flHC, 2.2), false, maxAnisotropy, 2, 2));

  // 10b. Turquoise Fountain Mosaic Tile Floor (256x256)
  const [ptC, pt] = makeCanvas(256, 256);
  {
    const rng = mulberry32(945);
    pt.fillStyle = '#1e5b6e';
    pt.fillRect(0, 0, 256, 256);
    const sz = 16;
    for (let y = 0; y < 256; y += sz) {
      for (let x = 0; x < 256; x += sz) {
        const s = rng();
        const r = Math.floor(24 + s * 28);
        const g = Math.floor(104 + s * 56);
        const b = Math.floor(134 + s * 52);
        pt.fillStyle = `rgb(${r},${g},${b})`;
        pt.fillRect(x + 1, y + 1, sz - 2, sz - 2);
      }
    }
  }
  const poolTileMap = track(finalizeTexture(ptC, true, maxAnisotropy, 5, 5));

  // 10c. Seamless Rippled Water Normal Map (256x256) for scrolling caustics/reflections
  const [wnHC, wnH] = makeCanvas(256, 256);
  {
    const img = wnH.createImageData(256, 256);
    const d = img.data;
    const tau = Math.PI * 2;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const u = (x / 256) * tau;
        const v = (y / 256) * tau;
        const h =
          Math.sin(u * 2 + v * 1) * 0.35 +
          Math.cos(u * 3 - v * 2) * 0.28 +
          Math.sin(u * 5 + v * 4) * 0.2 +
          Math.cos(v * 6 - u * 1) * 0.17;
        const val = Math.max(0, Math.min(255, Math.round((h * 0.5 + 0.5) * 255)));
        const idx = (y * 256 + x) * 4;
        d[idx] = val;
        d[idx + 1] = val;
        d[idx + 2] = val;
        d[idx + 3] = 255;
      }
    }
    wnH.putImageData(img, 0, 0);
  }
  const waterNormal = track(finalizeTexture(heightToNormalCanvas(wnHC, 2.4), false, maxAnisotropy, 3, 3));

  // 10d. Translucent Frothy Waterfall Curtain / Fountain Spray Sheet (256x256)
  const [fmC, fm] = makeCanvas(256, 256);
  {
    const rng = mulberry32(991);
    fm.clearRect(0, 0, 256, 256);
    // Feathered translucent base veil (fades out cleanly at top edge for natural mist tip)
    const vg = fm.createLinearGradient(0, 0, 0, 256);
    vg.addColorStop(0.0, 'rgba(244,251,255,0.0)');
    vg.addColorStop(0.18, 'rgba(225,246,255,0.58)');
    vg.addColorStop(0.58, 'rgba(202,238,252,0.44)');
    vg.addColorStop(0.88, 'rgba(240,250,255,0.78)');
    vg.addColorStop(1.0, 'rgba(255,255,255,0.18)');
    fm.fillStyle = vg;
    fm.fillRect(0, 0, 256, 256);
    // Vertical aerated streaming ribbons
    for (let i = 0; i < 68; i++) {
      const x = rng() * 256;
      const w = 1.5 + rng() * 5;
      const a = 0.2 + rng() * 0.42;
      const rg = fm.createLinearGradient(0, 0, 0, 256);
      rg.addColorStop(0, 'rgba(255,255,255,0)');
      rg.addColorStop(0.22, `rgba(255,255,255,${a})`);
      rg.addColorStop(0.85, `rgba(255,255,255,${a * 0.9})`);
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      fm.fillStyle = rg;
      fm.fillRect(x, 0, w, 256);
    }
    // Fine sparkling bubbles
    for (let i = 0; i < 280; i++) {
      const x = rng() * 256;
      const y = 18 + rng() * 220;
      const r = 0.8 + rng() * 2.2;
      fm.fillStyle = `rgba(255,255,255,${0.18 + rng() * 0.42})`;
      fm.beginPath();
      fm.arc(x, y, r, 0, Math.PI * 2);
      fm.fill();
    }
  }
  const foamMap = track(finalizeTexture(fmC, true, maxAnisotropy, 3, 1));

  // 11. Soft Radial Contact Shadow Disc (128x128)
  const [csC, cs] = makeCanvas(128, 128);
  {
    const g = cs.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(10, 14, 20, 0.56)');
    g.addColorStop(0.55, 'rgba(10, 14, 20, 0.25)');
    g.addColorStop(1, 'rgba(10, 14, 20, 0.0)');
    cs.fillStyle = g;
    cs.fillRect(0, 0, 128, 128);
  }
  const contactShadow = new THREE.CanvasTexture(csC);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;
  created.push(contactShadow);

  return {
    asphaltMap,
    asphaltNormal,
    asphaltRough,
    sidewalkMap,
    sidewalkNormal,
    sidewalkAO,
    sidewalkRough,
    promenadeMap,
    promenadeNormal,
    promenadeAO,
    graniteMap,
    graniteNormal,
    concreteMap,
    concreteNormal,
    concreteAO,
    stuccoMap,
    stuccoNormal,
    glassMap,
    glassNormal,
    glassRough,
    glassMetal,
    glassWarmMap,
    glassBronzeMap,
    glassEmissive,
    glassWarmEmissive,
    glassBronzeEmissive,
    brickMap,
    brickNormal,
    brickAO,
    woodMap,
    woodNormal,
    woodAO,
    grassMap,
    grassNormal,
    barkMap,
    barkNormal,
    foliageMap,
    foliageNormal,
    poolTileMap,
    waterNormal,
    foamMap,
    contactShadow,
    dispose: () => {
      for (const tex of created) tex.dispose();
    },
  };
}

/** Synthesizes crisp retail signboard textures so shops have authentic street identity. */
export function createSignTexture(
  title: string,
  subtitle: string,
  bgHex: string,
  fgHex: string,
  accentHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = accentHex;
  ctx.fillRect(28, 34, 8, 60);

  ctx.fillStyle = fgHex;
  ctx.font = '700 42px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 54, 54);

  ctx.fillStyle = accentHex;
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(subtitle.toUpperCase(), 56, 90);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/** Synthesizes crisp traffic/street sign textures (STOP, ONE WAY, District blades). */
export function createRoadSignTexture(
  label: string,
  bgHex: string,
  fgHex: string,
  borderHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = fgHex;
  ctx.font = '700 32px "Barlow Condensed", "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 49);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}
