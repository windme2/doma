"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, PerformanceMonitor } from "@react-three/drei";
import { EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import Headphones from "./Headphones";
import ContactShadow from "./ContactShadow";
import type { Colorway } from "@/lib/colorways";
import { drag, pointer, rig } from "@/lib/rig";
import { PARTS, PART_INDEX, PICKABLE_AT, layerT, live } from "@/lib/parts";
import { playAncChime, playClick } from "@/lib/sfx";

/** Softboxes arranged like a product-photography set. Diffused so metal reads satin, not mirror-wet. */
function Studio() {
  return (
    <Environment resolution={512} frames={1}>
      <mesh scale={50}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshBasicMaterial color="#7f858d" side={THREE.BackSide} />
      </mesh>
      {/* overhead diffused key */}
      <Lightformer form="rect" intensity={3.2} position={[0, 9, 2]} rotation={[Math.PI / 2, 0, 0]} scale={[14, 9, 1]} />
      {/* large side fill */}
      <Lightformer form="rect" intensity={2.0} position={[-10, 2, 4]} rotation={[0, Math.PI / 2, 0]} scale={[12, 10, 1]} />
      {/* softer wider side highlights on the anodised metal */}
      <Lightformer form="rect" intensity={4.2} position={[9, 3, 2]} rotation={[0, -Math.PI / 2, 0]} scale={[2.6, 12, 1]} />
      <Lightformer form="rect" intensity={3.0} position={[6, -1, 9]} rotation={[0, Math.PI, 0]} scale={[1.8, 9, 1]} />
      {/* rim from behind */}
      <Lightformer form="rect" intensity={2.8} position={[-4, 4, -10]} scale={[12, 6, 1]} />
      {/* floor bounce */}
      <Lightformer form="circle" intensity={1.1} color="#dfe4ea" position={[0, -9, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={16} />
    </Environment>
  );
}

/**
 * The composer switches gl.autoClear off for the whole renderer, which stops
 * ContactShadows from clearing its own render target (it smears into a grey
 * slab). Switch it back on before any useFrame work; the composer still
 * manages clearing for its own passes.
 */
function KeepAutoClear() {
  useFrame(({ gl }) => {
    gl.autoClear = true;
  }, -1);
  return null;
}

/** A layer of the cup as a short cylinder on its local x axis (the axis the cup comes apart along). */
type Rim = { cy: number; cz: number; r: number; x0: number; x1: number };

/** Measures a layer from its own meshes, in the layer's local space. Layers are rigid, so once is enough. */
function measureRim(layer: THREE.Object3D): Rim | null {
  layer.updateWorldMatrix(true, true);
  const inv = layer.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const m = new THREE.Matrix4();
  layer.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    m.multiplyMatrices(inv, mesh.matrixWorld);
    box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(m));
  });
  if (box.isEmpty()) return null;
  return {
    cy: (box.min.y + box.max.y) / 2,
    cz: (box.min.z + box.max.z) / 2,
    r: Math.max(box.max.y - box.min.y, box.max.z - box.min.z) / 2,
    x0: box.min.x,
    x1: box.max.x,
  };
}

const RIM_STEPS = 32;
const LEAD_MIN = 18; // px from the part's edge to the label
const LEAD_STEP = 12;
const LEAD_MAX = 200;
const EDGE = 8; // keep labels this far inside the screen
const GAP = 6; // between two labels

type Pt = [number, number];
type Box = { l: number; r: number; t: number; b: number };

/** Convex hull (monotone chain), counter-clockwise in screen space. */
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function inHull(h: Pt[], x: number, y: number) {
  for (let i = 0; i < h.length; i++) {
    const a = h[i];
    const b = h[(i + 1) % h.length];
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
  }
  return h.length > 2;
}

/** Whether a label's box covers any of a part's silhouette (sampled; boxes are small next to parts). */
function boxHitsHull(b: Box, h: Pt[]) {
  for (const [x, y] of h) if (x > b.l && x < b.r && y > b.t && y < b.b) return true;
  const mx = (b.l + b.r) / 2;
  const my = (b.t + b.b) / 2;
  for (const [x, y] of [[b.l, b.t], [b.r, b.t], [b.l, b.b], [b.r, b.b], [mx, b.t], [mx, b.b], [b.l, my], [b.r, my], [mx, my]]) {
    if (inHull(h, x, y)) return true;
  }
  return false;
}

/**
 * Pins each DOM part label (rendered outside the canvas, see PartLabels) to
 * the top (or bottom) edge of its part as seen on screen, and fades it in as
 * its layer leaves the cup. The leader runs from that edge to the label and
 * grows until the label sits clear of every part and every other label, so
 * no label hides behind the product or another label, even on a narrow phone
 * screen. Mounted after the rig so it reads this frame's transforms.
 */
function LabelTracker() {
  const state = useMemo(
    () => ({
      v: new THREE.Vector3(),
      rims: new WeakMap<THREE.Object3D, Rim | null>(),
      lead: new WeakMap<HTMLElement, number>(),
      size: new WeakMap<HTMLElement, { w: number; h: number }>(),
    }),
    [],
  );

  useFrame(({ camera, size }) => {
    const { v, rims, lead, size: dims } = state;
    const pickable = rig.explode >= PICKABLE_AT && rig.focus > 0.99;

    // 1. every layer's silhouette on screen, and where each shown label pins to it
    const hulls: Pt[][] = [];
    const todo: { el: HTMLElement; below: boolean; tipX: number; tipY: number; show: number }[] = [];
    for (const p of PARTS) {
      const a = live.anchors[p.id];
      const el = live.labels[p.id];
      if (!a || !el) continue;
      const layer = a.parent;
      if (!layer) continue;
      if (!rims.has(layer)) rims.set(layer, measureRim(layer));
      const rim = rims.get(layer);
      if (!rim) continue;

      const below = el.classList.contains("part-label--below");
      layer.updateWorldMatrix(true, false); // this frame's pose, not last frame's
      const pts: Pt[] = [];
      let tipX = 0;
      let tipY = below ? -Infinity : Infinity;
      for (const x of [rim.x0, rim.x1]) {
        for (let i = 0; i < RIM_STEPS; i++) {
          const ang = (i / RIM_STEPS) * Math.PI * 2;
          v.set(x, rim.cy + Math.cos(ang) * rim.r, rim.cz + Math.sin(ang) * rim.r);
          layer.localToWorld(v).project(camera);
          const sx = ((v.x + 1) / 2) * size.width;
          const sy = ((1 - v.y) / 2) * size.height;
          pts.push([sx, sy]);
          if (below ? sy > tipY : sy < tipY) {
            tipX = sx;
            tipY = sy;
          }
        }
      }
      hulls.push(hull(pts));

      const t = layerT(rig.explode, PART_INDEX[p.id]) * rig.focus;
      const show = THREE.MathUtils.clamp((t - 0.55) * 3, 0, 1);
      el.style.setProperty("--t", show.toFixed(3));
      if (show <= 0) {
        if (el.dataset.on) delete el.dataset.on;
        lead.delete(el);
        continue;
      }
      todo.push({ el, below, tipX, tipY, show });
    }

    // 2. place the labels: inside the screen, clear of the parts and of each other
    const placed: Box[] = [];
    for (const { el, below, tipX, tipY, show } of todo) {
      let d = dims.get(el);
      if (!d || d.w === 0) {
        const b = el.firstElementChild as HTMLElement | null;
        d = { w: b?.offsetWidth ?? 0, h: b?.offsetHeight ?? 0 };
        dims.set(el, d);
      }
      const half = d.w / 2;
      const cx = THREE.MathUtils.clamp(tipX, EDGE + half, size.width - EDGE - half);
      const box = (n: number): Box =>
        below
          ? { l: cx - half - GAP, r: cx + half + GAP, t: tipY + n, b: tipY + n + d.h + GAP }
          : { l: cx - half - GAP, r: cx + half + GAP, t: tipY - n - d.h - GAP, b: tipY - n };
      const blocked = (b: Box) =>
        placed.some((o) => b.l < o.r && b.r > o.l && b.t < o.b && b.b > o.t) || hulls.some((h) => boxHitsHull(b, h));
      let want = LEAD_MIN;
      while (want < LEAD_MAX && blocked(box(want))) want += LEAD_STEP;
      placed.push(box(want));

      // ease the leader, so labels do not hop as the layers travel
      const prev = lead.get(el) ?? want;
      const n = prev + (want - prev) * 0.25;
      lead.set(el, n);

      el.style.left = `${tipX.toFixed(1)}px`;
      el.style.top = `${tipY.toFixed(1)}px`;
      el.style.setProperty("--lead", `${n.toFixed(1)}px`);
      el.style.setProperty("--dx", `${(cx - tipX).toFixed(1)}px`);
      if (pickable && show > 0.9) el.dataset.on = "";
      else if (el.dataset.on !== undefined) delete el.dataset.on;
    }
  });
  return null;
}

/** Without the composer (phones, slow GPUs) the renderer does the same Neutral tone mapping itself. */
function ToneMode({ composer }: { composer: boolean }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.toneMapping = composer ? THREE.NoToneMapping : THREE.NeutralToneMapping;
  }, [gl, composer]);
  return null;
}

function Rig({ colorway }: { colorway: Colorway }) {
  const place = useRef<THREE.Group>(null!);
  const tilt = useRef<THREE.Group>(null!);
  const yaw = useRef<THREE.Group>(null!);
  const shadow = useRef<THREE.Group>(null!);
  const focus = useRef<THREE.Group>(null!);
  const { viewport } = useThree();
  const smooth = useRef({ x: 0, y: 0 });
  const moved = useRef({ px: rig.px, py: rig.py, scale: rig.scale, ry: rig.ry, still: 1 });

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;

    // release the drag back to the scripted pose
    if (!drag.active) {
      drag.yaw = THREE.MathUtils.damp(drag.yaw, 0, 1.6, dt);
      drag.pitch = THREE.MathUtils.damp(drag.pitch, 0, 3, dt);
    }
    smooth.current.x = THREE.MathUtils.damp(smooth.current.x, pointer.x, 3, dt);
    smooth.current.y = THREE.MathUtils.damp(smooth.current.y, pointer.y, 3, dt);

    const intro = rig.intro;
    const e = rig.explode;
    const f = rig.focus;
    // px / py / scale are already fitted to the section's stage box (see frameShot)
    const scale = rig.scale * (0.7 + 0.3 * intro);

    place.current.position.set(
      rig.px * viewport.width,
      rig.py * viewport.height + Math.sin(t * 0.9) * 0.05 * scale * (1 - e),
      0,
    );
    place.current.scale.setScalar(scale);

    tilt.current.rotation.x = rig.rx + drag.pitch - smooth.current.y * 0.08;
    tilt.current.rotation.z = rig.rz;
    yaw.current.rotation.y = rig.ry + drag.yaw + smooth.current.x * 0.14 - (1 - intro) * 2.4;

    // Re-centre on the right cup (and a little outboard, where its layers spread) so it turns about itself.
    focus.current.position.set(-(1.55 + 0.1 * e) * f, 0.98 * f, 0);

    // A contact shadow only reads right under a product at rest. While it travels
    // between shots (moving, scaling, turning) the shadow fades away, and settles back in after.
    const m = moved.current;
    if (dt > 0) {
      const speed =
        (Math.abs(rig.px - m.px) * 6 + Math.abs(rig.py - m.py) * 6 + Math.abs(rig.scale - m.scale) * 3 + Math.abs(rig.ry - m.ry) * 1.2) / dt;
      const target = 1 / (1 + speed * speed * 4);
      // quick to leave, slow to come back
      m.still = THREE.MathUtils.damp(m.still, target, target < m.still ? 10 : 2.2, dt);
    }
    m.px = rig.px;
    m.py = rig.py;
    m.scale = rig.scale;
    m.ry = rig.ry;
    const plane = shadow.current?.children[0] as THREE.Mesh | undefined;
    if (plane) (plane.material as THREE.MeshBasicMaterial).opacity = rig.shadow * intro * 0.5 * m.still;
  });

  return (
    <group ref={place}>
      <ContactShadow ref={shadow} position={[0, -2.2, 0]} scale={7} blur={2.2} far={3.2} resolution={512} color="#0a0d12" />
      <group ref={tilt}>
        <group ref={yaw}>
          <group ref={focus}>
            <Headphones colorway={colorway} />
          </group>
        </group>
      </group>
    </group>
  );
}

/** Phones and touch devices start on the light path: no AO pass, lower pixel ratio. */
const startsLight = () => window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;

/**
 * Interactive Touch Cap Gestures on the 3D earcup cap:
 * - Tap the engraved wordmark / cap centre: cycles the colorway finish
 * - Hold (420 ms) on the cap: toggles Active Noise Cancelling on/off with an acoustic chime
 */
function LogoPicker({
  onCycleFinish,
  onToggleQuiet,
}: {
  onCycleFinish?: () => void;
  onToggleQuiet?: () => void;
}) {
  const { camera, scene } = useThree();
  const cbFinish = useRef(onCycleFinish);
  cbFinish.current = onCycleFinish;
  const cbQuiet = useRef(onToggleQuiet);
  cbQuiet.current = onToggleQuiet;

  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const normal = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    let downX = 0;
    let downY = 0;
    let downAt = 0;
    let holdTimer = 0;
    let heldFired = false;

    const interactive = (t: EventTarget | null) =>
      t instanceof Element && !!t.closest("button, a, input, label, [data-no-drag]");

    const hitLogo = (clientX: number, clientY: number) => {
      const targets: THREE.Object3D[] = [];
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.userData?.domaLogo) return;
        if ((m.material as THREE.Material)?.visible === false) return;
        if (m.userData.domaLogo === "L" && rig.focus > 0.5) return;
        targets.push(m);
      });
      if (!targets.length) return false;
      ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(targets, false);
      for (const h of hits) {
        normal.set(0, 0, 1).transformDirection(h.object.matrixWorld);
        toCam.copy(camera.position).sub(h.point).normalize();
        if (normal.dot(toCam) > 0.15) return true;
      }
      return false;
    };

    const clearHold = () => {
      if (holdTimer) {
        window.clearTimeout(holdTimer);
        holdTimer = 0;
      }
    };

    const onDown = (e: PointerEvent) => {
      clearHold();
      heldFired = false;
      downX = e.clientX;
      downY = e.clientY;
      downAt = performance.now();
      if (interactive(e.target)) return;
      if (hitLogo(e.clientX, e.clientY)) {
        holdTimer = window.setTimeout(() => {
          holdTimer = 0;
          heldFired = true;
          cbQuiet.current?.();
        }, 420);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (holdTimer && Math.hypot(e.clientX - downX, e.clientY - downY) > 8) {
        clearHold();
      }
      if (drag.active || interactive(e.target)) {
        document.documentElement.classList.remove("is-logo-hover");
        return;
      }
      document.documentElement.classList.toggle("is-logo-hover", hitLogo(e.clientX, e.clientY));
    };
    const onUp = (e: PointerEvent) => {
      clearHold();
      if (heldFired || interactive(e.target)) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 8) return;
      if (performance.now() - downAt > 600) return;
      if (hitLogo(e.clientX, e.clientY)) {
        playClick(0.9);
        cbFinish.current?.();
      }
    };

    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", clearHold);
    return () => {
      clearHold();
      document.documentElement.classList.remove("is-logo-hover");
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", clearHold);
    };
  }, [camera, scene]);

  return null;
}

/**
 * Calls onReady once the scene is mounted, its shaders are compiled and the
 * first frames are drawn. compileAsync lets the driver build the programs in
 * the background (where it supports that), so the frames after the loader
 * lifts don't hitch on shader compiles, and the loader count runs smoothly.
 */
function Warmup({ onReady }: { onReady: () => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const cb = useRef(onReady);
  cb.current = onReady;
  useEffect(() => {
    let alive = true;
    let raf = 0;
    const done = () => {
      if (!alive) return;
      // two frames: the first real render (environment map, shadow targets) happens before the count starts
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => alive && cb.current());
      });
    };
    gl.compileAsync(scene, camera).then(done, done);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [gl, scene, camera]);
  return null;
}

export default function Scene({
  colorway,
  onReady,
  onCycleFinish,
  onToggleQuiet,
}: {
  colorway: Colorway;
  onReady: () => void;
  onCycleFinish?: () => void;
  onToggleQuiet?: () => void;
}) {
  const [hq, setHq] = useState(() => !startsLight());

  useEffect(() => {
    const interactive = (t: EventTarget | null) =>
      t instanceof Element && !!t.closest("button, a, input, label, [data-no-drag]");

    const down = (e: PointerEvent) => {
      if (interactive(e.target)) return;
      drag.active = true;
      drag.x = e.clientX;
      drag.y = e.clientY;
      document.documentElement.classList.add("is-dragging");
    };
    const move = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      if (!drag.active) return;
      drag.yaw += (e.clientX - drag.x) * 0.008;
      drag.pitch = THREE.MathUtils.clamp(drag.pitch + (e.clientY - drag.y) * 0.004, -0.5, 0.5);
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = () => {
      drag.active = false;
      document.documentElement.classList.remove("is-dragging");
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  return (
    <Canvas
      style={{ pointerEvents: "none" }}
      dpr={hq ? [1, 2] : [1, 1.5]}
      camera={{ fov: 30, position: [0, 0, 12], near: 0.1, far: 60 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        // Neutral keeps finish colours true to the swatches; see ToneMode for who applies it.
        gl.toneMappingExposure = 0.96;
      }}
    >
      <Studio />
      <directionalLight position={[4, 8, 6]} intensity={0.6} />
      {/* drop to the light path for good if the frame rate keeps sagging */}
      <PerformanceMonitor onDecline={() => setHq(false)} />
      <ToneMode composer={hq} />
      <Rig colorway={colorway} />
      <LogoPicker onCycleFinish={onCycleFinish} onToggleQuiet={onToggleQuiet} />
      <LabelTracker />
      <Warmup onReady={onReady} />
      {hq && <KeepAutoClear />}
      {hq && (
      <EffectComposer multisampling={4}>
        {/* contact darkening in the seams: cushion to housing, yoke to cup */}
        <N8AO halfRes quality="medium" aoRadius={0.35} distanceFalloff={0.5} intensity={2.4} color="#0a0d12" />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>
      )}
    </Canvas>
  );
}
