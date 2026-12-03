import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { hush } from "./sfx";

/** The chapters, in page order. `id` is the element id and the URL hash. */
export const SECTIONS = [
  { id: "top", label: "Intro" },
  { id: "materials", label: "Materials" },
  { id: "apart", label: "Layers" },
  { id: "sound", label: "Sound" },
  { id: "finishes", label: "Finishes" },
  { id: "specs", label: "Specs" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

/**
 * Where each section "lands" in scroll pixels (where its pose is settled),
 * and the scrubbed timeline. Both are filled in by Experience whenever it
 * rebuilds the timeline.
 */
export const nav = {
  stops: {} as Partial<Record<SectionId, number>>,
  tl: null as gsap.core.Timeline | null,
  busy: false,
};

const hrefFor = (id: SectionId) => (id === "top" ? location.pathname + location.search : `#${id}`);

/**
 * Goes to a section with a fade instead of a long smooth scroll: cover the
 * page, jump, snap the product straight to its pose, uncover.
 */
export function jumpTo(id: SectionId, { push = true } = {}) {
  if (nav.busy) return;
  const y = nav.stops[id] ?? document.getElementById(id)?.offsetTop ?? 0;
  if (push && typeof history !== "undefined") history.pushState(null, "", hrefFor(id));

  const go = () => {
    hush(700); // the cup may close in one frame; don't let seven clicks fire at once
    window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
    ScrollTrigger.update();
    nav.tl?.scrollTrigger?.getTween()?.progress(1);
  };

  const veil = document.querySelector<HTMLElement>(".veil");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!veil || reduce || Math.abs(window.scrollY - y) < 4) {
    go();
    return;
  }
  nav.busy = true;
  gsap
    .timeline({ onComplete: () => void (nav.busy = false) })
    .to(veil, { autoAlpha: 1, duration: 0.38, ease: "power2.in" })
    .add(go)
    .to(veil, { autoAlpha: 0, duration: 0.7, ease: "power2.out" }, "+=0.15");
}
