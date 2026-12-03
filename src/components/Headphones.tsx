"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import gsap from "gsap";
import type { Colorway } from "@/lib/colorways";
import { drag, rig } from "@/lib/rig";
import { PART_INDEX, layerT, live, useSelectedPart, type PartId } from "@/lib/parts";
import { playClick } from "@/lib/sfx";
import {
  capWearTexture,
  cushionBumpTexture,
  grainTexture,
  latheMarksTexture,
  meshTexture,
  pcbTextures,
  stitchTexture,
  textTexture,
} from "@/lib/textures";

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

const CUP_X = 1.55; // distance of each cup centre from the middle
const YOKE_X = 0.1; // yoke plane, in cup-local space
const YOKE_R = 1.11; // fork radius; the pivots sit on this circle
const BAND_END_Y = 1.74;
const PAD_RX = CUP_X + YOKE_X - 0.1;
const PAD_RY = 1.12;
const PAD_W = 2.7; // the headband pad is a tube squashed this much along Z

const v2 = (pts: [number, number][]) => pts.map(([r, y]) => new THREE.Vector2(r, y));

/** Smooths a coarse lathe profile so highlights roll instead of faceting. */
function smoothProfile(pts: [number, number][], n = 48) {
  return new THREE.SplineCurve(v2(pts)).getPoints(n);
}

/** Outward normal of a 2D profile at index i, pointing away from `inside`. */
function profileNormal(pts: THREE.Vector2[], i: number, inside: THREE.Vector2) {
  const a = pts[Math.max(0, i - 1)];
  const b = pts[Math.min(pts.length - 1, i + 1)];
  const n = new THREE.Vector2(b.y - a.y, -(b.x - a.x)).normalize();
  if (n.dot(pts[i].clone().sub(inside)) < 0) n.negate();
  return n;
}

/**
 * A thin band lifted a hair off part of a lathe profile. Rendered in
 * polished metal it reads as the diamond-cut chamfer on a machined edge.
 */
function chamferLathe(pts: THREE.Vector2[], keep: (p: THREE.Vector2) => boolean, inside: THREE.Vector2, lift = 0.0025) {
  const band: THREE.Vector2[] = [];
  pts.forEach((p, i) => {
    if (keep(p)) band.push(p.clone().add(profileNormal(pts, i, inside).multiplyScalar(lift)));
  });
  return new THREE.LatheGeometry(band, 128);
}

class ArcCurve3 extends THREE.Curve<THREE.Vector3> {
  constructor(
    private rx: number,
    private ry: number,
    private a0: number,
    private a1: number,
    private cy: number,
    private z = 0,
  ) {
    super();
  }
  getPoint(t: number, target = new THREE.Vector3()) {
    const a = this.a0 + (this.a1 - this.a0) * t;
    return target.set(Math.cos(a) * this.rx, this.cy + Math.sin(a) * this.ry, this.z);
  }
}

/**
 * Plump, rounded memory-foam bolster cross-section:
 * inner cavity lip -> inwardly curved inner wall -> plush domed crown ->
 * full rounded outer bolster -> tucked piping channel at the housing rim.
 */
const CUSHION_PROFILE: [number, number][] = [
  [0.49, 0.01],
  [0.44, 0.09],
  [0.415, 0.21],
  [0.43, 0.34],
  [0.495, 0.435],
  [0.6, 0.482],
  [0.725, 0.495],
  [0.85, 0.472],
  [0.945, 0.405],
  [0.992, 0.29],
  [0.995, 0.16],
  [0.968, 0.055],
  [0.935, 0.008],
  [0.89, -0.012],
  [0.68, -0.012],
];
/** V ranges of the cushion that get subtle inner gathering pleats. */
const CUSHION_PLEATS: [number, number][] = [
  [0.02, 0.22],
  [0.74, 0.9],
];

function useGeometries() {
  return useMemo(() => {
    const housingPts = smoothProfile([
      [0.86, -0.2],
      [0.955, -0.225],
      [1.0, -0.15],
      [1.0, 0.0],
      [1.0, 0.16],
      [0.975, 0.27],
      [0.9, 0.345],
      [0.8, 0.385],
      [0.755, 0.39],
    ]);
    const housing = new THREE.LatheGeometry(housingPts, 192);
    const capPts = smoothProfile(
      [
        [0.0001, 0.435],
        [0.25, 0.434],
        [0.5, 0.428],
        [0.68, 0.412],
        [0.735, 0.392],
        [0.74, 0.36],
      ],
      48,
    );
    const cap = new THREE.LatheGeometry(capPts, 192);
    const hollow = new THREE.Vector2(0.5, 0.05);
    const chamfers = [
      // outer shoulder of the housing, where it turns towards the cap
      chamferLathe(housingPts, (p) => p.y > 0.285 && p.y < 0.335 && p.x > 0.88, hollow),
      // rim on the cushion side
      chamferLathe(housingPts, (p) => p.y < -0.17 && p.y > -0.222 && p.x > 0.94, hollow),
      // edge of the touch cap
      chamferLathe(capPts, (p) => p.x > 0.69 && p.x < 0.737 && p.y > 0.385, new THREE.Vector2(0.3, 0.2)),
    ];

    const driver = new THREE.LatheGeometry(
      smoothProfile(
        [
          [0.0001, 0.1],
          [0.1, 0.092],
          [0.19, 0.06],
          [0.23, 0.02],
          [0.26, 0.012],
          [0.4, 0.05],
          [0.47, 0.062],
          [0.51, 0.085],
          [0.55, 0.085],
          [0.585, 0.05],
          [0.6, 0.03],
        ],
        60,
      ),
      96,
    );

    // Cushion: a plump, smoothly rounded memory-foam bolster turned round the cup axis.
    const loop = new THREE.CatmullRomCurve3(
      CUSHION_PROFILE.map(([r, y]) => new THREE.Vector3(r, y, 0)),
      true,
      "centripetal",
    );
    const cushionPts = loop.getSpacedPoints(140).map((p) => new THREE.Vector2(p.x, p.y));
    const cushion = new THREE.LatheGeometry(cushionPts, 192);
    cushion.computeVertexNormals();

    // Gently domed, taut acoustic mesh scrim with planar radial UVs (no polar pinch)
    const meshDomePts = smoothProfile(
      [
        [0.0001, 0.022],
        [0.18, 0.02],
        [0.36, 0.014],
        [0.52, 0.006],
        [0.605, 0.0],
      ],
      28,
    );
    const meshDome = new THREE.LatheGeometry(meshDomePts, 96);
    const mPos = meshDome.attributes.position as THREE.BufferAttribute;
    const mUv = meshDome.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < mPos.count; i++) {
      const mx = mPos.getX(i);
      const mz = mPos.getZ(i);
      mUv.setXY(i, mx / 1.22 + 0.5, mz / 1.22 + 0.5);
    }

    // Circular FR-4 PCB with planar UVs on its top & bottom faces so traces align 1:1
    const pcb = new THREE.CylinderGeometry(0.7, 0.7, 0.028, 96);
    const pPos = pcb.attributes.position as THREE.BufferAttribute;
    const pUv = pcb.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i);
      const pz = pPos.getZ(i);
      pUv.setXY(i, pz / 1.4 + 0.5, px / 1.4 + 0.5);
    }

    // Seams sit where the ear face meets each wall.
    const centre = new THREE.Vector2(0.72, 0.22);
    const seamAt = (target: [number, number]) => {
      let best = 0;
      cushionPts.forEach((p, i) => {
        if (p.distanceTo(new THREE.Vector2(...target)) < cushionPts[best].distanceTo(new THREE.Vector2(...target))) best = i;
      });
      const p = cushionPts[best].clone().add(profileNormal(cushionPts, best, centre).multiplyScalar(0.004));
      return { r: p.x, y: p.y };
    };
    const seams = [seamAt([0.93, 0.41]), seamAt([0.5, 0.41])];

    // Headband: wider over the crown, narrowing into the sliders.
    const band = new THREE.TubeGeometry(new ArcCurve3(CUP_X + YOKE_X, 1.22, 0, Math.PI, BAND_END_Y), 120, 0.07, 20);
    const pos = band.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i) - BAND_END_Y;
      const crown = Math.max(0, Math.sin(Math.atan2(y, x)));
      pos.setZ(i, pos.getZ(i) * (2.5 + 1.15 * crown));
    }
    band.computeVertexNormals();

    const pad = new THREE.TubeGeometry(new ArcCurve3(PAD_RX, PAD_RY, Math.PI * 0.2, Math.PI * 0.8, BAND_END_Y), 90, 0.085, 20);
    // Two rows of stitching on the underside of the pad.
    const zEdge = 0.085 * PAD_W * 0.83;
    const drop = 0.085 * Math.sqrt(1 - 0.83 * 0.83) + 0.003;
    const stitches = [1, -1].map(
      (s) =>
        new THREE.TubeGeometry(
          new ArcCurve3(PAD_RX - drop, PAD_RY - drop, Math.PI * 0.21, Math.PI * 0.79, BAND_END_Y, s * zEdge),
          120,
          0.005,
          6,
        ),
    );

    return { housing, cap, chamfers, driver, cushion, meshDome, pcb, seams, band, pad, stitches };
  }, []);
}

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

const BARE_ALU = new THREE.Color("#e2e5e9");
const DARK_ETCH = new THREE.Color("#15181d");
const isLightShell = (shell: string) => {
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(shell).getHSL(hsl);
  return hsl.l > 0.6;
};
const chamferColour = (shell: string) =>
  isLightShell(shell) ? new THREE.Color("#ffffff") : new THREE.Color(shell).lerp(BARE_ALU, 0.32);
const logoColour = (shell: string) =>
  isLightShell(shell) ? DARK_ETCH.clone() : new THREE.Color(shell).lerp(BARE_ALU, 0.42);
const printColour = (shell: string) =>
  isLightShell(shell) ? new THREE.Color("#1e2229") : new THREE.Color("#cfd3d8");
const threadColour = (leather: string) => new THREE.Color(leather).lerp(new THREE.Color("#9a9a96"), 0.28);

/**
 * The procedural textures are the slow part of building a material set (canvas
 * pixel loops). Both sets (the shown one and the one that fades) use the same
 * images, so each is drawn once per page load and shared.
 */
const textureCache = new Map<string, unknown>();
function sharedTexture<T>(key: string, make: () => T): T {
  if (!textureCache.has(key)) textureCache.set(key, make());
  return textureCache.get(key) as T;
}

function useMaterials(colorway: Colorway) {
  const mats = useMemo(() => {
    const grain = sharedTexture("grain", grainTexture);
    grain.repeat.set(10, 3);
    const marks = sharedTexture("marks", latheMarksTexture);
    const perf = sharedTexture("mesh", meshTexture);

    // Bead-blasted anodised aluminium: satin-matte metallic sheen without plastic clearcoat or polygon faceting.
    const shell = new THREE.MeshPhysicalMaterial({
      color: colorway.shell,
      metalness: 0.85,
      roughness: 0.48,
      roughnessMap: marks,
      bumpMap: marks,
      bumpScale: 0.035,
      anisotropy: 0.14,
      clearcoat: 0,
      side: THREE.DoubleSide,
    });
    const cap = shell.clone();
    const wear = sharedTexture("wear", capWearTexture);
    cap.roughnessMap = wear;
    cap.bumpMap = wear;
    cap.roughness = 0.44;
    cap.bumpScale = 0.045;
    cap.anisotropy = 0.2;

    // Bare metal exposed by the chamfer cut: satin-polished edge.
    const chamfer = new THREE.MeshPhysicalMaterial({
      color: chamferColour(colorway.shell),
      metalness: 0.96,
      roughness: 0.28,
      anisotropy: 0.15,
      side: THREE.DoubleSide,
    });

    const leatherSheen = (c: string) => new THREE.Color(c).lerp(new THREE.Color("#cfd5df"), 0.24);
    const leather = new THREE.MeshPhysicalMaterial({
      color: colorway.leather,
      roughness: 0.72,
      metalness: 0,
      sheen: 0.34,
      sheenRoughness: 0.62,
      sheenColor: leatherSheen(colorway.leather),
      bumpMap: grain,
      bumpScale: 0.08,
      side: THREE.DoubleSide,
    });
    const cushion = leather.clone();
    const cBump = sharedTexture("cushion", () => cushionBumpTexture(CUSHION_PLEATS));
    cushion.bumpMap = cBump;
    cushion.bumpScale = 0.1;
    cushion.roughness = 0.74;
    cushion.sheen = 0.38;
    cushion.sheenRoughness = 0.58;

    const thread = (repeat: number) =>
      new THREE.MeshStandardMaterial({
        color: threadColour(colorway.leather),
        roughness: 0.85,
        alphaMap: stitchTexture(repeat),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      });
    const seamThread = thread(150);
    const padThread = thread(90);

    const steel = new THREE.MeshPhysicalMaterial({ color: "#cfd3d8", metalness: 0.94, roughness: 0.34 });
    const gold = new THREE.MeshPhysicalMaterial({ color: "#e0b34c", metalness: 0.95, roughness: 0.26 });
    const chip = new THREE.MeshPhysicalMaterial({ color: "#16181c", roughness: 0.62, metalness: 0.05 });
    const plastic = new THREE.MeshPhysicalMaterial({
      color: "#18191c",
      roughness: 0.76,
      metalness: 0.04,
      bumpMap: grain,
      bumpScale: 0.08,
    });
    const hole = new THREE.MeshStandardMaterial({ color: "#050506", roughness: 0.95 });
    const mesh = new THREE.MeshPhysicalMaterial({
      color: "#c8cdd4",
      map: perf.map,
      roughness: 0.78,
      metalness: 0.14,
      bumpMap: perf.bump,
      bumpScale: 0.24,
      sheen: 0.2,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color("#7f8690"),
      side: THREE.DoubleSide,
    });
    const diaphragm = new THREE.MeshPhysicalMaterial({
      color: "#aeb6bf",
      metalness: 0.92,
      roughness: 0.28,
      clearcoat: 0.4,
      clearcoatRoughness: 0.25,
      iridescence: 0.45,
      iridescenceIOR: 1.5,
      side: THREE.DoubleSide,
    });
    const copper = new THREE.MeshPhysicalMaterial({ color: "#c0763a", metalness: 0.95, roughness: 0.36 });
    const pcbTex = sharedTexture("pcb", pcbTextures);
    const board = new THREE.MeshPhysicalMaterial({
      color: "#ffffff",
      map: pcbTex.map,
      bumpMap: pcbTex.bump,
      bumpScale: 0.04,
      roughnessMap: pcbTex.roughness,
      roughness: 0.72,
      metalness: 0.16,
      clearcoat: 0.06,
      clearcoatRoughness: 0.45,
    });
    const kapton = new THREE.MeshPhysicalMaterial({
      color: "#c8821c",
      roughness: 0.3,
      clearcoat: 1,
      transmission: 0.2,
      thickness: 0.01,
      side: THREE.DoubleSide,
    });
    const light = new THREE.MeshStandardMaterial({
      color: "#111",
      emissive: new THREE.Color(colorway.accent),
      emissiveIntensity: 2.2,
      toneMapped: false,
    });

    // Engraved wordmark on the cap: dark laser-etched on light shells, bright cut on dark shells.
    const logo = new THREE.MeshPhysicalMaterial({
      color: logoColour(colorway.shell),
      metalness: 0.85,
      roughness: 0.28,
      alphaMap: textTexture(512, 512, [{ text: "DOMA", size: 62, weight: 800, display: true, track: 4 }]),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    // Pad print on the inside of each slider and on the scrim under each cushion.
    const print = (side: "L" | "R", small: string, w = 256, h = 320) =>
      new THREE.MeshStandardMaterial({
        color: printColour(colorway.shell),
        roughness: 0.65,
        alphaMap: textTexture(w, h, [
          { text: side, size: 120, weight: 700 },
          { text: small, size: 20, weight: 600, gap: 14, track: 3 },
        ]),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
    const sliderPrint = { L: print("L", "DM1 · LEFT"), R: print("R", "DM1 · RIGHT") };
    const scrimPrint = {
      L: print("L", "", 256, 256),
      R: print("R", "", 256, 256),
    };
    for (const m of [scrimPrint.L, scrimPrint.R]) m.color.set("#6b7077");

    // Cell label on the battery: printed paper, not just an alpha cut.
    const cell = new THREE.MeshStandardMaterial({
      roughness: 0.72,
      map: textTexture(
        512,
        384,
        [
          { text: "DOMA", size: 30, weight: 800, display: true, track: 3 },
          { text: "Li-ion polymer  3.87 V", size: 26, weight: 600, gap: 26 },
          { text: "820 mAh  ·  3.17 Wh", size: 26, weight: 600, gap: 10 },
          { text: "DM1-BAT-01   Do not puncture or heat", size: 15, weight: 500, gap: 28 },
        ],
        {
          paper: "#e7e6e1",
          ink: "#1b1c1f",
          extra: (ctx) => {
            // a barcode strip along the bottom
            const r = (i: number) => ((i * 9301 + 49297) % 233280) / 233280;
            let x = 120;
            for (let i = 0; x < 392; i++) {
              const bw = 1 + Math.floor(r(i) * 4);
              if (i % 2 === 0) ctx.fillRect(x, 318, bw, 40);
              x += bw + 1;
            }
          },
        },
      ),
    });

    return {
      shell, cap, chamfer, leather, cushion, seamThread, padThread, steel, gold, chip, plastic, hole, mesh,
      diaphragm, copper, board, kapton, light, logo, sliderPrint, scrimPrint, cell,
    };
    // Created once; later colour changes are tweened below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const to = (c: THREE.Color, target: THREE.Color | string) => {
      const t = typeof target === "string" ? new THREE.Color(target) : target;
      gsap.to(c, { r: t.r, g: t.g, b: t.b, duration: 0.9, ease: "power2.out" });
    };
    to(mats.shell.color, colorway.shell);
    to(mats.cap.color, colorway.shell);
    to(mats.chamfer.color, chamferColour(colorway.shell));
    to(mats.logo.color, logoColour(colorway.shell));
    to(mats.sliderPrint.L.color, printColour(colorway.shell));
    to(mats.sliderPrint.R.color, printColour(colorway.shell));
    to(mats.leather.color, colorway.leather);
    to(mats.cushion.color, colorway.leather);
    const targetSheen = new THREE.Color(colorway.leather).lerp(new THREE.Color("#cfd5df"), 0.24);
    to(mats.leather.sheenColor, targetSheen);
    to(mats.cushion.sheenColor, targetSheen);
    to(mats.seamThread.color, threadColour(colorway.leather));
    to(mats.padThread.color, threadColour(colorway.leather));
    to(mats.light.emissive, colorway.accent);
  }, [colorway, mats]);

  return mats;
}

type Mats = ReturnType<typeof useMaterials>;
type Geos = ReturnType<typeof useGeometries>;
type Side = "L" | "R";

/* ------------------------------------------------------------------ */
/* Ear cup                                                             */
/* ------------------------------------------------------------------ */

const AXIS_OUT: [number, number, number] = [0, 0, -Math.PI / 2]; // lathe +Y -> +X (away from head)
const AXIS_IN: [number, number, number] = [0, 0, Math.PI / 2]; // lathe +Y -> -X (towards the ear)
const FACE_OUT: [number, number, number] = [0, Math.PI / 2, 0]; // a plane facing +X
const FACE_IN: [number, number, number] = [0, -Math.PI / 2, 0]; // a plane facing -X

/** Exploded offsets along the cup axis. The left side has faded out by then, so they can spread. */
const OFF: Record<PartId, number> = { cushion: -1.75, mesh: -1.3, driver: -0.9, baffle: -0.5, housing: 0, board: 0.95, cap: 1.8 };

/** What every part except the picked one turns into: a faint grey shell. */
const GHOST = new THREE.MeshStandardMaterial({
  color: "#aab2bb",
  roughness: 0.5,
  metalness: 0.1,
  transparent: true,
  opacity: 0.12,
  depthWrite: false,
});

/** Swaps every mesh under `root` to the ghost material, or back to its own. */
function ghost(root: THREE.Object3D | null, on: boolean) {
  root?.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (on) {
      if (!m.userData.solid) m.userData.solid = m.material;
      m.material = GHOST;
    } else if (m.userData.solid) {
      m.material = m.userData.solid;
      delete m.userData.solid;
    }
  });
}

/** Three microphones per cup, six in all, as the copy promises. Angles round the rim. */
const MICS = [2.1, 2.75, 4.2].map((a) => {
  const n = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
  return {
    pos: n.clone().multiplyScalar(1.001).setX(0.02),
    quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n),
  };
});

/**
 * Marks a layer for its DOM label. Sits at the layer's origin; LabelTracker in
 * Scene measures the layer's own meshes and pins the label to the edge of the
 * part as it is seen on screen.
 */
function Label({ id }: { id: PartId }) {
  return (
    <group
      ref={(o) => {
        if (o) live.anchors[id] = o;
        else if (live.anchors[id]) delete live.anchors[id];
      }}
    />
  );
}

/**
 * 3D Acoustic Wave & Laminar Airflow Visualizer inside the exploded earcup.
 * Propagates concentric acoustic pressure rings and helical airflow filaments
 * from the 40 mm driver through the woven acoustic mesh into the memory-foam cushion.
 */
function AirflowVisualizer({ accent }: { accent: THREE.Color }) {
  const group = useRef<THREE.Group>(null);
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const streams = useRef<(THREE.Mesh | null)[]>([]);

  const { ringMats, streamGeos, streamMats } = useMemo(() => {
    const rMats = Array.from({ length: 4 }, () =>
      new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    const sGeos = Array.from({ length: 6 }, (_, i) => {
      const a0 = (i / 6) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 24; k++) {
        const u = k / 24; // 0 at driver, 1 at cushion
        const ang = a0 + Math.sin(u * Math.PI * 2) * 0.35;
        const rad = 0.24 + u * 0.28 + Math.sin(u * Math.PI) * 0.06;
        pts.push(new THREE.Vector3(-u, Math.cos(ang) * rad, Math.sin(ang) * rad));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.0045, 6, false);
    });
    const sMats = Array.from({ length: 6 }, () =>
      new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    return { ringMats: rMats, streamGeos: sGeos, streamMats: sMats };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame(({ clock }) => {
    const e = rig.explode;
    const vis = THREE.MathUtils.smoothstep(e, 0.12, 0.45);
    if (!group.current) return;
    group.current.visible = vis > 0.005;
    if (vis <= 0.005) return;

    const xDriver = -0.24 + OFF.driver * layerT(e, PART_INDEX.driver);
    const xCushion = -0.18 + OFF.cushion * layerT(e, PART_INDEX.cushion);
    const span = Math.max(0.15, xDriver - xCushion);
    const t = clock.elapsedTime;

    rings.current.forEach((m, i) => {
      if (!m) return;
      const phase = (t * 0.55 + i / 4) % 1;
      m.position.x = xDriver - phase * span;
      const rScale = 0.48 + phase * 0.46 + Math.sin(phase * Math.PI) * 0.1;
      m.scale.setScalar(rScale);
      const mat = ringMats[i];
      mat.color.copy(accent);
      mat.opacity = Math.sin(phase * Math.PI) * 0.42 * vis;
    });

    streams.current.forEach((m, i) => {
      if (!m) return;
      m.position.x = xDriver;
      m.scale.set(span, 1, 1);
      m.rotation.x = t * 0.35 + i * 0.2;
      const mat = streamMats[i];
      mat.color.copy(accent);
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 - i * 1.05);
      mat.opacity = (0.12 + 0.22 * pulse) * vis;
    });
  });

  return (
    <group ref={group} visible={false}>
      {ringMats.map((m, i) => (
        <mesh
          key={`r-${i}`}
          ref={(el) => void (rings.current[i] = el)}
          rotation={[0, Math.PI / 2, 0]}
          material={m}
        >
          <torusGeometry args={[0.62, 0.006, 8, 72]} />
        </mesh>
      ))}
      {streamGeos.map((g, i) => (
        <mesh
          key={`s-${i}`}
          ref={(el) => void (streams.current[i] = el)}
          geometry={g}
          material={streamMats[i]}
        />
      ))}
    </group>
  );
}

/**
 * One cup, built with +X pointing away from the head. `apart` cups read
 * rig.explode and slide their layers along that axis.
 */
function Cup({ geo, mat, apart, side }: { geo: Geos; mat: Mats; apart: boolean; side: Side }) {
  const layers = useRef<{ g: THREE.Group; id: PartId; t: number; pop: number }[]>([]);
  const flex = useRef<THREE.Mesh>(null);
  const layer = (id: PartId) => (g: THREE.Group | null) => {
    if (g && !layers.current.some((l) => l.g === g)) layers.current.push({ g, id, t: 0, pop: 0 });
  };
  const selected = useSelectedPart();
  const sel = useRef(selected);
  sel.current = selected;

  // Picking a part ghosts the rest.
  useEffect(() => {
    if (!apart) return;
    for (const l of layers.current) ghost(l.g, !!selected && l.id !== selected);
    ghost(flex.current, !!selected && selected !== "board" && selected !== "driver");
    if (selected) gsap.fromTo(GHOST, { opacity: 0.45 }, { opacity: 0.12, duration: 0.5, ease: "power2.out" });
  }, [apart, selected]);

  useFrame((_, delta) => {
    if (!apart) return;
    const e = rig.explode;
    const dt = Math.min(delta, 1 / 30);
    const at: Partial<Record<PartId, number>> = {};
    for (const l of layers.current) {
      const t = layerT(e, PART_INDEX[l.id]);
      // a part seating back into the housing: a soft click (never for the housing itself)
      if (OFF[l.id] !== 0 && l.t > 0.04 && t <= 0.04) playClick(l.id === "cushion" ? 0.5 : 0.8);
      l.t = t;
      // the picked part slides a little further out, towards its own side
      l.pop = THREE.MathUtils.damp(l.pop, sel.current === l.id ? Math.sign(OFF[l.id]) * 0.28 : 0, 9, dt);
      l.g.position.x = at[l.id] = OFF[l.id] * t + l.pop * e;
    }
    // flex cable from the back of the driver to the board, stretched between them
    if (flex.current) {
      const a = -0.12 + (at.driver ?? 0);
      const b = 0.085 + (at.board ?? 0);
      flex.current.position.x = (a + b) / 2;
      flex.current.scale.x = Math.max(0.01, b - a);
      flex.current.visible = b - a > 0.25;
    }
  });

  return (
    <group>
      {/* cushion: seamless plush memory-foam bolster, base piping welt, and rear magnetic snap ring */}
      <group ref={layer("cushion")}>
        <group position={[-0.2, 0, 0]} rotation={AXIS_IN}>
          <mesh geometry={geo.cushion} material={mat.cushion} />
          {/* subtle recessed leather piping welt at the base where the cushion meets the metal housing */}
          <mesh position={[0, 0.018, 0]} rotation={[Math.PI / 2, 0, 0]} material={mat.leather}>
            <torusGeometry args={[0.948, 0.014, 14, 160]} />
          </mesh>
          {/* rigid magnetic mounting ring & 6 neodymium catch plates on the back of the cushion */}
          <mesh position={[0, -0.008, 0]} rotation={[Math.PI / 2, 0, 0]} material={mat.plastic}>
            <torusGeometry args={[0.78, 0.022, 12, 96]} />
          </mesh>
          <mesh position={[0, -0.012, 0]} rotation={[Math.PI / 2, 0, 0]} material={mat.plastic}>
            <ringGeometry args={[0.48, 0.89, 96]} />
          </mesh>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i / 6) * Math.PI * 2;
            return (
              <mesh
                key={i}
                position={[Math.cos(a) * 0.78, -0.015, Math.sin(a) * 0.78]}
                rotation={[0, -a, 0]}
                material={mat.steel}
              >
                <boxGeometry args={[0.055, 0.012, 0.14]} />
              </mesh>
            );
          })}
        </group>
        {apart && <Label id="cushion" />}
      </group>

      {/* acoustic mesh: taut domed woven scrim in a molded elastomer frame with L / R print */}
      <group ref={layer("mesh")}>
        <group position={[-0.36, 0, 0]}>
          <mesh geometry={geo.meshDome} rotation={AXIS_IN} material={mat.mesh} />
          <mesh position={[-0.024, 0, 0]} rotation={FACE_IN} material={mat.scrimPrint[side]}>
            <planeGeometry args={[0.34, 0.34]} />
          </mesh>
          {/* outer elastomer sealing gasket ring and inner tension bezel */}
          <mesh rotation={[0, Math.PI / 2, 0]} material={mat.plastic}>
            <torusGeometry args={[0.608, 0.024, 16, 96]} />
          </mesh>
          <mesh position={[-0.004, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={mat.steel}>
            <torusGeometry args={[0.585, 0.0065, 10, 96]} />
          </mesh>
          {[0, 1, 2, 3].map((i) => {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            return (
              <mesh
                key={i}
                position={[0, Math.cos(a) * 0.635, Math.sin(a) * 0.635]}
                rotation={[a, 0, 0]}
                material={mat.plastic}
              >
                <boxGeometry args={[0.032, 0.035, 0.095]} />
              </mesh>
            );
          })}
        </group>
        {apart && <Label id="mesh" />}
      </group>

      {/* driver */}
      <group ref={layer("driver")}>
        <group position={[-0.24, 0, 0]}>
          <mesh geometry={geo.driver} rotation={AXIS_IN} material={mat.diaphragm} />
          <mesh position={[-0.03, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={mat.copper}>
            <torusGeometry args={[0.245, 0.012, 12, 80]} />
          </mesh>
          <mesh position={[0.07, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mat.steel}>
            <cylinderGeometry args={[0.3, 0.34, 0.16, 64]} />
          </mesh>
          <mesh position={[0.0, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mat.plastic}>
            <cylinderGeometry args={[0.62, 0.62, 0.03, 96, 1, true]} />
          </mesh>
        </group>
        {apart && <Label id="driver" />}
      </group>

      {/* baffle */}
      <group ref={layer("baffle")}>
        <mesh position={[-0.17, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mat.plastic}>
          <cylinderGeometry args={[0.9, 0.9, 0.05, 96]} />
        </mesh>
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <mesh
              key={i}
              position={[-0.2, Math.cos(a) * 0.78, Math.sin(a) * 0.78]}
              rotation={[0, 0, Math.PI / 2]}
              material={mat.steel}
            >
              <cylinderGeometry args={[0.03, 0.03, 0.02, 16]} />
            </mesh>
          );
        })}
        {apart && <Label id="baffle" />}
      </group>

      {/* housing: stays on the yoke */}
      <group ref={layer("housing")}>
        <mesh geometry={geo.housing} rotation={AXIS_OUT} material={mat.shell} />
        {geo.chamfers.slice(0, 2).map((g, i) => (
          <mesh key={i} geometry={g} rotation={AXIS_OUT} material={mat.chamfer} />
        ))}
        {/* USB-C: a stadium opening with a bright rim and the tongue inside */}
        <group position={[0.02, -0.99, 0]}>
          <RoundedBox args={[0.088, 0.03, 0.215]} radius={0.014} smoothness={4} material={mat.chamfer} />
          <RoundedBox args={[0.066, 0.034, 0.192]} radius={0.012} smoothness={4} material={mat.hole} />
          <mesh position={[0, -0.006, 0]} material={mat.plastic}>
            <boxGeometry args={[0.014, 0.03, 0.125]} />
          </mesh>
        </group>
        {/* power and pairing buttons */}
        {[0.42, 0.66].map((a) => (
          <mesh
            key={a}
            position={[0.02, -Math.cos(a) * 0.998, -Math.sin(a) * 0.998]}
            rotation={[a, 0, 0]}
            material={mat.steel}
          >
            <boxGeometry args={[0.09, 0.03, 0.15]} />
          </mesh>
        ))}
        {/* microphone ports */}
        {MICS.map((m, i) => (
          <group key={i} position={m.pos} quaternion={m.quat}>
            <mesh material={mat.hole}>
              <circleGeometry args={[0.017, 20]} />
            </mesh>
            <mesh material={mat.chamfer}>
              <torusGeometry args={[0.021, 0.0035, 6, 24]} />
            </mesh>
          </group>
        ))}
        {apart && <Label id="housing" />}
      </group>

      {/* board and battery: textured PCB, SoC, RF shield can, passives, and pouch cell */}
      <group ref={layer("board")}>
        <group position={[0.1, 0, 0]}>
          <mesh geometry={geo.pcb} rotation={[0, 0, Math.PI / 2]} material={mat.board} />
          {/* gold ground rim ring around the PCB edge */}
          <mesh rotation={[0, Math.PI / 2, 0]} material={mat.gold}>
            <torusGeometry args={[0.698, 0.005, 8, 96]} />
          </mesh>

          {/* Li-ion polymer battery pouch cell, printed label, and Kapton retention strap */}
          <RoundedBox args={[0.12, 0.62, 0.8]} radius={0.04} smoothness={4} position={[0.075, -0.1, 0]} material={mat.steel} />
          <mesh position={[0.1365, -0.1, 0]} rotation={FACE_OUT} material={mat.cell}>
            <planeGeometry args={[0.66, 0.5]} />
          </mesh>
          <mesh position={[0.082, -0.1, 0]} material={mat.kapton}>
            <boxGeometry args={[0.112, 0.63, 0.14]} />
          </mesh>

          {/* U1: Main Bluetooth 5.4 + Adaptive ANC DSP QFN SoC */}
          <RoundedBox args={[0.022, 0.18, 0.18]} radius={0.005} smoothness={2} position={[0.024, 0.24, 0.1]} material={mat.chip} />
          <mesh position={[0.015, 0.24, 0.1]} material={mat.gold}>
            <boxGeometry args={[0.006, 0.205, 0.205]} />
          </mesh>

          {/* Stamped Nickel-Steel EMI RF Shield Can */}
          <RoundedBox args={[0.038, 0.17, 0.22]} radius={0.012} smoothness={3} position={[0.03, 0.23, -0.16]} material={mat.steel} />
          {[-0.06, 0, 0.06].map((dz, i) => (
            <mesh key={i} position={[0.05, 0.23, -0.16 + dz]} rotation={FACE_OUT} material={mat.hole}>
              <circleGeometry args={[0.012, 16]} />
            </mesh>
          ))}

          {/* U2 Audio Codec IC & Gold MEMS Reference Mic */}
          <RoundedBox args={[0.02, 0.11, 0.14]} radius={0.004} smoothness={2} position={[0.022, 0.42, 0.2]} material={mat.chip} />
          <mesh position={[0.022, 0.44, -0.02]} material={mat.gold}>
            <boxGeometry args={[0.02, 0.07, 0.1]} />
          </mesh>
          <mesh position={[0.033, 0.44, -0.02]} rotation={FACE_OUT} material={mat.hole}>
            <circleGeometry args={[0.01, 16]} />
          </mesh>

          {/* Shielded SMD Power Inductors & Copper Filter Coils */}
          <RoundedBox args={[0.034, 0.095, 0.095]} radius={0.008} smoothness={2} position={[0.028, 0.43, -0.18]} material={mat.plastic} />
          <mesh position={[0.025, 0.34, 0.26]} rotation={[0, 0, Math.PI / 2]} material={mat.copper}>
            <cylinderGeometry args={[0.036, 0.036, 0.026, 24]} />
          </mesh>

          {/* Multipin FPC ZIF Ribbon Connector where the driver flex cable plugs in */}
          <group position={[0.022, 0.47, -0.32]}>
            <mesh material={mat.plastic}>
              <boxGeometry args={[0.022, 0.05, 0.12]} />
            </mesh>
            <mesh position={[0.004, -0.02, 0]} material={mat.gold}>
              <boxGeometry args={[0.014, 0.025, 0.095]} />
            </mesh>
          </group>

          {/* Array of SMD MLCC Capacitors & Resistors around the SoC */}
          {[
            [0.36, 0.06],
            [0.36, 0.1],
            [0.36, 0.14],
            [0.12, 0.23],
            [0.16, 0.23],
            [0.2, 0.23],
            [0.34, -0.08],
            [0.34, -0.12],
          ].map(([cy, cz], i) => (
            <group key={i} position={[0.018, cy, cz]}>
              <mesh material={mat.copper}>
                <boxGeometry args={[0.012, 0.022, 0.038]} />
              </mesh>
              <mesh material={mat.steel}>
                <boxGeometry args={[0.013, 0.024, 0.012]} />
              </mesh>
            </group>
          ))}

          {/* screws holding the board to the housing */}
          {[
            [0.58, 0],
            [-0.5, 0.42],
            [-0.5, -0.42],
          ].map(([y, z], i) => (
            <group key={i} position={[0.02, y, z]}>
              <mesh rotation={[0, 0, Math.PI / 2]} material={mat.steel}>
                <cylinderGeometry args={[0.032, 0.032, 0.016, 20]} />
              </mesh>
              <mesh position={[0.009, 0, 0]} rotation={[i * 0.7, 0, 0]} material={mat.hole}>
                <boxGeometry args={[0.004, 0.04, 0.008]} />
              </mesh>
            </group>
          ))}
        </group>
        {apart && <Label id="board" />}
      </group>

      {/* flex cable: only exists in the exploded cup, hidden inside otherwise */}
      {apart && (
        <mesh ref={flex} position={[0, 0.5, -0.32]} material={mat.kapton} visible={false}>
          <boxGeometry args={[1, 0.004, 0.07]} />
        </mesh>
      )}

      {/* 3D acoustic wave & airflow streamlines between driver, mesh, and cushion */}
      {apart && <AirflowVisualizer accent={mat.light.emissive} />}

      {/* touch cap, engraved wordmark and status light */}
      <group ref={layer("cap")}>
        <mesh geometry={geo.cap} rotation={AXIS_OUT} material={mat.cap} />
        <mesh geometry={geo.chamfers[2]} rotation={AXIS_OUT} material={mat.chamfer} />
        <mesh position={[0.4365, 0, 0]} rotation={FACE_OUT} material={mat.logo} userData={{ domaLogo: side }}>
          <planeGeometry args={[0.62, 0.62]} />
        </mesh>
        <mesh position={[0.384, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={mat.light}>
          <torusGeometry args={[0.752, 0.009, 12, 160]} />
        </mesh>
        {apart && <Label id="cap" />}
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Yoke, slider, headband                                              */
/* ------------------------------------------------------------------ */

/** The fork and its pivots. Swivels with the cup. */
function Fork({ mat }: { mat: Mats }) {
  return (
    <group position={[YOKE_X, 0, 0]}>
      <mesh rotation={[0, Math.PI / 2, 0]} scale={[1, 1, 1.5]} material={mat.shell}>
        <torusGeometry args={[YOKE_R, 0.05, 20, 96, Math.PI]} />
      </mesh>
      {[1, -1].map((s) => (
        <group key={s} position={[0, 0, s * (YOKE_R - 0.04)]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={mat.shell}>
            <cylinderGeometry args={[0.1, 0.1, 0.16, 40]} />
          </mesh>
          <mesh position={[0, 0, s * 0.085]} rotation={[Math.PI / 2, 0, 0]} material={mat.steel}>
            <cylinderGeometry args={[0.045, 0.045, 0.02, 24]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Hinge block, slider rod with its size marks, and the end of the band. Fixed to the band. */
function Slider({ mat, side }: { mat: Mats; side: Side }) {
  const R = YOKE_R;
  return (
    <group position={[YOKE_X, 0, 0]}>
      <RoundedBox args={[0.2, 0.26, 0.34]} radius={0.06} smoothness={5} position={[0, R + 0.06, 0]} material={mat.shell} />
      <mesh position={[0, (R + BAND_END_Y) / 2 + 0.05, 0]} material={mat.steel}>
        <cylinderGeometry args={[0.045, 0.045, BAND_END_Y - R, 24]} />
      </mesh>
      {/* etched size marks on the rod */}
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[0, 1.34 + i * 0.045, 0]} rotation={[Math.PI / 2, 0, 0]} material={mat.plastic}>
          <torusGeometry args={[0.0455, 0.0022, 6, 32]} />
        </mesh>
      ))}
      <RoundedBox args={[0.19, 0.5, 0.46]} radius={0.07} smoothness={5} position={[0, BAND_END_Y + 0.05, 0]} material={mat.shell} />
      {/* L / R pad print, on the face towards the head */}
      <mesh position={[-0.0965, BAND_END_Y + 0.05, 0]} rotation={FACE_IN} material={mat.sliderPrint[side]}>
        <planeGeometry args={[0.3, 0.375]} />
      </mesh>
    </group>
  );
}

/**
 * Cups hang on a swivel and two pivots, so they lag a little when the
 * headphones are turned and settle with a damped spring. Driven by the
 * angular acceleration of the whole rig (drag and scroll alike).
 */
function useSwing() {
  const s = useRef({ yaw: 0, pitch: 0, vy: 0, vp: 0, lastYaw: NaN, lastPitch: NaN, wy: 0, wp: 0, off: false });
  useEffect(() => {
    s.current.off = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);
  useFrame((_, delta) => {
    const st = s.current;
    const dt = Math.min(delta, 1 / 30);
    if (dt <= 0) return;
    const yaw = rig.ry + drag.yaw;
    const pitch = rig.rx + drag.pitch;
    if (Number.isNaN(st.lastYaw)) {
      st.lastYaw = yaw;
      st.lastPitch = pitch;
      return;
    }
    const wy = (yaw - st.lastYaw) / dt;
    const wp = (pitch - st.lastPitch) / dt;
    const ay = (wy - st.wy) / dt;
    const ap = (wp - st.wp) / dt;
    st.lastYaw = yaw;
    st.lastPitch = pitch;
    st.wy = wy;
    st.wp = wp;
    const gain = st.off ? 0 : 1 - rig.explode;
    const k = 70; // stiffness
    const c = 7; // damping
    st.vy += (-k * st.yaw - c * st.vy - THREE.MathUtils.clamp(ay, -40, 40) * 0.018 * gain) * dt;
    st.vp += (-k * st.pitch - c * st.vp - THREE.MathUtils.clamp(ap, -40, 40) * 0.02 * gain) * dt;
    st.yaw = THREE.MathUtils.clamp(st.yaw + st.vy * dt, -0.16, 0.16);
    st.pitch = THREE.MathUtils.clamp(st.pitch + st.vp * dt, -0.16, 0.16);
  });
  return s;
}

function CupAssembly({
  geo,
  mat,
  sliderMat = mat,
  side,
  swing,
}: {
  geo: Geos;
  mat: Mats;
  sliderMat?: Mats; // the slider belongs to the headband, so it fades with it
  side: Side;
  swing: ReturnType<typeof useSwing>;
}) {
  const swivel = useRef<THREE.Group>(null!);
  const tilt = useRef<THREE.Group>(null!);
  const mirror = side === "L" ? -1 : 1; // the left side is rotated half a turn, so its local Z is flipped
  const fork = useRef<THREE.Group>(null);
  const selected = useSelectedPart();
  // the fork reads as part of the housing, so it ghosts with it
  useEffect(() => {
    if (side === "R") ghost(fork.current, !!selected && selected !== "housing");
  }, [side, selected]);
  useFrame(() => {
    swivel.current.rotation.y = swing.current.yaw;
    tilt.current.rotation.z = swing.current.pitch * mirror;
  });
  return (
    <>
      {/* swivel about the hinge block, then tilt on the fork pivots */}
      <group position={[YOKE_X, 0, 0]}>
        <group ref={swivel}>
          <group position={[-YOKE_X, 0, 0]}>
            <group ref={fork}>
              <Fork mat={mat} />
            </group>
            <group position={[YOKE_X, 0, 0]}>
              <group ref={tilt}>
                <group position={[-YOKE_X, 0, 0]}>
                  <Cup geo={geo} mat={mat} apart={side === "R"} side={side} />
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
      <Slider mat={sliderMat} side={side} />
    </>
  );
}

/** Every material in a material set, however deeply it is nested. */
function collect(o: unknown, out: THREE.Material[] = []) {
  if (o instanceof THREE.Material) out.push(o);
  else if (o && typeof o === "object") Object.values(o).forEach((v) => collect(v, out));
  return out;
}

/**
 * The left cup and headband get their own copy of the materials so they can
 * fade out while the camera closes on the right cup, without touching it.
 */
/** The same material set with every material swapped by `f` (keeps the nesting). */
function mapMats<T>(o: T, f: (m: THREE.Material) => THREE.Material): T {
  if (o instanceof THREE.Material) return f(o) as T;
  if (o && typeof o === "object") {
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, mapMats(v, f)])) as T;
  }
  return o;
}

/**
 * Fades the left cup and headband while the camera closes on the right cup.
 * Blended transparency alone would show the driver and board through the
 * shell, so a depth-only copy of the same parts renders first (in the opaque
 * pass) and the fading surfaces then draw only where they are outermost.
 * Materials are flagged transparent up front: three compiles opaque
 * materials with alpha forced to 1, and flipping it later would recompile.
 */
function useFadeOut(rest: Mats, groups: React.RefObject<THREE.Group | null>[], prepass: React.RefObject<THREE.Group | null>[]) {
  const list = useMemo(() => {
    const ms = collect(rest);
    ms.forEach((m) => (m.transparent = true));
    return ms;
  }, [rest]);
  const depthOnly = useMemo(() => {
    const solid = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    const none = new THREE.MeshBasicMaterial({ visible: false });
    // decals and stitching are cut-outs; giving them depth would punch holes
    return mapMats(rest, (m) => ((m as THREE.MeshStandardMaterial).alphaMap || m.alphaTest ? none : solid));
  }, [rest]);
  const last = useRef({ o: -1, list });
  useFrame(() => {
    const o = 1 - THREE.MathUtils.smoothstep(rig.focus, 0.2, 0.7);
    // skip unchanged frames, but not when the materials themselves were rebuilt
    if (o === last.current.o && list === last.current.list) return;
    last.current = { o, list };
    for (const m of list) m.opacity = o;
    for (const g of groups) if (g.current) g.current.visible = o > 0.002;
    for (const g of prepass) if (g.current) g.current.visible = o > 0.002 && o < 0.999;
  });
  return depthOnly;
}

export default function Headphones({ colorway }: { colorway: Colorway }) {
  const geo = useGeometries();
  const mat = useMaterials(colorway);
  const rest = useMaterials(colorway);
  const swing = useSwing();
  const left = useRef<THREE.Group>(null);
  const band = useRef<THREE.Group>(null);
  const pre = useRef<THREE.Group>(null);
  const depth = useFadeOut(rest, [left, band], [pre]);

  useFrame(({ clock }) => {
    // The status light breathes; rig.glow dims it when cancelling is off, and rig.bass pulses it on sub hits.
    const breathe = 0.85 + Math.sin(clock.elapsedTime * 1.6) * 0.15;
    mat.light.emissiveIntensity = rest.light.emissiveIntensity =
      (0.25 + rig.glow * 2.4 + rig.bass * 1.2) * breathe;
  });

  return (
    <group position={[0, -0.98, 0]}>
      {/* right cup: the one that comes apart */}
      <group position={[CUP_X, 0, 0]}>
        <CupAssembly geo={geo} mat={mat} sliderMat={rest} side="R" swing={swing} />
      </group>
      {/* left cup: turned half round */}
      <group ref={left} position={[-CUP_X, 0, 0]} rotation={[0, Math.PI, 0]}>
        <CupAssembly geo={geo} mat={rest} side="L" swing={swing} />
      </group>

      {/* depth-only stand-ins for everything that fades, drawn first while it fades */}
      <group ref={pre} visible={false}>
        <group position={[-CUP_X, 0, 0]} rotation={[0, Math.PI, 0]}>
          <CupAssembly geo={geo} mat={depth} side="L" swing={swing} />
        </group>
        <group position={[CUP_X, 0, 0]}>
          <Slider mat={depth} side="R" />
        </group>
        <mesh geometry={geo.band} material={depth.shell} />
        <mesh geometry={geo.pad} scale={[1, 1, PAD_W]} material={depth.leather} />
      </group>

      {/* headband: aluminium strap over a stitched leather pad */}
      <group ref={band}>
        <mesh geometry={geo.band} material={rest.shell} />
        <mesh geometry={geo.pad} scale={[1, 1, PAD_W]} material={rest.leather} />
        {geo.stitches.map((g, i) => (
          <mesh key={i} geometry={g} material={rest.padThread} />
        ))}
      </group>
    </group>
  );
}
