// Shared mutable state between GSAP (writes) and the render loop (reads).
// Kept outside React so scroll-scrubbed values never trigger re-renders.

export type Framing = {
  px: number; // horizontal position, as a fraction of viewport width (0 = centre)
  py: number; // vertical position, as a fraction of viewport height (0 = centre)
  scale: number;
};

export type Pose = {
  rx: number;
  ry: number;
  rz: number;
  explode: number; // 0 assembled, 1 fully apart
  shadow: number; // contact shadow opacity
  focus: number; // 0 whole pair, 1 framed on the right cup alone (the left side fades out)
};

export const rig: Framing & Pose & { intro: number; glow: number; bass: number } = {
  px: 0,
  py: -0.02,
  scale: 1,
  rx: 0.14,
  ry: -0.55,
  rz: 0,
  explode: 0,
  shadow: 1,
  focus: 0,
  intro: 0,
  glow: 1,
  bass: 0,
};

export const drag = { active: false, yaw: 0, pitch: 0, x: 0, y: 0 };
export const pointer = { x: 0, y: 0 };

/**
 * Each pose is fitted into the `[data-stage]` box of its section, so the
 * layout (CSS) decides where the product may go and text never sits under
 * it. `ext` is the product's on-screen size at scale 1 in that pose, in
 * world units (generous, so the fit errs towards a little air); `zoom`
 * scales the fitted size.
 */
export type Shot = {
  pose: Pose;
  stage: string;
  ext: [number, number];
  zoom: number;
  /** used instead when the stage box is portrait (phones) */
  tall?: { pose: Partial<Pose>; ext: [number, number]; zoom?: number };
};

export const SHOTS: Record<string, Shot> = {
  hero: { stage: "hero", ext: [4.2, 4.4], zoom: 0.9, pose: { rx: 0.14, ry: -0.55, rz: 0, explode: 0, shadow: 1, focus: 0 } },
  materials: {
    stage: "materials", ext: [3.3, 3.7], zoom: 0.9,
    pose: { rx: 0.08, ry: -1.22, rz: -0.06, explode: 0, shadow: 0, focus: 0 },
    tall: { pose: {}, ext: [3.7, 4.2], zoom: 0.86 },
  },
  // close on the right cup on its own, take it apart, then put it back together
  apartStart: { stage: "apart", ext: [1.9, 2.2], zoom: 0.78, pose: { rx: 0.16, ry: -0.75, rz: 0, explode: 0, shadow: 0, focus: 1 } },
  apart: {
    stage: "apart", ext: [5.0, 3.1], zoom: 1,
    pose: { rx: 0.2, ry: -0.62, rz: 0, explode: 1, shadow: 0, focus: 1 },
    // on a tall phone screen the layers fan out on a diagonal, so the cup can be framed much larger
    tall: { pose: { rx: -0.1, ry: -0.75, rz: 0.8 }, ext: [4.2, 4.6] },
  },
  apartEnd: { stage: "apart", ext: [1.9, 2.2], zoom: 0.78, pose: { rx: 0.12, ry: -1.05, rz: 0, explode: 0, shadow: 0, focus: 1 } },
  sound: { stage: "sound", ext: [4.4, 4.2], zoom: 0.88, pose: { rx: 0.06, ry: 0.5, rz: 0.04, explode: 0, shadow: 0.9, focus: 0 } },
  finishes: { stage: "finishes", ext: [4.2, 4.4], zoom: 0.95, pose: { rx: 0.12, ry: Math.PI * 2 - 0.5, rz: 0, explode: 0, shadow: 1, focus: 0 } },
  specs: { stage: "specs", ext: [3.3, 3.9], zoom: 0.85, pose: { rx: 0.1, ry: Math.PI * 2 + 0.75, rz: -0.03, explode: 0, shadow: 0.8, focus: 0 } },
};

/** The camera in Scene.tsx: fov 30 at z = 12. Visible world height at z = 0. */
const WORLD_H = 2 * 12 * Math.tan((15 * Math.PI) / 180);

/**
 * Measures a section's stage box and returns the pose, and where to put
 * the product so it fills that box. Boxes may run past the viewport edge on purpose (a
 * macro shot bleeding off the side).
 */
export function frameShot(shot: Shot): Pose & Framing {
  const el = document.querySelector<HTMLElement>(`[data-stage="${shot.stage}"]`);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!el) return { ...shot.pose, px: 0, py: 0, scale: 1 };
  const parent = el.offsetParent as HTMLElement | null;
  // The canvas is the viewport. A pin is at most one screen tall; a taller,
  // unpinned section (specs on phones) is measured from its top as it lands.
  const pw = parent?.clientWidth || vw;
  const ph = Math.min(parent?.clientHeight || vh, vh);
  const cx = (el.offsetLeft + el.offsetWidth / 2) / pw;
  const cy = (el.offsetTop + el.offsetHeight / 2) / ph;
  const worldW = WORLD_H * (vw / vh);
  const w = (el.offsetWidth / pw) * worldW;
  const h = (el.offsetHeight / ph) * WORLD_H;
  const tall = shot.tall && h > w * 1.1 ? shot.tall : null;
  const ext = tall?.ext ?? shot.ext;
  const zoom = tall?.zoom ?? shot.zoom;
  const scale = Math.max(0.05, Math.min(w / ext[0], h / ext[1]) * zoom);
  return { ...shot.pose, ...tall?.pose, px: cx - 0.5, py: 0.5 - cy, scale };
}
