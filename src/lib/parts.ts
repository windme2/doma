import { useSyncExternalStore } from "react";
import type * as THREE from "three";

/** The seven layers of the right cup, front (ear side) to back. */
export const PARTS = [
  {
    id: "cushion",
    name: "Memory-foam cushion",
    line: "Slow-rebound foam under stitched protein leather. It seals round the ear, so the cancelling has less to do.",
    facts: [
      ["Foam", "Slow-rebound memory foam"],
      ["Cover", "Protein leather, double-stitched"],
      ["Fit", "Magnetic, replaceable"],
    ],
  },
  {
    id: "mesh",
    name: "Acoustic mesh",
    line: "A fine woven scrim that keeps dust and hair off the driver without colouring the sound.",
    facts: [
      ["Material", "Woven polyester scrim"],
      ["Marking", "L and R printed on each side"],
    ],
  },
  {
    id: "driver",
    name: "40 mm driver",
    line: "A beryllium-coated diaphragm on a neodymium magnet. Stiff and light, so it stays clean at volume.",
    facts: [
      ["Size", "40 mm dynamic"],
      ["Diaphragm", "Beryllium-coated"],
      ["Range", "4 Hz to 40 kHz"],
    ],
  },
  {
    id: "baffle",
    name: "Baffle",
    line: "Holds the driver at a fixed distance and angle, and seals the front chamber from the back.",
    facts: [
      ["Fixing", "Six steel screws"],
      ["Material", "Glass-filled polymer"],
    ],
  },
  {
    id: "housing",
    name: "Aluminium housing",
    line: "Turned from a single block, bead-blasted and anodised. It carries three of the six microphones and the controls.",
    facts: [
      ["Microphones", "Three per cup"],
      ["Controls", "Power and pairing"],
      ["Port", "USB-C"],
    ],
  },
  {
    id: "board",
    name: "Board and battery",
    line: "Bluetooth, cancelling and charging on one round board, with the cell bonded behind it.",
    facts: [
      ["Cell", "820 mAh, 3.87 V"],
      ["Radio", "Bluetooth 5.4, LE Audio"],
      ["Charge", "5 minutes for 4 hours"],
    ],
  },
  {
    id: "cap",
    name: "Touch cap",
    line: "Tap to play, swipe for volume, hold for cancelling. The ring round it lights when cancelling is on.",
    facts: [
      ["Gestures", "Tap, swipe, hold"],
      ["Light", "Status ring"],
    ],
  },
] as const;

export type PartId = (typeof PARTS)[number]["id"];
export const PART_INDEX = Object.fromEntries(PARTS.map((p, i) => [p.id, i])) as Record<PartId, number>;

/**
 * Layers leave one after another, front to back, and come home in reverse.
 * Returns 0 (seated) to 1 (fully out) for layer `i` at overall explode `e`.
 */
export function layerT(e: number, i: number) {
  const span = 0.4;
  const start = (i / (PARTS.length - 1)) * (1 - span);
  const t = Math.min(1, Math.max(0, (e - start) / span));
  return t * t * (3 - 2 * t);
}

/* ------------------------------------------------------------------ */
/* Live, per-frame state shared between the scene and the DOM overlay.  */
/* Plain objects, so scrolling never re-renders React.                  */
/* ------------------------------------------------------------------ */

export const live = {
  /** where each part's label hangs in the 3D scene */
  anchors: {} as Partial<Record<PartId, THREE.Object3D>>,
  /** the DOM label for each part, positioned by the scene every frame */
  labels: {} as Partial<Record<PartId, HTMLElement>>,
};

/* ------------------------------------------------------------------ */
/* Selected part: a tiny external store, so R3F and the DOM share it.   */
/* ------------------------------------------------------------------ */

let selected: PartId | null = null;
const listeners = new Set<() => void>();

export function selectPart(id: PartId | null) {
  if (id === selected) return;
  selected = id;
  listeners.forEach((l) => l());
}

export function getSelected() {
  return selected;
}

export function useSelectedPart() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selected,
    () => null,
  );
}

/** Parts can only be picked while the cup is (almost) fully apart. */
export const PICKABLE_AT = 0.9;
