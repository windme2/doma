import * as THREE from "three";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

/** Fine random grain, used as a bump map for leather. */
export function grainTexture() {
  const [c, ctx] = canvas(256, 256);
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.random() * 90;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // soften into pores rather than pixels
  ctx.globalAlpha = 0.5;
  ctx.filter = "blur(1px)";
  ctx.drawImage(c, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Micro-bead-blasted anodised aluminium with subtle concentric lathe rings.
 * Kept in a high, narrow luminance range (210..248) so roughnessMap stays satin-matte
 * rather than dropping into mirror gloss.
 */
export function latheMarksTexture() {
  const W = 256;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const ring = 224 + (Math.random() - 0.5) * 20;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const blast = (Math.random() - 0.5) * 16;
      const v = Math.max(200, Math.min(252, Math.round(ring + blast)));
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Fine interlocking warp-and-weft woven scrim for the acoustic mesh.
 * Returns a colour/albedo map, high-frequency weave bump map, and roughness map.
 */
export function meshTexture() {
  const S = 512;
  const [cMap, ctxMap] = canvas(S, S);
  const [cBump, ctxBump] = canvas(S, S);
  const imgMap = ctxMap.createImageData(S, S);
  const imgBump = ctxBump.createImageData(S, S);

  // 16x16 threads per tile -> 32px per thread pair
  const period = 32;
  const half = period / 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      const u = (x % half) / half; // 0..1 across one warp thread cell
      const v = (y % half) / half; // 0..1 across one weft thread cell
      const gx = Math.floor(x / half);
      const gy = Math.floor(y / half);

      // Distance from centre of warp (vertical) and weft (horizontal) yarn
      const dx = Math.abs(u - 0.5) * 2; // 0 at thread centre, 1 at gap
      const dy = Math.abs(v - 0.5) * 2;
      const yarnW = 0.76; // thread width fraction; remainder is open acoustic pore

      const onWarp = dx < yarnW;
      const onWeft = dy < yarnW;
      const warpProfile = onWarp ? Math.sqrt(Math.max(0, 1 - (dx / yarnW) ** 2)) : 0;
      const weftProfile = onWeft ? Math.sqrt(Math.max(0, 1 - (dy / yarnW) ** 2)) : 0;

      // Plain weave: warp goes over weft when (gx + gy) is even
      const warpOver = (gx + gy) % 2 === 0;
      // Smooth wave along the yarn length as it crests over and dips under
      const warpWave = Math.cos(((y % period) / period) * Math.PI * 2) * (gx % 2 === 0 ? 1 : -1);
      const weftWave = Math.cos(((x % period) / period) * Math.PI * 2) * (gy % 2 === 0 ? 1 : -1);

      let h = 0;
      let shade = 14; // deep dark pore between threads
      if (onWarp && onWeft) {
        if (warpOver) {
          h = 0.55 + warpProfile * 0.35 + warpWave * 0.1;
          shade = 44 + warpProfile * 58 + warpWave * 16;
        } else {
          h = 0.55 + weftProfile * 0.35 + weftWave * 0.1;
          shade = 40 + weftProfile * 52 + weftWave * 16;
        }
      } else if (onWarp) {
        h = 0.25 + warpProfile * 0.45 + warpWave * 0.12;
        shade = 30 + warpProfile * 50 + warpWave * 14;
      } else if (onWeft) {
        h = 0.25 + weftProfile * 0.45 + weftWave * 0.12;
        shade = 28 + weftProfile * 46 + weftWave * 14;
      }

      // Subtle larger honeycomb acoustic support grid behind the fine weave
      const hx = (x / S) * 6;
      const hy = (y / S) * 6;
      const hex = Math.abs(Math.sin(hx * Math.PI) * Math.sin(hy * Math.PI));
      if (!onWarp && !onWeft) {
        shade = 8 + hex * 10;
        h = hex * 0.08;
      }

      const cVal = Math.max(0, Math.min(255, Math.round(shade)));
      const bVal = Math.max(0, Math.min(255, Math.round(h * 255)));

      imgMap.data[idx] = Math.round(cVal * 0.96);
      imgMap.data[idx + 1] = Math.round(cVal * 0.98);
      imgMap.data[idx + 2] = Math.min(255, Math.round(cVal * 1.05));
      imgMap.data[idx + 3] = 255;

      imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bVal;
      imgBump.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  ctxBump.putImageData(imgBump, 0, 0);

  const map = new THREE.CanvasTexture(cMap);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 14);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const bump = new THREE.CanvasTexture(cBump);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(14, 14);
  bump.anisotropy = 8;

  return { map, bump };
}

/* ------------------------------------------------------------------ */
/* Wear, leather and print                                             */
/* ------------------------------------------------------------------ */

/** Seeded random so the "wear" lands in the same place on every load. */
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Roughness for the touch cap: the lathe rings, plus the things a cap
 * picks up in a week of use. Oily smudges read glossier (darker here),
 * hairline scratches read rougher (lighter). Kept faint on purpose.
 */
export function capWearTexture() {
  const W = 512;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const r = rng(7);
  for (let y = 0; y < H; y++) {
    const v = 216 + r() * 32;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, W, 1);
  }
  // smudges: very faint satin variation (kept high so it never turns mirror-glossy)
  for (let i = 0; i < 6; i++) {
    const x = r() * W;
    const y = H * (0.25 + r() * 0.6);
    const rad = 40 + r() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, "rgba(185,185,185,0.16)");
    g.addColorStop(1, "rgba(185,185,185,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // hairline scratches
  for (let i = 0; i < 18; i++) {
    const x = r() * W;
    const y = r() * H;
    const len = 20 + r() * 80;
    const a = r() * Math.PI;
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + r() * 0.16})`;
    ctx.lineWidth = 0.5 + r() * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + 6, y + Math.sin(a) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Soft, silky micro-pore lambskin / protein-leather bump map for the memory-foam
 * ear cushions. Filtered and kept in a gentle dynamic range so specular highlights
 * roll across the plush foam bolster without harsh noise or pixel grit.
 */
export function cushionBumpTexture(pleats: [number, number][]) {
  const W = 1024;
  const H = 512;
  const [c, ctx] = canvas(W, H);
  const r = rng(11);
  const img = ctx.createImageData(W, H);

  // Soft pebble leather cells interpolated smoothly
  const CW = 192;
  const CH = 96;
  const coarse = new Float32Array(CW * CH);
  for (let i = 0; i < coarse.length; i++) coarse[i] = r();
  const sampleCoarse = (u: number, v: number) => {
    const fx = (((u % 1) + 1) % 1) * CW;
    const fy = (((v % 1) + 1) % 1) * CH;
    const x0 = Math.floor(fx) % CW;
    const y0 = Math.floor(fy) % CH;
    const x1 = (x0 + 1) % CW;
    const y1 = (y0 + 1) % CH;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = coarse[y0 * CW + x0] * (1 - sx) + coarse[y0 * CW + x1] * sx;
    const b = coarse[y1 * CW + x0] * (1 - sx) + coarse[y1 * CW + x1] * sx;
    return a * (1 - sy) + b * sy;
  };

  // Gentle organic leather gathering along the inner tuck only
  const fold = new Float32Array(W);
  const n = 28;
  const phase = Array.from({ length: n }, () => r());
  const amp = Array.from({ length: n }, () => 0.4 + r() * 0.6);
  for (let x = 0; x < W; x++) {
    const u = (x / W) * n;
    const i = Math.floor(u);
    const f = u - i;
    const s = Math.sin(f * Math.PI + phase[i % n] * 0.4);
    fold[x] = s * s * amp[i % n];
  }

  for (let y = 0; y < H; y++) {
    const v = 1 - y / H;
    let m = 0;
    for (const [a, b] of pleats) {
      if (v > a && v < b) {
        const s = Math.sin(((v - a) / (b - a)) * Math.PI);
        m = Math.max(m, s * s);
      }
    }

    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const uNorm = x / W;
      const pebble = sampleCoarse(uNorm * 4, v * 2);
      const fine = 122 + (r() - 0.5) * 18;
      const val = Math.max(90, Math.min(185, fine + (pebble - 0.5) * 24 + fold[x] * m * 22));
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Multi-pass soft blur so pores read as supple leather rather than sharp pixels
  ctx.globalAlpha = 0.65;
  ctx.filter = "blur(1.4px)";
  ctx.drawImage(c, 0, 0);
  ctx.filter = "none";
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Detailed circular PCB texture set (albedo map, bump map, roughness)
 * with copper traces under solder mask, gold ENIG pads, micro-vias, and silkscreen.
 */
export function pcbTextures() {
  const S = 1024;
  const [cMap, ctx] = canvas(S, S);
  const [cBump, ctxB] = canvas(S, S);
  const [cRough, ctxR] = canvas(S, S);
  const cx = S / 2;
  const cy = S / 2;

  // 1. Base FR-4 dark emerald solder mask
  ctx.fillStyle = "#0b352d";
  ctx.fillRect(0, 0, S, S);
  ctxB.fillStyle = "#707070";
  ctxB.fillRect(0, 0, S, S);
  ctxR.fillStyle = "#888888";
  ctxR.fillRect(0, 0, S, S);

  // Subtle cross-hatched copper ground plane under the solder mask
  ctx.strokeStyle = "rgba(24, 96, 80, 0.32)";
  ctx.lineWidth = 1.5;
  for (let i = -S; i < S * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - S, S);
    ctx.stroke();
  }

  // Solid copper pour zones under solder mask
  ctx.fillStyle = "#11473c";
  ctx.beginPath();
  ctx.arc(cx, cy, S * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0b352d";
  ctx.beginPath();
  ctx.arc(cx, cy, S * 0.36, 0, Math.PI * 2);
  ctx.fill();

  // 2. Copper trace routing (45-degree Manhattan & radial buses)
  const r = rng(42);
  const drawTrace = (pts: [number, number][], w = 3.5) => {
    for (const [target, color, width] of [
      [ctx, "#1b6b5a", w],
      [ctxB, "#9a9a9a", w + 1],
      [ctxR, "#686868", w],
    ] as const) {
      target.strokeStyle = color;
      target.lineWidth = width;
      target.lineCap = "round";
      target.lineJoin = "round";
      target.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? target.moveTo(x, y) : target.lineTo(x, y)));
      target.stroke();
    }
  };

  // Bus traces radiating from the central SoC area
  const socX = cx + 70;
  const socY = cy - 175;
  for (let i = -9; i <= 9; i++) {
    const ox = socX + i * 7;
    const oy = socY;
    const kneeY = oy + 65 + Math.abs(i) * 8;
    const endX = cx + i * 24;
    const endY = cy + 160 + (i % 3) * 35;
    drawTrace(
      [
        [ox, oy],
        [ox, kneeY],
        [endX, kneeY + Math.abs(endX - ox) * 0.7],
        [endX, endY],
      ],
      2.6,
    );
  }
  // Horizontal bus between RF shield (left) and SoC (right)
  for (let i = -7; i <= 7; i++) {
    const y0 = socY + i * 6.5;
    const x1 = cx - 180;
    const y1 = cy - 155 + i * 9;
    drawTrace(
      [
        [socX - 45, y0],
        [cx - 35, y0],
        [x1 + 45, y1],
        [x1, y1],
      ],
      2.4,
    );
  }
  // Radial curved perimeter power & ANC mic traces
  for (let k = 0; k < 6; k++) {
    const rad = S * (0.37 + k * 0.015);
    const a0 = 0.2 + k * 0.45;
    const a1 = a0 + 1.4 + r() * 1.1;
    for (const [target, color, width] of [
      [ctx, "#1b6b5a", 3.2],
      [ctxB, "#989898", 4],
    ] as const) {
      target.strokeStyle = color;
      target.lineWidth = width;
      target.beginPath();
      target.arc(cx, cy, rad, a0, a1);
      target.stroke();
    }
  }

  // 3. Exposed ENIG Gold Pads, Vias, and Edge Grounding Ring
  const drawVia = (x: number, y: number, rad = 6) => {
    ctx.fillStyle = "#e3b64c";
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctxB.fillStyle = "#c8c8c8";
    ctxB.beginPath();
    ctxB.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctxR.fillStyle = "#282828";
    ctxR.beginPath();
    ctxR.arc(x, y, rad, 0, Math.PI * 2);
    ctxR.fill();
    // Drilled hole
    ctx.fillStyle = "#050b09";
    ctx.beginPath();
    ctx.arc(x, y, rad * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctxB.fillStyle = "#101010";
    ctxB.beginPath();
    ctxB.arc(x, y, rad * 0.46, 0, Math.PI * 2);
    ctxB.fill();
    ctxR.fillStyle = "#e0e0e0";
    ctxR.beginPath();
    ctxR.arc(x, y, rad * 0.46, 0, Math.PI * 2);
    ctxR.fill();
  };

  const drawGoldPad = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = "#eab949";
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctxB.fillStyle = "#d0d0d0";
    ctxB.fillRect(x - w / 2, y - h / 2, w, h);
    ctxR.fillStyle = "#252525";
    ctxR.fillRect(x - w / 2, y - h / 2, w, h);
  };

  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const vx = cx + Math.cos(a) * (S * 0.458);
    const vy = cy + Math.sin(a) * (S * 0.458);
    drawVia(vx, vy, 5.5);
  }
  ctx.strokeStyle = "#e3b64c";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, S * 0.482, 0, Math.PI * 2);
  ctx.stroke();

  const screwCoords: [number, number][] = [
    [0, 0.58],
    [0.42, -0.5],
    [-0.42, -0.5],
  ];
  for (const [sz, sy] of screwCoords) {
    const sx = cx + (sz / 0.7) * (S * 0.5);
    const syPx = cy - (sy / 0.7) * (S * 0.5);
    drawVia(sx, syPx, 28);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      drawVia(sx + Math.cos(a) * 21, syPx + Math.sin(a) * 21, 3.2);
    }
  }

  const qfnHalf = 52;
  for (let p = -5; p <= 5; p++) {
    const off = p * 8.2;
    drawGoldPad(socX + off, socY - qfnHalf, 4.5, 11);
    drawGoldPad(socX + off, socY + qfnHalf, 4.5, 11);
    drawGoldPad(socX - qfnHalf, socY + off, 11, 4.5);
    drawGoldPad(socX + qfnHalf, socY + off, 11, 4.5);
  }

  for (let i = 0; i < 75; i++) {
    const a = r() * Math.PI * 2;
    const rad = (0.12 + r() * 0.31) * S;
    const vx = cx + Math.cos(a) * rad;
    const vy = cy + Math.sin(a) * rad;
    if (i % 5 === 0) {
      ctx.fillStyle = "#ecc054";
      ctx.beginPath();
      ctx.arc(vx, vy, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctxR.fillStyle = "#222222";
      ctxR.beginPath();
      ctxR.arc(vx, vy, 7.5, 0, Math.PI * 2);
      ctxR.fill();
    } else {
      drawVia(vx, vy, 4.8);
    }
  }

  // 4. White Silkscreen markings & component outlines
  ctx.strokeStyle = "rgba(235, 242, 238, 0.85)";
  ctx.fillStyle = "rgba(235, 242, 238, 0.9)";
  ctx.lineWidth = 2;
  ctx.strokeRect(socX - 60, socY - 60, 120, 120);
  ctx.strokeRect(cx - 185, cy - 220, 145, 115);

  ctx.font = '700 18px "Instrument Sans Variable", system-ui, sans-serif';
  ctx.textAlign = "left";
  ctx.fillText("DOMA · DM1-DSP-REV3.2", cx - 195, cy - 245);
  ctx.font = '600 13px "Instrument Sans Variable", system-ui, sans-serif';
  ctx.fillText("U1 ANC/BT5.4", socX - 48, socY - 68);
  ctx.fillText("RF-SHIELD", cx - 178, cy - 228);
  ctx.fillText("J1 DRV-FPC", cx - 225, cy - 45);
  ctx.fillText("BAT+  3.87V  BAT-", cx - 65, cy + 285);
  for (let t = 1; t <= 6; t++) {
    ctx.fillText(`TP${t}`, cx - 230 + t * 65, cy + 250);
  }

  const map = new THREE.CanvasTexture(cMap);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const bump = new THREE.CanvasTexture(cBump);
  bump.anisotropy = 8;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.anisotropy = 8;

  return { map, bump, roughness };
}

/** One stitch per repeat along U: a dash with a gap. Used as an alpha map. */
export function stitchTexture(repeat: number) {
  const [c, ctx] = canvas(64, 16);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 64, 16);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(6, 3, 40, 10, 5);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(repeat, 1);
  return t;
}

type TextLine = { text: string; size: number; weight?: number; display?: boolean; gap?: number; track?: number };

/**
 * White-on-black text, for alpha maps (engraving, pad print) or, with
 * `paper`, a printed label. Redrawn once the web fonts are ready so the
 * first frame never bakes in a fallback face.
 */
export function textTexture(
  w: number,
  h: number,
  lines: TextLine[],
  opts: { paper?: string; ink?: string; extra?: (ctx: CanvasRenderingContext2D) => void } = {},
) {
  const [c, ctx] = canvas(w, h);
  const draw = () => {
    ctx.fillStyle = opts.paper ?? "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = opts.ink ?? "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const total = lines.reduce((s, l) => s + l.size + (l.gap ?? 0), 0);
    let y = h / 2 - total / 2;
    for (const l of lines) {
      y += (l.gap ?? 0) + l.size / 2;
      const family = l.display ? '"Anybody Variable", "Arial Black", sans-serif' : '"Instrument Sans Variable", system-ui, sans-serif';
      ctx.font = `${l.weight ?? 600} ${l.size}px ${family}`;
      (ctx as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = l.display ? "ultra-expanded" : "normal";
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${l.track ?? 0}px`;
      ctx.fillText(l.text, w / 2, y);
      y += l.size / 2;
    }
    opts.extra?.(ctx);
  };
  draw();
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = opts.paper ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  document.fonts?.ready.then(() => {
    draw();
    t.needsUpdate = true;
  });
  return t;
}
