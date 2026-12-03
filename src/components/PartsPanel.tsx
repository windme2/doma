"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { rig } from "@/lib/rig";
import { PARTS, PICKABLE_AT, getSelected, layerT, live, selectPart, useSelectedPart, type PartId } from "@/lib/parts";

const pad = (n: number) => String(n).padStart(2, "0");
const BELOW = new Set<PartId>(["mesh", "baffle", "housing", "cap"]);

/**
 * Progress through the teardown and the list of layers. Updated from the
 * GSAP ticker (no React renders while scrolling). Also the one place that
 * drops the selection once the cup starts going back together.
 */
function Rail() {
  const el = useRef<HTMLDivElement>(null);
  const count = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const selected = useSelectedPart();

  useEffect(() => {
    let last = "";
    const tick = () => {
      const e = rig.explode * Math.min(1, rig.focus * 1.5);
      let out = 0;
      PARTS.forEach((_, i) => {
        const on = layerT(e, i) > 0.5;
        if (on) out = i + 1;
        const li = items.current[i];
        if (li) li.toggleAttribute("data-out", on);
      });
      items.current.forEach((li, i) => li?.toggleAttribute("data-current", i === out - 1));
      const pickable = rig.explode >= PICKABLE_AT && rig.focus > 0.99;
      el.current?.parentElement?.toggleAttribute("data-pickable", pickable);
      if (!pickable && getSelected()) selectPart(null);
      if (fill.current) fill.current.style.transform = `scaleX(${e.toFixed(4)})`;
      const label = out ? PARTS[out - 1].name : "Assembled";
      const key = `${out}|${label}`;
      if (key !== last) {
        last = key;
        if (count.current) count.current.textContent = pad(out);
        if (name.current) name.current.textContent = label;
      }
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  return (
    <div className="rail" ref={el}>
      <div className="rail__head" aria-hidden="true">
        <span className="rail__count">
          <span ref={count}>00</span>
          <span className="rail__total"> / {pad(PARTS.length)}</span>
        </span>
        <span className="rail__name" ref={name}>Assembled</span>
      </div>
      <span className="rail__bar" aria-hidden="true">
        <span ref={fill} />
      </span>
      <ol className="rail__list" aria-label="Layers of the right ear cup">
        {PARTS.map((p, i) => (
          <li key={p.id} ref={(n) => void (items.current[i] = n)}>
            <button
              type="button"
              aria-pressed={selected === p.id}
              onClick={() => selectPart(selected === p.id ? null : p.id)}
            >
              <span className="rail__num">{pad(i + 1)}</span>
              {p.name}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A one-line hint, or the picked part in place of the list. */
function Card() {
  const selected = useSelectedPart();
  const part = PARTS.find((p) => p.id === selected);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!body.current) return;
    gsap.fromTo(body.current, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.4, ease: "power2.out" });
  }, [selected]);

  if (!part) {
    return (
      <p className="part-hint">
        <span className="part-hint__dot" aria-hidden="true" />
        <span className="part-hint__wait">Keep scrolling to take it apart.</span>
        <span className="part-hint__go">Tap a part or its label to read about it.</span>
      </p>
    );
  }

  // takes the list's place, so the column never grows
  return (
    <div className="part-card" aria-live="polite">
      <div ref={body}>
        <div className="part-card__top">
          <span className="part-card__num">{pad(PARTS.indexOf(part) + 1)}</span>
          <h3>{part.name}</h3>
          <button type="button" className="part-card__close" aria-label="Back to the list" onClick={() => selectPart(null)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <p>{part.line}</p>
        <dl>
          {part.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/** Progress, then either the list of layers or the picked part. */
export function PartsPanel() {
  const selected = useSelectedPart();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") selectPart(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="apart__panel rise" data-picked={selected ? "" : undefined}>
      <Rail />
      <Card />
    </div>
  );
}

/**
 * Labels for the exploded cup. Plain DOM above the canvas (no drei <Html>,
 * which mounts a React root per label); the scene moves them every frame.
 */
export function PartLabels() {
  const selected = useSelectedPart();
  return (
    <div className="part-labels" data-picked={selected ? "" : undefined}>
      {PARTS.map((p) => (
        <div
          key={p.id}
          className={`part-label${BELOW.has(p.id) ? " part-label--below" : ""}`}
          ref={(n) => {
            if (n) live.labels[p.id] = n;
            else delete live.labels[p.id];
          }}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-pressed={selected === p.id}
            onClick={() => selectPart(selected === p.id ? null : p.id)}
          >
            {p.name}
          </button>
        </div>
      ))}
    </div>
  );
}
